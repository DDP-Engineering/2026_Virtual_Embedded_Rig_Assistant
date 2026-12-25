import { mkdir, readdir, readFile, rename, rm, stat, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ImageContent, ToolCall } from "@earendil-works/pi-ai";
import { ARTIFACT_MAX_BYTES } from "@vera/shared";
import { afterEach, expect, it, vi } from "vitest";
import { z } from "zod";
import { ArtifactStore } from "../artifacts/store.js";
import type { LlmRequest } from "../llm/gateway.js";
import type { ToolDefinition } from "../tools/context.js";
import { ToolRegistry } from "../tools/registry.js";
import { captureCitation } from "../wireshark/citations.js";
import { branchNote } from "./branch.js";
import { branchSetup, long, oversized } from "./branch.test-support.js";
import { raster } from "./session-images.test-support.js";

type Step = string | Pick<ToolCall, "name" | "arguments">;
type Setup = Awaited<ReturnType<typeof setup>>;

const code = (value: string) => expect.objectContaining({ code: value });
const save = (name: string, content: string): Step => ({
  name: "artifact_save",
  arguments: { name, content, description: `About ${name}`, overwrite: true },
});
const view = (path: string): Step => ({ name: "view_image", arguments: { path } });

const capture = {
  format: 1,
  source: { kind: "workbench", path: "bus.pcapng" },
  fileFormat: "pcapng",
  bytes: 123,
  sha256: "a".repeat(64),
} as const;
const analysis = {
  tool: "tshark",
  profile: "vera-offline-v1",
  version: "4.6.10",
  decodeAs: [],
  filter: "dns",
} as const;
const frame = { captureSha256: capture.sha256, number: 7, interfaceId: 0, timestampEpoch: "1767225600.6" };
/** The citation is valid only with the stored context: the model received the analysis without its filter. */
const captureRef = captureCitation(capture, frame, { ...analysis, decodeAs: [] });
const captureTool: ToolDefinition = {
  name: "wireshark_capture",
  class: "read",
  description: "Returns a fixed result.",
  params: z.strictObject({ fail: z.boolean().optional() }),
  async execute(_ctx, raw) {
    if ((raw as { fail?: boolean }).fail) throw Error("No such capture.");
    const evidence = [{ section: 1, ref: captureRef, frame, wireBytes: 60, capturedBytes: 60 }];
    return { capture, analysis: { ...analysis, filter: null }, networking: { evidence } };
  },
};
const readCapture: Step = { name: "wireshark_capture", arguments: {} };

afterEach(() => {
  vi.restoreAllMocks();
});

