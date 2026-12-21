import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type CustomRole, type PromptRole, workbenchSchema } from "@vera/shared";
import { afterEach, expect, it, vi } from "vitest";
import { buildSystemPrompt } from "../agent/prompt.js";
import type { LlmRequest } from "../llm/gateway.js";
import { ReplayGateway } from "../llm/replay.js";
import { openDb } from "../storage/db.js";
import { type SessionHost, SessionService } from "./service.js";

const cleanup: (() => Promise<void>)[] = [];
const label_ = (roles: readonly string[]) => (roles.length ? roles.join("+") : "none");
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

async function harness(model = "replay/read-then-answer", build?: SessionHost["prompt"]) {
  const root = await mkdtemp(join(tmpdir(), "vera-prompt-profile-"));
  await mkdir(join(root, ".vera"));
  await writeFile(join(root, "board.txt"), "Board notes\nThe board uses 3.3 V.\nThe MCU is an RP2040.\n");
  const path = join(root, ".vera/vera.db");
  const options = { workbenchId: "wb_test", appVersion: "0" };
  let storage = await openDb(path, options);
  const gateway = new ReplayGateway({ dir: resolve("tests/fixtures/llm-scripts"), now: () => 123 });
  const requests: LlmRequest[] = [];
  const original = gateway.stream.bind(gateway);
  vi.spyOn(gateway, "stream").mockImplementation((request) => {
    requests.push(request);
    return original(request);
  });
  const workbench: { roles: PromptRole[]; readOnly: boolean; customRoles: CustomRole[] } = {
    roles: ["electronics"],
    readOnly: false,
    customRoles: [],
  };
  const prompts: string[] = [];
  const host = (db = storage.db): SessionHost => ({
    root,
    db,
    gateway,
    clock: { now: () => new Date(1_763_657_640_000), sleep: async () => {} },
    model: () => model,
    get readOnly() {
      return workbench.readOnly;
    },
    promptRoles: () => workbench.roles,
    customRoles: () => workbench.customRoles,
    prompt: (mode, prompt) => {
      const label = label_(prompt?.roles ?? ["electronics"]);
      prompts.push(label);
      if (build) return build(mode, prompt);
      return `You are VERA (${label}).${prompt?.pinned === undefined ? "" : `\n${prompt.pinned}`}`;
    },
  });
  const state = { service: new SessionService(host()) };
  await state.service.waitReady();
  cleanup.push(async () => {
    await state.service.close();
    storage.close();
    await rm(root, { recursive: true, force: true });
  });
  const reopen = async () => {
    await state.service.close();
    storage.close();
    storage = await openDb(path, options);
    state.service = new SessionService(host(storage.db));
    await state.service.waitReady();
  };
  const recorded = (id: string) =>
    (
      storage.db
        .prepare(
          "SELECT json_extract(payload_json,'$.promptRoles') AS roles FROM events WHERE session_id=? AND type='session.updated' AND json_type(payload_json,'$.promptRoles') IS NOT NULL ORDER BY seq",
        )
        .all(id) as { roles: string }[]
    ).map((row) => label_(JSON.parse(row.roles)));
  return { state, workbench, prompts, requests, reopen, recorded, db: () => storage.db };
}

it("records the roles at the first request and keeps them for later turns, Compact now and after reopening", async () => {
  const h = await harness();
  const id = h.state.service.create().id;
  h.workbench.roles = [];
  h.state.service.send(id, "Read the board");
  await h.state.service.waitIdle(id);
  expect(h.recorded(id)).toEqual(["none"]);
  expect(h.prompts.at(-1)).toBe("none");
  expect(h.requests.at(-1)?.system).toContain("(none)");

  h.workbench.roles = ["tester"];
  h.state.service.send(id, "Read the board again");
  await h.state.service.waitIdle(id);
  expect(h.prompts.at(-1)).toBe("none");
  expect(h.requests.at(-1)?.system).toContain("(none)");

  await h.state.service.waitCompaction(id);
  await h.state.service.compactNow(id);
  expect(h.prompts.at(-1)).toBe("none");

  await h.reopen();
  h.state.service.send(id, "Read the board once more");
  await h.state.service.waitIdle(id);
  expect(h.prompts.at(-1)).toBe("none");
  expect(h.recorded(id)).toEqual(["none"]);
});