/** A model that sees images and answers with `steps`, one for each request, then with "Answer". */
async function setup() {
  const env = await branchSetup();
  const { gateway, host } = env;
  let time = host.clock.now().getTime();
  host.clock.now = () => {
    time += 1000;
    return new Date(time);
  };
  host.registry = new ToolRegistry([...new ToolRegistry().available(), captureTool]);
  const { capabilities, stream } = gateway;
  const steps: Step[] = [];
  let calls = 0;
  gateway.capabilities = (model) => ({ ...capabilities(model), input: ["text", "image"] });
  gateway.stream = async function* (request) {
    const step = request.tools.length ? steps.shift() : undefined;
    for await (const event of stream(request)) {
      if (step === undefined || event.type !== "done") yield event;
      else if (typeof step === "string")
        yield { ...event, message: { ...event.message, content: [{ type: "text", text: step }] } };
      else {
        calls += 1;
        const content = [{ type: "toolCall" as const, id: `call${calls}`, ...step }];
        yield { ...event, message: { ...event.message, content, stopReason: "toolUse" } };
      }
    }
  };
  const root = host.root;
  return {
    env,
    root,
    async paste(id: string, name: string, width = 4) {
      const data = (await raster(width)).toString("base64");
      return (await env.service.attachImage(id, { name, data })).path;
    },
    async turn(id: string, text: string, images: string[] = [], ...answers: Step[]) {
      steps.push(...answers);
      const { turnId } = await env.service.sendWithImages(id, text, images);
      expect((await env.service.waitIdle(id))?.stopReason).toBe("end");
      await env.service.waitCompaction(id);
      expect(steps).toEqual([]);
      return turnId;
    },
    /** A turn that is stopped after the result of its tool call. */
    async stoppedTurn(id: string, step: Step) {
      steps.push(step);
      const off = env.service.subscribe(id, env.service.revision(id).seq, (_seq, event) => {
        if (event.type === "tool.done") env.service.stop(id);
      });
      env.service.send(id, "Stopped");
      expect((await env.service.waitIdle(id))?.stopReason).toBe("aborted");
      off();
    },
    async branch(id: string, beforeTurnId: string | null = null, takeMessage = false) {
      const { session, draft } = await env.service.branch(id, { beforeTurnId, takeMessage });
      return { id: session.id, draft };
    },
    /** Every file and folder that sessions keep outside the database. */
    async files(id = "") {
      const found: Record<string, string> = {};
      for (const kind of ["attachments", "artifacts"]) {
        const folder = join(root, ".vera", kind);
        const entries = await readdir(folder, { recursive: true, withFileTypes: true }).catch(() => []);
        for (const entry of entries) {
          const path = join(entry.parentPath, entry.name);
          if (!path.includes(id)) continue;
          const { mtimeMs } = await stat(path);
          found[path] = entry.isFile() ? `${mtimeMs} ${await readFile(path, "base64")}` : "folder";
        }
      }
      return found;
    },
    rows: () =>
      Object.fromEntries(
        ["sessions", "events", "messages", "tool_calls", "artifacts", "todos"].map((table) => [
          table,
          host.db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all(),
        ]),
      ),
    /** Gives the stored results the context that a networking result keeps out of the transcript. */
    storeCaptureContext: () =>
      host.db
        .prepare(
          `UPDATE tool_calls SET result_json=json_set(result_json,'$.networkCaptureContext',json(?))
           WHERE name='wireshark_capture' AND status='ok'`,
        )
        .run(JSON.stringify({ capture, analysis })),
    text: (id: string) =>
      [...env.rows("events", id), ...env.rows("messages", id)]
        .filter((row) => row.type !== "session.branched")
        .map((row) => row.payload_json ?? row.content_json)
        .join("\n"),
  };
}
const imagesOf = (request: LlmRequest | undefined) =>
  request?.messages.flatMap((message) =>
    message.role === "user" && Array.isArray(message.content)
      ? message.content.filter((part): part is ImageContent => part.type === "image")
      : [],
  ) ?? [];
const moved = (path: string, from: string, to: string) => path.replace(from, to);
const names = ({ env }: Setup, id: string) => env.service.listArtifacts(id).map((artifact) => artifact.name);
const reply = ({ env }: Setup, id: string, position = -1) =>
  env.service
    .get(id)
    .snapshot.items.filter((item) => item.kind === "assistant" && item.text)
    .at(position)?.id ?? "";

it("keeps its images, artifacts and capture citations after the original is deleted", async () => {
  const bench = await setup();
  const { env, root } = bench;
  const id = env.service.create().id;
  await writeFile(join(root, "board.png"), await raster(9));
  const pasted = await bench.paste(id, "scope trace.png");
  await bench.paste(id, "never sent.png");
  const cited = `See [[artifact:report.md]], [[artifact:plan.md]] and [[${captureRef}]].`;
  const steps = [
    view(pasted.replaceAll("/", "\\")),
    save("report.md", "Reset holds 5 ms\n"),
    save("plan.md", "v1"),
  ];
  await bench.turn(id, "Inspect", [pasted, "board.png"], ...steps, readCapture, "Read it.");
  bench.storeCaptureContext();
  await bench.turn(id, "Cite", [], cited);
  const replaced = await bench.turn(id, "Replace the plan", [], save("plan.md", "v2"), "Replaced.");
  const [report] = env.service.listArtifacts(id);
  const original = { rows: bench.rows(), files: await bench.files() };

  const before = await bench.branch(id, replaced);
  const end = await bench.branch(id);
  for (const [table, rows] of Object.entries(original.rows))
    expect(bench.rows()[table]?.slice(0, rows.length)).toEqual(rows);
  expect(await bench.files()).toMatchObject(original.files);
  await env.service.delete(id);
  await env.restart();

  expect(names(bench, before.id)).toEqual(["report.md"]);
  expect(names(bench, end.id)).toEqual(["report.md", "plan.md"]);
  for (const { id: copy } of [before, end]) {
    const path = moved(pasted, id, copy);
    expect(bench.text(copy)).not.toContain(id);
    expect(bench.text(copy)).toContain(JSON.stringify(path));
    expect(bench.text(copy)).toContain(JSON.stringify(path.replaceAll("/", "\\")));
    expect(await readdir(join(root, ".vera/attachments", copy))).toEqual([path.split("/").at(-1)]);

    const [copied] = env.service.listArtifacts(copy);
    expect(copied).toEqual({
      ...report,
      sessionId: copy,
      artifactId: expect.not.stringMatching(report?.artifactId ?? ""),
    });
    const position = copy === end.id ? -2 : -1;
    const citation = reply(bench, copy, position);
    expect(await env.service.openCitation(copy, citation, "artifact:report.md")).toMatchObject({
      content: "Reset holds 5 ms\n",
    });
    expect(env.service.openCaptureCitation(copy, citation, captureRef).evidence).toMatchObject({
      capture,
      analysis,
      frame,
    });
    await bench.turn(copy, "Go on", [], cited);
    const request = env.gateway.requests.at(-1);
    expect(imagesOf(request)).toHaveLength(2);
    expect(JSON.stringify(request?.messages)).toContain(`Image attachment: ${path}"`);
    expect(JSON.stringify(request?.messages)).toContain('Image attachment: board.png"');
    expect(env.service.get(copy).snapshot.items.at(-1)).toMatchObject({
      citations: [
        { ref: "artifact:report.md", valid: true },
        { ref: "artifact:plan.md", valid: copy === end.id },
        { ref: captureRef, valid: true },
      ],
    });
  }
  await expect(
    env.service.openCitation(before.id, reply(bench, before.id, -2), "artifact:plan.md"),
  ).rejects.toEqual(code("NOT_FOUND"));
  await bench.turn(before.id, "Save the plan again", [], save("plan.md", "v3"), "Saved.");
  expect(names(bench, before.id).sort()).toEqual(["plan.md", "report.md"]);
  expect(
    (await env.service.openArtifact(env.service.listArtifacts(end.id)[1]?.artifactId ?? "")).content,
  ).toBe("v2");
}, 60_000);

it("returns the message with the branch's own images, and copies them only then", async () => {
  const bench = await setup();
  const { env, root } = bench;
  const id = env.service.create().id;
  await writeFile(join(root, "board.png"), await raster());
  const pasted = await bench.paste(id, "scope.png");
  const named = await bench.paste(id, "named.png");
  const text = `Compare with ${pasted} and ${named}`;
  const turnId = await bench.turn(id, text, [pasted, "board.png"]);
  const bytes = await readFile(join(root, pasted));

  const without = await bench.branch(id, turnId);
  expect(without.draft).toBeNull();
  expect(await bench.files(without.id)).toEqual({});
  const { id: copy, draft } = await bench.branch(id, turnId, true);
  const path = moved(pasted, id, copy);
  expect(draft).toEqual({ text: text.replaceAll(id, copy), images: [path, "board.png"] });
  expect(await readdir(join(root, ".vera/attachments", copy))).toHaveLength(2);
  await env.service.delete(id);
  await env.restart();
  expect(await readFile(join(root, path))).toEqual(bytes);
  await bench.turn(copy, draft?.text ?? "", draft?.images);
  expect(imagesOf(env.gateway.requests.at(-1))).toHaveLength(2);
});

it("copies the image of a prompt that was too long for the model", async () => {
  const bench = await setup();
  const { env, root } = bench;
  const id = env.service.create().id;
  const pasted = await bench.paste(id, "scope.png");
  await env.service.sendWithImages(id, oversized, [pasted]);
  expect((await env.service.waitIdle(id))?.stopReason).toBe("limit");
  expect(env.rows("messages", id)).toEqual([]);
  const { id: copy } = await bench.branch(id);
  expect(await readdir(join(root, ".vera/attachments", copy))).toEqual([pasted.split("/").at(-1)]);
});

it("opens a pasted image with view_image under the branch's path", async () => {
  const bench = await setup();
  const { env } = bench;
  const id = env.service.create().id;
  const pasted = await bench.paste(id, "scope.png");
  await bench.turn(id, "Look", [pasted]);
  const { id: copy } = await bench.branch(id);
  await env.service.delete(id);
  await env.restart();
  const path = moved(pasted, id, copy);
  await bench.turn(copy, "Again", [], view(path), view(path.replaceAll("/", "\\")), view(pasted), "Seen.");
  const results = env.gateway.requests
    .at(-1)
    ?.messages.flatMap((message) => (message.role === "toolResult" ? JSON.stringify(message.content) : []));
  expect(results?.map((result) => result.includes("isError"))).toEqual([false, false, true]);
});