it("uses the workbench's current roles for each new session's first request", async () => {
  const h = await harness();
  const first = h.state.service.create().id;
  h.state.service.send(first, "Read the board");
  await h.state.service.waitIdle(first);
  h.workbench.roles = ["architect"];
  const second = h.state.service.create().id;
  h.state.service.send(second, "Read the board");
  await h.state.service.waitIdle(second);
  expect(h.recorded(first)).toEqual(["electronics"]);
  expect(h.recorded(second)).toEqual(["architect"]);
});

it("resolves a session with requests but no recorded roles to Electronics assistant", async () => {
  const h = await harness();
  const id = h.state.service.create().id;
  h.state.service.send(id, "Read the board");
  await h.state.service.waitIdle(id);
  h.db()
    .prepare(
      "UPDATE events SET payload_json=json_remove(payload_json,'$.promptRoles') WHERE session_id=? AND type='session.updated'",
    )
    .run(id);
  await h.reopen();
  h.workbench.roles = ["tester"];
  h.state.service.send(id, "Read the board again");
  await h.state.service.waitIdle(id);
  expect(h.prompts.at(-1)).toBe("electronics");
  expect(h.requests.at(-1)?.system).toContain("(electronics)");
  expect(h.recorded(id)).toEqual([]);
});

it("maps a recorded older profile: core to no role, policy to Electronics assistant", async () => {
  for (const [profile, expected] of [
    ["core", "none"],
    ["policy", "electronics"],
  ] as const) {
    const h = await harness();
    const id = h.state.service.create().id;
    h.state.service.send(id, "Read the board");
    await h.state.service.waitIdle(id);
    h.db()
      .prepare(
        "UPDATE events SET payload_json=json_set(json_remove(payload_json,'$.promptRoles'),'$.promptProfile',?) WHERE session_id=? AND type='session.updated' AND json_type(payload_json,'$.promptRoles') IS NOT NULL",
      )
      .run(profile, id);
    await h.reopen();
    h.workbench.roles = ["tester"];
    h.state.service.send(id, "Read the board again");
    await h.state.service.waitIdle(id);
    expect(h.prompts.at(-1)).toBe(expected);
    expect(h.recorded(id)).toEqual([]);
  }
});

it("keeps citation fields and the same citation repair without Electronics, and accepts a reply with no citation", async () => {
  const answers: Record<"none" | "electronics", unknown> = { none: undefined, electronics: undefined };
  for (const [key, roles] of [
    ["none", []],
    ["electronics", ["electronics"]],
  ] as const) {
    const h = await harness("replay/read-then-cite-range");
    h.workbench.roles = [...roles];
    const id = h.state.service.create().id;
    h.state.service.send(id, "Read the board");
    await h.state.service.waitIdle(id);
    const toolResult = h.requests.at(-1)?.messages.find((m) => m.role === "toolResult");
    expect(JSON.stringify(toolResult)).toContain("board.txt#L");
    const answer = h.state.service.get(id).snapshot.items.findLast((i) => i.kind === "assistant");
    answers[key] =
      answer && "citations" in answer ? { text: answer.text, citations: answer.citations } : answer;
  }
  expect(answers.none).toEqual(answers.electronics);
  expect(answers.none).toMatchObject({
    citations: [
      { ref: "board.txt#L2-L2", valid: true },
      { ref: "board.txt#L2-L3", valid: false },
    ],
  });

  const h = await harness("replay/plain-answer");
  h.workbench.roles = [];
  const id = h.state.service.create().id;
  h.state.service.send(id, "Hello");
  expect(await h.state.service.waitIdle(id)).toEqual({ stopReason: "end" });
  const snapshot = h.state.service.get(id).snapshot;
  const answer = snapshot.items.findLast((i) => i.kind === "assistant");
  expect(answer).toMatchObject({ text: "Hello, no sources were needed for this." });
  expect(snapshot.items.some((i) => i.kind === "error")).toBe(false);
});