it("changes only the paths of pasted images, not other texts with the original's ID", async () => {
  const bench = await setup();
  const { env } = bench;
  const id = env.service.create().id;
  const mentions = `Session ${id}, folder .vera/attachments/${id}/ and .vera/artifacts/${id}/plan.md, \\"${id}\\"`;
  const last = await bench.turn(id, mentions, [], mentions);
  await bench.turn(id, "Next");
  const plain = await bench.branch(id);
  const content = (session: string, table: string) =>
    env.rows(table, session).map((row) => row.payload_json ?? row.content_json);
  expect(content(plain.id, "messages")).toEqual(content(id, "messages"));
  expect(content(plain.id, "events").slice(0, -2)).toEqual(content(id, "events"));
  expect(await bench.files()).toEqual({});

  const pasted = await bench.paste(id, "scope.png");
  await bench.turn(id, `${mentions} ${pasted}`, [pasted], `${mentions} ${pasted}`);
  const { id: copy } = await bench.branch(id);
  const path = moved(pasted, id, copy);
  const items = env.service.get(copy).snapshot.items.slice(-2);
  expect(items.map((item) => "text" in item && item.text)).toEqual([
    `${mentions} ${path}`,
    `${mentions} ${path}`,
  ]);
  expect((await bench.branch(id, last)).draft).toBeNull();
});

it.each(["between turns", "in a turn"])(
  "reuses a summary written %s as the original does",
  async (when) => {
    const bench = await setup();
    const { env } = bench;
    const between = when === "between turns";
    env.host.advanced = { app: () => ({}), workbench: () => ({ backgroundCompaction: between }) };
    const id = env.service.create().id;
    const pasted = await bench.paste(id, "scope.png");
    await bench.turn(id, "Look", [pasted]);
    await bench.turn(id, "Refused by the provider", [pasted]);
    env.host.db
      .prepare(
        `UPDATE messages SET content_json=json_set(content_json,'$.imagesRejected',json('true'))
       WHERE session_id=? AND content_json LIKE '%Refused by the provider%'`,
      )
      .run(id);
    // Only a turn marks the images of earlier `view_image` calls as no longer attached.
    await bench.stoppedTurn(id, between ? readCapture : view(pasted));
    for (const label of ["one", "two", "three", "four", "five", "six"]) await bench.turn(id, long(label));
    const saved = (session: string) =>
      env.events(session).findLast((event) => event.type === "context.compacted");
    expect(saved(id)).toMatchObject({ images: [pasted] });
    const { id: copy } = await bench.branch(id);

    await env.restart();
    const now = env.host.clock.now();
    env.host.clock.now = () => now;
    const next = async (session: string) => {
      const made = env.gateway.summaries.length;
      await bench.turn(session, "Next");
      const sent = [...env.gateway.summaries.slice(made), env.gateway.requests.at(-1)];
      return sent.map((request) => JSON.stringify(request?.messages).replace(`${branchNote}\\n`, ""));
    };
    const expected = await next(id);
    expect(expected).toHaveLength(1);
    expect(expected[0]).toContain("Earlier work.");
    env.host.db
      .prepare(
        "UPDATE events SET payload_json=json_set(payload_json,'$.fingerprint','0000') WHERE type='context.compacted' AND session_id=?",
      )
      .run(id);
    const { id: stale } = await bench.branch(id);
    await env.service.delete(id);
    expect(await next(copy)).toEqual(expected.map((messages) => messages.replaceAll(id, copy)));
    expect(saved(stale)).toMatchObject({ fingerprint: "0000" });
  },
  60_000,
);

it("is created without a pasted image whose file is missing", async () => {
  const bench = await setup();
  const { env, root } = bench;
  const id = env.service.create().id;
  const [lost, kept] = [await bench.paste(id, "lost.png"), await bench.paste(id, "kept.png", 7)];
  await bench.turn(id, "Look", [lost, kept]);
  await rm(join(root, lost));
  const { id: copy } = await bench.branch(id);
  expect(await readdir(join(root, ".vera/attachments", copy))).toEqual([kept.split("/").at(-1)]);
  await rm(join(root, ".vera/attachments", id), { recursive: true });
  const { id: bare } = await bench.branch(id);
  expect(await bench.files(bare)).toEqual({});
  await env.service.delete(id);
  await bench.turn(copy, "Again");
  const request = env.gateway.requests.at(-1);
  expect(imagesOf(request)).toHaveLength(1);
  expect(JSON.stringify(request?.messages)).toContain(`${moved(lost, id, copy)} (image unavailable)`);
});

it("keeps the artifacts saved before the cut, also in a branch of a branch", async () => {
  const bench = await setup();
  const { env, root } = bench;
  const id = env.service.create().id;
  const turns = [
    await bench.turn(id, "One", [], save("a.md", "a1"), save("b.md", "b1"), "Saved."),
    await bench.turn(id, "Two", [], save("b.md", "b2"), save("c.md", "c1"), "Saved."),
    await bench.turn(id, "Three", [], save("a.md", "a1"), "The same content."),
  ];
  const expected = [[], ["a.md"], ["a.md", "b.md", "c.md"], ["a.md", "b.md", "c.md"]];
  const listed = async (session: string) => {
    const found: string[][] = [];
    for (const cut of [...turns, null])
      found.push(names(bench, (await bench.branch(session, cut)).id).sort());
    return found;
  };
  expect(await listed(id)).toEqual(expected);
  const { id: copy } = await bench.branch(id);
  const { id: second } = await bench.branch(copy);
  await env.service.delete(id);
  await env.restart();
  expect(await listed(copy)).toEqual(expected);
  await env.service.delete(copy);
  expect(await listed(second)).toEqual(expected);
  await bench.turn(second, "Four", [], save("b.md", "b3"), "Saved.");
  expect(names(bench, (await bench.branch(second, turns[2])).id).sort()).toEqual(["a.md", "c.md"]);

  const events = env.events(second).map((event) => event.type);
  const own = events.slice(
    events.indexOf("artifact.saved"),
    events.indexOf("session.updated", events.indexOf("session.branched")) + 1,
  );
  expect(own).toEqual([...Array(3).fill("artifact.saved"), "session.branched", "session.updated"]);
  expect(env.service.get(second).snapshot.artifacts[0]).toEqual({
    artifactId: env.service.listArtifacts(second)[0]?.artifactId,
    name: "a.md",
    bytes: 2,
  });
  const folder = join(root, ".vera/artifacts", second);
  await writeFile(join(folder, "a.md"), "changed outside");
  await rm(join(folder, "c.md"));
  const intact = async () => {
    const { id: damaged } = await bench.branch(second);
    expect(names(bench, damaged)).toEqual(["b.md"]);
    expect(await readdir(join(root, ".vera/artifacts", damaged))).toEqual(["b.md"]);
  };
  await intact();
  await writeFile(join(folder, "a.md"), "x".repeat(ARTIFACT_MAX_BYTES + 1));
  await intact();
  await rm(join(folder, "a.md"));
  await mkdir(join(folder, "a.md"));
  await intact();
}, 60_000);

it("copies only the successful capture results before the cut, also in a branch of a branch", async () => {
  const bench = await setup();
  const { env } = bench;
  const id = env.service.create().id;
  const failed: Step = { name: "wireshark_capture", arguments: { fail: true } };
  const other: Step = { name: "read", arguments: { path: "big.txt", limit: 1 } };
  const first = await bench.turn(id, "One", [], failed, other, readCapture, `[[${captureRef}]]`);
  bench.storeCaptureContext();
  env.host.db
    .prepare("UPDATE events SET payload_json=replace(payload_json,'\"valid\":false','\"valid\":true')")
    .run();
  await env.restart();
  const second = await bench.turn(id, "Two", [], readCapture, "Again.");
  bench.storeCaptureContext();
  const calls = (session: string) => env.rows("tool_calls", session).map((row) => row.id);
  const { id: copy } = await bench.branch(id, second);
  expect(calls((await bench.branch(id, first)).id)).toEqual([]);
  expect(env.rows("tool_calls", copy)).toEqual([
    { ...env.rows("tool_calls", id)[2], id: `${copy}/call3`, session_id: copy },
  ]);
  const { id: nested } = await bench.branch(copy);
  expect(calls(nested)).toEqual([`${nested}/call3`]);
  await env.service.delete(id);
  await env.service.delete(copy);
  expect(env.service.openCaptureCitation(nested, reply(bench, nested), captureRef).evidence.analysis).toEqual(
    analysis,
  );
});