it("previews the prompt the host builds for draft roles and WORKBENCH.md, recording nothing", async () => {
  const h = await harness();
  const id = h.state.service.create().id;
  expect(await h.state.service.promptPreview({ mode: "ask", roles: [], pinned: "Draft notes" })).toBe(
    "You are VERA (none).\nDraft notes",
  );
  expect(await h.state.service.promptPreview({ mode: "ask", roles: ["tester"], pinned: "" })).toBe(
    "You are VERA (tester).\n",
  );
  expect(h.recorded(id)).toEqual([]);
});

it("previews exactly what the prompt builder produces for the draft, as a session with those roles would get", async () => {
  const workbench = workbenchSchema.parse({ format: 1, id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C", name: "Bench" });
  const env = {
    clock: { now: () => new Date(1_763_657_640_000), sleep: async () => {} },
    osFamily: "windows" as const,
    veraVersion: "1.0.0",
    indexedDocuments: 3,
  };
  const build: SessionHost["prompt"] = (mode, draft) =>
    buildSystemPrompt({
      workbench,
      pinned: draft?.pinned ?? "Saved notes",
      skills: [],
      ...(draft?.roles && { roles: draft.roles }),
      env: { ...env, permissionMode: mode },
    });
  const h = await harness("replay/read-then-answer", build);
  for (const roles of [[], ["electronics"], ["tester"]] as const) {
    const preview = await h.state.service.promptPreview({
      mode: "auto-edit",
      roles,
      pinned: "Draft notes",
    });
    expect(preview).toBe(
      buildSystemPrompt({
        workbench,
        pinned: "Draft notes",
        skills: [],
        roles,
        env: { ...env, permissionMode: "auto-edit" },
      }).text,
    );
    expect(preview).toContain("<workbench>\nDraft notes\n</workbench>");
    expect(preview.includes("Answer in the user's language.")).toBe(roles.length > 0);
    expect(preview.includes("As tester:")).toBe(roles.includes("tester" as never));
  }
  h.workbench.roles = [];
  const id = h.state.service.create("replay/read-then-answer", "auto-edit").id;
  h.state.service.send(id, "Read the board");
  await h.state.service.waitIdle(id);
  expect(h.requests.at(-1)?.system).toContain("Load a skill with load_skill before doing work it covers.");
  expect(h.requests.at(-1)?.system).not.toContain("Answer in the user's language.");
});

it("uses a role the user selects before the first request and keeps the workbench's roles", async () => {
  const h = await harness();
  const id = h.state.service.create().id;
  h.state.service.setRole(id, "tester");
  h.state.service.send(id, "Read the board");
  await h.state.service.waitIdle(id);
  expect(h.prompts.at(-1)).toBe("tester");
  expect(h.recorded(id)).toEqual(["tester"]);
  expect(h.workbench.roles).toEqual(["electronics"]);
});

it("uses a role selected between turns from the next request on, per session and after reopening", async () => {
  const h = await harness();
  h.workbench.roles = ["embedded"];
  const id = h.state.service.create().id;
  const other = h.state.service.create().id;
  for (const session of [id, other]) {
    h.state.service.send(session, "Read the board");
    await h.state.service.waitIdle(session);
  }
  h.state.service.setRole(id, "reviewer");
  h.state.service.send(id, "Read the board again");
  await h.state.service.waitIdle(id);
  expect(h.prompts.at(-1)).toBe("reviewer");
  h.state.service.send(other, "Read the board again");
  await h.state.service.waitIdle(other);
  expect(h.prompts.at(-1)).toBe("embedded");
  await h.reopen();
  h.state.service.send(id, "Read the board once more");
  await h.state.service.waitIdle(id);
  expect(h.prompts.at(-1)).toBe("reviewer");
  expect(h.recorded(id)).toEqual(["embedded", "reviewer"]);

  h.state.service.setRole(id, null);
  h.state.service.send(id, "And once more");
  await h.state.service.waitIdle(id);
  expect(h.prompts.at(-1)).toBe("none");
});

it("refuses a role change while a turn runs, on a read-only workbench and for an archived session", async () => {
  const h = await harness();
  const id = h.state.service.create().id;
  h.state.service.send(id, "Read the board");
  expect(() => h.state.service.setRole(id, "tester")).toThrow(expect.objectContaining({ code: "BUSY" }));
  await h.state.service.waitIdle(id);
  expect(h.recorded(id)).toEqual(["electronics"]);

  h.state.service.setArchived(id, true);
  expect(() => h.state.service.setRole(id, "tester")).toThrow(expect.objectContaining({ code: "DENIED" }));
  h.state.service.setArchived(id, false);
  h.workbench.readOnly = true;
  expect(() => h.state.service.setRole(id, "tester")).toThrow(expect.objectContaining({ code: "DENIED" }));
  expect(h.recorded(id)).toEqual(["electronics"]);
});

it("records a role staged with a message before that turn's first request", async () => {
  const h = await harness();
  const id = h.state.service.create().id;
  h.state.service.send(id, "Read the board");
  await h.state.service.waitIdle(id);
  await h.state.service.sendConfigured(id, "Write the README", { modelRef: null, role: "writer" });
  await h.state.service.waitIdle(id);
  expect(h.prompts.at(-1)).toBe("writer");
  await h.state.service.sendConfigured(id, "Polish it", { modelRef: null });
  await h.state.service.waitIdle(id);
  expect(h.prompts.at(-1)).toBe("writer");
  expect(h.recorded(id)).toEqual(["electronics", "writer"]);
});

const auditor: CustomRole = {
  id: "custom.firmware-auditor",
  name: "Firmware auditor",
  description: "Reviews firmware.",
  identity: "a firmware security auditor",
  instructions: ["Check every buffer length."],
  base: "embedded",
};

it("accepts a defined custom role and rejects an undefined one as INVALID without recording it (REQ-FUNC-ae1a789b)", async () => {
  const h = await harness();
  h.workbench.customRoles = [auditor];
  const id = h.state.service.create().id;
  h.state.service.setRole(id, "custom.firmware-auditor");
  h.state.service.send(id, "Audit the firmware");
  await h.state.service.waitIdle(id);
  expect(h.prompts.at(-1)).toBe("custom.firmware-auditor");
  expect(() => h.state.service.setRole(id, "custom.unknown")).toThrow(
    expect.objectContaining({ code: "INVALID" }),
  );
  await expect(
    h.state.service.sendConfigured(id, "Audit again", { modelRef: null, role: "custom.unknown" }),
  ).rejects.toMatchObject({ code: "INVALID" });
  expect(h.recorded(id)).toEqual(["custom.firmware-auditor"]);
});

it("uses the workbench's role for a session whose custom role was deleted, keeping the record (REQ-FUNC-69f5fa9e)", async () => {
  const h = await harness();
  h.workbench.customRoles = [auditor];
  h.workbench.roles = ["tester"];
  const id = h.state.service.create().id;
  h.state.service.setRole(id, "custom.firmware-auditor");
  h.state.service.send(id, "Audit the firmware");
  await h.state.service.waitIdle(id);
  h.workbench.customRoles = [];
  h.state.service.send(id, "Audit it again");
  await h.state.service.waitIdle(id);
  expect(h.prompts.at(-1)).toBe("tester");
  expect(h.recorded(id)).toEqual(["custom.firmware-auditor"]);
  h.workbench.customRoles = [auditor];
  h.state.service.send(id, "And once more");
  await h.state.service.waitIdle(id);
  expect(h.prompts.at(-1)).toBe("custom.firmware-auditor");
});

it("previews an unsaved custom role draft without saving it (REQ-FUNC-a77b769f)", async () => {
  const drafts: (readonly CustomRole[] | undefined)[] = [];
  const h = await harness("replay/read-then-answer", (_mode, draft) => {
    drafts.push(draft?.customRoles);
    const custom = draft?.customRoles?.find((role) => role.id === draft.roles?.[0]);
    return `You are VERA, ${custom?.identity ?? "unknown"}.`;
  });
  const draft = { ...auditor, identity: "a draft auditor" };
  expect(
    await h.state.service.promptPreview({
      mode: "ask",
      roles: ["custom.firmware-auditor"],
      pinned: "",
      customRoles: [draft],
    }),
  ).toBe("You are VERA, a draft auditor.");
  expect(drafts.at(-1)).toEqual([draft]);
  expect(h.workbench.customRoles).toEqual([]);
  await h.state.service.promptPreview({ mode: "ask", roles: [], pinned: "" });
  expect(drafts.at(-1)).toBeUndefined();
});