it("leaves the original's files alone when the branch is deleted", async () => {
  const bench = await setup();
  const { env } = bench;
  const id = env.service.create().id;
  await bench.turn(id, "Look", [await bench.paste(id, "scope.png")], save("a.md", "a"), "Saved.");
  const state = async () => ({ rows: bench.rows(), files: await bench.files() });
  const branchAndDelete = async (beforeTurnId: string | null) => {
    const original = await state();
    const { id: copy } = await bench.branch(id, beforeTurnId);
    expect(Object.keys(await bench.files(copy))).toHaveLength(4);
    for (const session of [id, copy]) {
      const [artifact] = env.service.listArtifacts(session);
      expect((await env.service.openArtifact(artifact?.artifactId ?? "")).content).toBe("a");
    }
    await env.service.delete(copy);
    expect(await state()).toEqual(original);
  };
  await branchAndDelete(null);
  env.service.setArchived(id, true);
  await branchAndDelete(null);
  env.service.setArchived(id, false);

  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const reached = new Promise<void>((resolve) => {
    env.acts.set("HELD", () => {
      resolve();
      return held;
    });
  });
  const { turnId } = env.service.send(id, "HELD");
  await reached;
  await branchAndDelete(turnId);
  release();
  expect((await env.service.waitIdle(id))?.stopReason).toBe("end");
});

it("leaves no folder and no session when a copy or a write fails, and succeeds afterwards", async () => {
  const bench = await setup();
  const { env, root } = bench;
  const id = env.service.create().id;
  const steps = [save("a.md", "a"), save("b.md", "b"), "Saved."];
  await bench.turn(id, "Look", [await bench.paste(id, "scope.png")], ...steps);
  const original = { rows: bench.rows(), files: await bench.files() };
  const unchanged = async () => expect({ rows: bench.rows(), files: await bench.files() }).toEqual(original);

  const { copy } = ArtifactStore.prototype;
  const copies = vi.spyOn(ArtifactStore.prototype, "copy");
  copies.mockImplementationOnce(copy).mockRejectedValueOnce(Error("disk full"));
  await expect(bench.branch(id)).rejects.toThrow("disk full");
  expect(copies).toHaveBeenCalledTimes(2);
  await unchanged();

  const folder = join(root, ".vera/attachments", id);
  await rename(folder, join(root, "elsewhere"));
  await symlink(join(root, "elsewhere"), folder, "junction");
  await expect(bench.branch(id)).rejects.toEqual(code("DENIED"));
  await rm(folder);
  await rename(join(root, "elsewhere"), folder);
  await unchanged();

  env.host.db.exec(`CREATE TEMP TRIGGER refused BEFORE INSERT ON events WHEN NEW.type='session.branched'
    BEGIN SELECT RAISE(ABORT,'database full'); END`);
  await expect(bench.branch(id)).rejects.toThrow("database full");
  env.host.db.exec("DROP TRIGGER refused");
  await unchanged();

  expect(names(bench, (await bench.branch(id)).id)).toEqual(["a.md", "b.md"]);
});

it("checks the original again after the files are copied", async () => {
  const bench = await setup();
  const { env } = bench;
  const id = env.service.create().id;
  const turnId = await bench.turn(
    id,
    "Look",
    [await bench.paste(id, "scope.png")],
    save("a.md", "a"),
    "Saved.",
  );
  const files = await bench.files();
  const { copy } = ArtifactStore.prototype;
  const whileCopying = (act: () => unknown) =>
    vi.spyOn(ArtifactStore.prototype, "copy").mockImplementationOnce(async function (
      this: ArtifactStore,
      ...args
    ) {
      await act();
      return copy.apply(this, args);
    });

  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  env.acts.set("HELD", () => held);
  whileCopying(() => env.service.send(id, "HELD"));
  await expect(bench.branch(id)).rejects.toEqual(code("BUSY"));
  release();
  await env.service.waitIdle(id);
  expect(await bench.files()).toEqual(files);

  const late = await bench.paste(id, "late.png");
  const rows = env.rows("messages", id).length;
  whileCopying(async () => {
    await bench.turn(id, "Later", [late]);
    env.service.rename(id, "Renamed");
  });
  const { session } = await env.service.branch(id, { beforeTurnId: null, takeMessage: false });
  expect(session.title).toBe("Renamed (2)");
  expect(env.rows("messages", session.id)).toHaveLength(rows);
  expect(bench.text(session.id)).not.toContain("late.png");
  await env.service.delete(session.id);

  const before = { rows: bench.rows(), files: await bench.files() };
  let closed: Promise<void> | undefined;
  whileCopying(() => {
    closed = env.restart();
  });
  await expect(bench.branch(id)).rejects.toEqual(code("BUSY"));
  await closed;
  expect({ rows: bench.rows(), files: await bench.files() }).toEqual(before);
  expect((await bench.branch(id, turnId)).draft).toBeNull();
});
