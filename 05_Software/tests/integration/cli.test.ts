import { type ChildProcess, execFile, spawn } from "node:child_process";
import { createHash, createPublicKey, verify } from "node:crypto";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type RequestListener, type Server } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import {
  NodeWorkerPool,
  openDb,
  PluginCatalog,
  PluginStore,
  SessionService,
  signCatalogRelease,
} from "@vera/core";
import { ReplayGateway } from "@vera/core/replay";
import { builtinToolNames, type SessionEvent } from "@vera/shared";
import Database from "better-sqlite3";
import { afterAll, afterEach, beforeAll, expect, inject, it } from "vitest";
import { parse, stringify } from "yaml";
// @ts-expect-error The same untyped Node build helper packages the release.
import { bundleToolModule, prepareSource } from "../../../02_Tools/environment/prepare-plugins.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
let compiled: string;
let evidence: string | undefined;
let invocation = 0;
const cleanup: string[] = [];
const servers: Server[] = [];
const children = new Set<{
  child: ChildProcess;
  closed: Promise<void>;
  result: Promise<unknown>;
}>();

async function drainChildren() {
  await Promise.all(
    [...children].map(async (run) => {
      const { child } = run;
      let terminationError: unknown;
      if (child.pid && child.exitCode === null && child.signalCode === null) {
        if (process.platform === "win32") {
          const taskkill = join(
            process.env.SystemRoot ?? process.env.SYSTEMROOT ?? "C:\\Windows",
            "System32",
            "taskkill.exe",
          );
          await promisify(execFile)(taskkill, ["/T", "/F", "/PID", String(child.pid)]).catch((error) => {
            // A process can finish between the ownership check and taskkill.
            terminationError = error;
          });
        } else {
          try {
            // launch() gives this owned child its own group, including npm descendants.
            process.kill(-child.pid, "SIGKILL");
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
          }
        }
      }
      await run.closed;
      await Promise.allSettled([run.result]);
      children.delete(run);
      // taskkill can report a descendant's exit race even after the owned root closes.
      // Await close and evidence first; a genuinely live process still fails the hook deadline.
      if (terminationError && child.exitCode === null && child.signalCode === null) throw terminationError;
    }),
  );
}

afterEach(drainChildren);
beforeAll(async () => {
  await mkdir(join(root, "node_modules/.cache"), { recursive: true });
  compiled = await mkdtemp(join(root, "node_modules/.cache/vera-cli-test-"));
  cleanup.push(compiled);
  await cp(inject("cliBundle"), compiled, { recursive: true });
  await writeFile(
    join(compiled, "signal.mjs"),
    `const original = process.stdout.write.bind(process.stdout); let sent = false;
process.stdout.write = (...args) => { const result = original(...args); if (!sent && String(args[0]).includes('"turn.started"')) { sent = true; setTimeout(() => process.emit(process.env.VERA_CLI_SIGNAL_TEST), 30); } return result; };`,
  );
  if (process.env.VERA_CLI_EVIDENCE_DIR) {
    await mkdir(process.env.VERA_CLI_EVIDENCE_DIR, { recursive: true });
    evidence = await mkdtemp(join(process.env.VERA_CLI_EVIDENCE_DIR, `suite-${process.pid}-`));
    await cp(compiled, join(evidence, "bundle"), { recursive: true, errorOnExist: true, force: false });
  }
});
afterAll(async () => {
  await drainChildren();
  for (const server of servers) {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
  for (const path of cleanup) await rm(path, { recursive: true, force: true });
});
async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), "vera-cli-process-"));
  cleanup.push(dir);
  const workbench = join(dir, "Board ă");
  await cp(join(root, "tests/fixtures/workbenches/demo-board"), workbench, { recursive: true });
  // Keep the replay input identical to native sessions acceptance.
  await writeFile(join(workbench, "board.txt"), "Board uses 3.3 V.\nSecond source line.\n");
  return { dir, workbench };
}
async function focusAnalysisTool(workbench: string, tool: "parse_log" | "decode_register") {
  const path = join(workbench, ".vera/workbench.yaml");
  const config = parse(await readFile(path, "utf8"));
  // Leave the Replay context available for the tool and its citations.
  const disabled = builtinToolNames.filter((name) => name !== tool);
  config.tools.disabled = disabled;
  await writeFile(path, stringify(config));
  return disabled;
}
function launch(
  args: string[],
  env: Record<string, string> = {},
  mode: "compiled" | "npm" | "pty" = "compiled",
) {
  const environment = { ...process.env, ...env };
  delete environment.VERA_TEST;
  delete environment.OPENAI_API_KEY;
  Object.assign(environment, env);
  // npm launches build/CLI Node children through a shell: inherit the same loopback guard.
  if (mode === "npm")
    environment.NODE_OPTIONS =
      `${environment.NODE_OPTIONS ?? ""} --import=${pathToFileURL(join(compiled, "guard.mjs")).href}`.trim();
  const number = ++invocation,
    start = new Date().toISOString();
  const npmCandidates = [
    join(dirname(process.execPath), "node_modules/npm/bin/npm-cli.js"),
    resolve(dirname(process.execPath), "../lib/node_modules/npm/bin/npm-cli.js"),
  ];
  const npm = npmCandidates.find(existsSync);
  if (mode === "npm" && !npm) throw Error("Pinned npm CLI unavailable");
  const argv = [
    "--import",
    pathToFileURL(join(compiled, "guard.mjs")).href,
    ...(env.VERA_CLI_SIGNAL_TEST ? ["--import", pathToFileURL(join(compiled, "signal.mjs")).href] : []),
    ...(mode !== "npm" ? [join(compiled, "index.js"), ...args] : [npm ?? "", "run", "vera", "--", ...args]),
  ];
  const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;
  const executable = mode === "pty" ? "script" : process.execPath;
  const executedArgv =
    mode === "pty"
      ? [
          "-q",
          "-e",
          "-c",
          `stty -echo; exec ${[process.execPath, ...argv].map(quote).join(" ")}`,
          "/dev/null",
        ]
      : argv;
  const child = spawn(executable, executedArgv, {
    cwd: root,
    env: environment,
    stdio: ["pipe", "pipe", "pipe"],
    detached: process.platform !== "win32",
  });
  const closed = new Promise<void>((done) => child.once("close", () => done()));
  if (mode !== "pty") child.stdin.end();
  let stdout = "",
    stderr = "";
  const outBytes: Buffer[] = [],
    errBytes: Buffer[] = [];
  child.stdout.on("data", (data) => {
    outBytes.push(data);
    stdout += data.toString();
  });
  child.stderr.on("data", (data) => {
    errBytes.push(data);
    stderr += data.toString();
  });
  const result = new Promise<{ code: number | null; stdout: string; stderr: string }>((done, reject) => {
    child.on("error", reject);
    child.on("close", async (code) => {
      try {
        if (evidence) {
          const folder = evidence;
          const name = `process-${number}`;
          const stdoutBytes = Buffer.concat(outBytes),
            stderrBytes = Buffer.concat(errBytes);
          const executedRoot = mode === "npm" ? join(root, "src/apps/cli/dist") : compiled;
          const executedFiles = ["index.js", "grep-worker.js"];
          const executableHashes: Record<string, string> = {};
          await mkdir(join(folder, `${name}-executed-bundle`));
          for (const file of executedFiles) {
            const bytes = await readFile(join(executedRoot, file));
            await writeFile(join(folder, `${name}-executed-bundle`, file), bytes, { flag: "wx" });
            executableHashes[file] = createHash("sha256").update(bytes).digest("hex");
          }
          await writeFile(join(folder, `${name}.stdout`), stdoutBytes, { flag: "wx" });
          await writeFile(join(folder, `${name}.stderr`), stderrBytes, { flag: "wx" });
          await writeFile(
            join(folder, `${name}.json`),
            JSON.stringify(
              {
                argv: [executable, ...executedArgv],
                nodeArgv: [process.execPath, ...argv],
                cwd: root,
                startUTC: start,
                endUTC: new Date().toISOString(),
                exit: code,
                platform: process.platform,
                networkGuard: true,
                networkGuardScope: mode === "npm" ? "inherited-node-preload" : "child-preload",
                NODE_OPTIONS: environment.NODE_OPTIONS ?? null,
                executionMode: mode,
                executableRoot: executedRoot,
                executableSHA256: executableHashes,
                VERA_TEST: environment.VERA_TEST ?? null,
                stdoutSHA256: createHash("sha256").update(stdoutBytes).digest("hex"),
                stderrSHA256: createHash("sha256").update(stderrBytes).digest("hex"),
                bundle: Object.fromEntries(
                  await Promise.all(
                    (await readdir(compiled)).map(async (file) => [
                      file,
                      createHash("sha256")
                        .update(await readFile(join(compiled, file)))
                        .digest("hex"),
                    ]),
                  ),
                ),
              },
              null,
              2,
            ),
            { flag: "wx" },
          );
        }
        done({ code, stdout, stderr });
      } catch (error) {
        reject(error);
      }
    });
  });
  const run = { child, closed, result };
  children.add(run);
  // Keep rejection observed even if Vitest has already timed out the awaiting test.
  void Promise.allSettled([closed, result]).then(() => children.delete(run));
  return { child, result, output: () => stdout };
}
const events = (text: string) =>
  text
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line));
const replay = (
  workbench: string,
  script = join(root, "tests/fixtures/llm-scripts/read-then-answer.jsonl"),
  prompt = "Read the board",
) => ["run", "--workbench", workbench, "--prompt", prompt, "--provider", "replay", "--script", script];
it("parse_log returns identical cited evidence through agent sessions and vera run", async () => {
  const { dir, workbench } = await fixture();
  const disabledTools = await focusAnalysisTool(workbench, "parse_log");
  await writeFile(join(workbench, "logs/control.log"), "2026-04-12T08:00:00Z INFO ready\n\u0000\n");
  const scripts = join(dir, "scripts");
  await mkdir(scripts);
  const script = join(scripts, "parse-log.jsonl");
  await writeFile(
    script,
    [
      { toolCalls: [{ name: "parse_log", args: { path: "logs/boot-0412.log", profile: "iso" } }] },
      {
        toolCalls: [
          { name: "parse_log", args: { path: "logs/boot-0413.log", profile: "iso", levels: ["error"] } },
        ],
      },
      { toolCalls: [{ name: "parse_log", args: { path: "logs/control.log", profile: "iso" } }] },
      {
        toolCalls: [
          { name: "parse_log", args: { path: "logs/control.log", profile: "iso", pattern: "INFO" } },
        ],
      },
      {
        text: "Baseline WARN [[logs/boot-0412.log#L3-L3]]. Candidate ERROR [[logs/boot-0413.log#L4-L4]]. UTF8 log [[logs/control.log#L1-L1]].",
      },
    ]
      .map((step) => JSON.stringify(step))
      .join("\n"),
  );
  const workers = new NodeWorkerPool(pathToFileURL(join(compiled, "grep-worker.js")));
  const handle = await openDb(join(dir, "agent.db"), { workbenchId: "wb_test", appVersion: "0" });
  const service = new SessionService({
    db: handle.db,
    root: workbench,
    workers,
    disabledTools,
    gateway: new ReplayGateway({ dir: scripts, now: () => 123 }),
    clock: { now: () => new Date(123), sleep: async () => {} },
    model: () => "replay/parse-log",
    prompt: () => "Cite inspected events.",
  });
  const agent: SessionEvent[] = [];
  try {
    const session = service.create();
    service.subscribe(session.id, 0, (_seq, event) => agent.push(event));
    service.send(session.id, "Parse the captured boot logs");
    expect(await service.waitIdle(session.id)).toEqual({ stopReason: "end" });
    const cli = await launch([...replay(workbench, script), "--data", join(dir, "cli-data")], {}, "npm")
      .result;
    expect(cli.code).toBe(0);
    const cliEvents = events(cli.stdout).map((record) => record.event);
    const outputs = (records: SessionEvent[]) =>
      records.flatMap((event) => (event.type === "tool.done" ? [JSON.parse(event.summary)] : []));
    expect(outputs(cliEvents)).toEqual(outputs(agent));
    expect(outputs(agent)[0]).toMatchObject({ counts: { info: 3, warn: 1, error: 0 } });
    expect(outputs(agent)[1]).toMatchObject({
      counts: { error: 1 },
      events: [{ ref: "logs/boot-0413.log#L4-L4" }],
    });
    expect(outputs(agent)[2]).toMatchObject({ counts: { info: 1, unparsed: 1 } });
    expect(outputs(agent)[3]).toMatchObject({ code: "INVALID", reason: "invalid_arguments", isError: true });
    for (const records of [agent, cliEvents])
      expect(records.filter((event: SessionEvent) => event.type === "message.done").at(-1)).toMatchObject({
        citations: [
          { ref: "logs/boot-0412.log#L3-L3", valid: true },
          { ref: "logs/boot-0413.log#L4-L4", valid: true },
          { ref: "logs/control.log#L1-L1", valid: true },
        ],
      });
    const answer = service
      .get(session.id)
      .snapshot.items.filter((item) => item.kind === "assistant")
      .at(-1);
    if (answer?.kind !== "assistant") throw Error("Missing cited answer.");
    expect(await service.openCitation(session.id, answer.id, "logs/control.log#L1-L1")).toMatchObject({
      kind: "text",
      lines: ["2026-04-12T08:00:00Z INFO ready", "\u0000"],
      start: 1,
      end: 1,
    });
    await writeFile(join(workbench, "logs/control.log"), "2026-04-12T08:00:00Z WARN changed\n\u0000\n");
    await expect(service.openCitation(session.id, answer.id, "logs/control.log#L1-L1")).rejects.toMatchObject(
      {
        code: "NOT_FOUND",
      },
    );
  } finally {
    await service.close();
    handle.close();
    await workers.dispose();
  }
}, 60000);
it("decode_register returns identical complete cited evidence through agent sessions and vera run", async () => {
  const { dir, workbench } = await fixture();
  const disabledTools = await focusAnalysisTool(workbench, "decode_register");
  const definitionPath = "definitions/registers/vera-demo-01.json";
  const bytes = await readFile(join(workbench, definitionPath));
  const definitionRef = `${definitionPath}#L1-L${bytes.toString().trimEnd().split("\n").length}`;
  const manualRef = "sources/reference-manual.md#L7-L7";
  const scripts = join(dir, "scripts");
  await mkdir(scripts);
  const script = join(scripts, "decode-register.jsonl");
  await writeFile(
    script,
    [
      {
        toolCalls: [
          { name: "decode_register", args: { definitionPath, register: "I2C1_CR1", value: "0x81" } },
        ],
      },
      {
        toolCalls: [{ name: "decode_register", args: { definitionPath, register: "I2C1_CR1", value: "-1" } }],
      },
      { text: `Captured value129 [[${definitionRef}]]. Field meanings [[${manualRef}]].` },
    ]
      .map((step) => JSON.stringify(step))
      .join("\n"),
  );
  const workers = new NodeWorkerPool(pathToFileURL(join(compiled, "grep-worker.js")));
  const handle = await openDb(join(dir, "agent.db"), { workbenchId: "wb_test", appVersion: "0" });
  const options = {
    db: handle.db,
    root: workbench,
    workers,
    disabledTools,
    gateway: new ReplayGateway({ dir: scripts, now: () => 123 }),
    clock: { now: () => new Date(123), sleep: async () => {} },
    model: () => "replay/decode-register",
    prompt: () => "Cite captured register evidence.",
  };
  let service = new SessionService(options);
  const agent: SessionEvent[] = [];
  try {
    const session = service.create();
    service.subscribe(session.id, 0, (_seq, event) => agent.push(event));
    service.send(session.id, "Decode the captured register");
    expect(await service.waitIdle(session.id)).toEqual({ stopReason: "end" });
    const cli = await launch([...replay(workbench, script), "--data", join(dir, "cli-data")], {}, "npm")
      .result;
    expect(cli.code).toBe(0);
    const cliEvents = events(cli.stdout).map((record) => record.event);
    const outputs = (records: SessionEvent[]) =>
      records.flatMap((event) => (event.type === "tool.done" ? [JSON.parse(event.summary)] : []));
    expect(outputs(cliEvents)).toEqual(outputs(agent));
    expect(outputs(agent)).toHaveLength(2);
    expect(outputs(agent)[0]).toMatchObject({
      valueDec: "129",
      unmappedMaskHex: "0xffffff78",
      unmappedSetBitsHex: "0x00000000",
      source: { ref: definitionRef, sha256: createHash("sha256").update(bytes).digest("hex") },
      sourceRefs: [manualRef],
    });
    expect(outputs(agent)[1]).toMatchObject({ code: "INVALID", reason: "invalid_arguments", isError: true });
    for (const records of [agent, cliEvents]) {
      expect(
        records
          .filter((event: SessionEvent) => event.type === "tool.done")
          .map((event: SessionEvent) => event.type === "tool.done" && event.ok),
      ).toEqual([true, false]);
      expect(records.filter((event: SessionEvent) => event.type === "message.done").at(-1)).toMatchObject({
        citations: [
          { ref: definitionRef, valid: true },
          { ref: manualRef, valid: true },
        ],
      });
    }
    const answer = service
      .get(session.id)
      .snapshot.items.filter((item) => item.kind === "assistant")
      .at(-1);
    if (answer?.kind !== "assistant") throw Error("Missing cited answer.");
    for (const ref of [definitionRef, manualRef])
      expect(await service.openCitation(session.id, answer.id, ref)).toMatchObject({ kind: "text" });
    await service.close();
    service = new SessionService(options);
    expect(
      service
        .get(session.id)
        .snapshot.items.filter((item) => item.kind === "assistant")
        .at(-1),
    ).toMatchObject({
      citations: [
        { ref: definitionRef, valid: true },
        { ref: manualRef, valid: true },
      ],
    });
    expect(await service.openCitation(session.id, answer.id, manualRef)).toMatchObject({
      kind: "text",
      start: 7,
      end: 7,
    });
    if (evidence)
      await writeFile(
        join(evidence, "decode-register-agent.json"),
        JSON.stringify({ events: agent, snapshot: service.get(session.id).snapshot }, null, 2),
        { flag: "wx" },
      );
  } finally {
    await service.close();
    handle.close();
    await workers.dispose();
  }
}, 60000);
it("CLI loads a separately authorized user skill and extra file", async () => {
  const { workbench } = await fixture();
  const data = join(workbench, "user-data"),
    dir = join(data, "skills", "reader"),
    script = join(workbench, "skill-replay.jsonl");
  await mkdir(dir, { recursive: true });
  await writeFile(
    join(dir, "SKILL.md"),
    "---\nname: reader\ndescription: Use for CLI board review.\n---\nCLI BODY\n",
  );
  await writeFile(join(dir, "extra.md"), "CLI EXTRA");
  await writeFile(
    script,
    [
      { toolCalls: [{ name: "load_skill", args: { name: "reader" } }] },
      { text: "{{text}}", toolCalls: [{ name: "load_skill", args: { name: "reader", file: "extra.md" } }] },
      { text: "{{text}}" },
    ]
      .map((s) => JSON.stringify(s))
      .join("\n"),
  );
  const result = await launch([...replay(workbench, script), "--data", data]).result;
  expect(result.code).toBe(0);
  const records = events(result.stdout);
  const tool = records.filter((r) => r.event.type === "tool.done");
  expect(tool).toHaveLength(2);
  expect(tool.every((r) => r.event.ok)).toBe(true);
  expect(
    records
      .filter((r) => r.event.type === "message.done")
      .map((r) => r.event.text)
      .join("\n"),
  ).toContain("CLI BODY");
  expect(records.filter((r) => r.event.type === "message.done").at(-1)?.event.text).toBe("CLI EXTRA");
});
// REQ-FUNC-59308834
it("CLI offers the enabled plugin's skill and program tools and runs a resolved program", async () => {
  const { workbench } = await fixture();
  const data = join(workbench, "user-data"),
    script = join(workbench, "plugin-replay.jsonl");
  await new PluginStore({ root: join(data, "plugins") }).install(
    join(root, "tests/fixtures/plugins/echo-tools"),
  );
  const config = join(workbench, ".vera/workbench.yaml");
  await writeFile(config, `${await readFile(config, "utf8")}plugins:\n  enabled: [echo-tools]\n`);
  await writeFile(
    script,
    [
      { toolCalls: [{ name: "load_skill", args: { name: "echo-guide" } }] },
      { toolCalls: [{ name: "run_program", args: { program: "echo", args: ["version"] } }] },
      { text: "Done" },
    ]
      .map((s) => JSON.stringify(s))
      .join("\n"),
  );
  // REQ-FUNC-565e908d: the find program resolves through provisioning to this Node executable.
  const result = await launch([...replay(workbench, script), "--data", data], {
    VERA_TEST_NODE: process.execPath,
  }).result;
  expect(result.code).toBe(0);
  const tools = events(result.stdout).filter((r) => r.event.type === "tool.done");
  expect(tools.map((r) => r.event.ok)).toEqual([true, true]);
  expect(String(tools[0]?.event.summary)).toContain("Run `echo version` first.");
  const summary = String(tools[1]?.event.summary);
  expect(summary).toContain('"exitCode":0');
  expect(summary).toContain('"risk":"safe"');
  // echo-tools' echo.mjs reports the command it received.
  expect(summary).toContain('{\\"command\\":\\"version\\"');
  // Without the variable the program is not found, so it is not available to the agent.
  const missing = await launch([...replay(workbench, script), "--data", data]).result;
  const failed = events(missing.stdout).filter((r) => r.event.type === "tool.done");
  expect(String(failed[1]?.event.summary)).toMatch(/Program echo is not available/);
});
it("vera run executes a tool from an enabled plugin installed through a signed catalog", async () => {
  const { dir, workbench } = await fixture();
  const id = "electrical-model";
  const data = join(dir, "user-data");
  const source = join(dir, "catalog-source");
  const release = join(dir, "catalog");
  const official = join(root, "plugins", id);
  const target = join(source, id);
  await cp(official, target, {
    recursive: true,
    filter: (path) => path !== join(official, "src") && path !== join(official, "dist"),
  });
  await bundleToolModule(official, join(target, "dist/tools.mjs"));
  await writeFile(join(source, "catalog.yaml"), stringify({ format: 1, official: [id] }));
  await writeFile(join(source, "packs.yaml"), "[]\n");
  const built = await launch(["catalog", "build", "--source", source, "--out", release]).result;
  expect(built.code, built.stderr || built.stdout).toBe(0);
  const signingKey = inject("cliCatalogSigningKey");
  await signCatalogRelease(release, signingKey);
  const store = new PluginStore({ root: join(data, "plugins") });
  const catalog = new PluginCatalog({
    store,
    root: join(data, "plugin-catalog"),
    location: () => "http://127.0.0.1:8173/",
    channel: () => "pre-release",
    publicKey: createPublicKey(signingKey).export({ type: "spki", format: "pem" }).toString(),
    fetch: async (url) => new Response(Uint8Array.from(await readFile(join(release, new URL(url).pathname)))),
  });
  const { review } = await catalog.review(id);
  await catalog.install(id, review.sha256);
  const config = join(workbench, ".vera/workbench.yaml");
  await writeFile(config, `${await readFile(config, "utf8")}plugins:\n  enabled: [${id}]\n`);
  const script = join(dir, "electrical-replay.jsonl");
  await writeFile(
    script,
    [
      { toolCalls: [{ name: "electrical_model", args: { view: "summary" } }] },
      { text: "Checked for an electrical model." },
    ]
      .map((step) => JSON.stringify(step))
      .join("\n"),
  );

  const result = await launch([...replay(workbench, script), "--data", data]).result;
  expect(result.code, result.stderr).toBe(0);
  const tools = events(result.stdout).filter(({ event }) => event.type === "tool.done");
  expect(tools).toHaveLength(1);
  expect(tools[0]?.event.ok).toBe(true);
  expect(JSON.parse(tools[0]?.event.summary)).toMatchObject({ exists: false });
}, 60_000);
// REQ-FUNC-c44675ed, REQ-UX-46085ddf
it("CLI installs a plugin and its programs and prints their statuses", async () => {
  const { dir } = await fixture();
  const data = join(dir, "user-data"),
    plugin = join(dir, "bench-tools");
  await mkdir(plugin);
  await writeFile(
    join(plugin, "plugin.yaml"),
    [
      "format: 1",
      "id: bench-tools",
      "version: 1.0.0",
      "name: Bench tools",
      "summary: Fixture summary.",
      "description: Node and a missing analyser.",
      "ecosystem: general",
      "platforms: [windows-x64, linux-x64]",
      "programs:",
      "  node:",
      '    install: { find: { windows: ["%VERA_TEST_NODE%"], linux: ["$VERA_TEST_NODE"] } }',
      "    version: { args: [--version], match: 'v(\\d+\\.\\d+\\.\\d+)', range: '>=20' }",
      "  tshark:",
      '    install: { find: { windows: ["C:/nonexistent/tshark.exe"], linux: ["/nonexistent/tshark"] }, hint: "Install Wireshark from https://www.wireshark.org/download.html." }',
      "    version: { args: [--version], match: 'TShark (\\S+)' }",
      "",
    ].join("\n"),
  );
  const result = await launch(["plugin", "install", "--path", plugin, "--data", data], {
    VERA_TEST_NODE: process.execPath,
  }).result;
  expect(result.code).toBe(1);
  const lines = result.stdout
    .trim()
    .split(/\r?\n/)
    .map((line) => JSON.parse(line));
  expect(lines).toEqual([
    {
      name: "node",
      kind: "find",
      state: "ready",
      version: process.versions.node,
      range: ">=20",
      path: expect.any(String),
    },
    {
      name: "tshark",
      kind: "find",
      state: "missing",
      problem: "notFound",
      hint: "Install Wireshark from https://www.wireshark.org/download.html.",
      link: "https://www.wireshark.org/download.html",
    },
  ]);
  expect(existsSync(join(data, "plugins", "installed", "bench-tools", "install.json"))).toBe(true);
  expect(await readFile(join(data, "plugins", "installed", "bench-tools", "plugin.yaml"))).toEqual(
    await readFile(join(plugin, "plugin.yaml")),
  );
});
it.each(["missing-path", "missing-data", "unsupported-action"] as const)(
  "CLI rejects an invalid plugin invocation (%s) with usage exit2",
  async (problem) => {
    const { workbench } = await fixture();
    const args =
      problem === "missing-path"
        ? ["plugin", "install", "--data", workbench]
        : problem === "missing-data"
          ? ["plugin", "install", "--path", workbench]
          : ["plugin", "remove"];
    const usage = await launch(args).result;
    expect(usage.code, args.join(" ")).toBe(2);
  },
);
// REQ-FUNC-3b9f62f8 REQ-SEC-5fa5cd5e REQ-FUNC-f4381792
it("CLI checks a catalog source and builds its release", async () => {
  const { dir } = await fixture();
  const raw = join(root, "plugins");
  const out = join(dir, "release");
  const clean = await launch(["catalog", "check", "--source", raw]).result;
  expect(clean.code).toBe(0);
  expect(clean.stdout).toBe("");
  const source: string = await prepareSource(raw, join(dir, "catalog"));
  const built = await launch(["catalog", "build", "--source", source, "--out", out]).result;
  expect(built.code, built.stderr).toBe(0);
  // Every bundled plugin is official (catalog.yaml `official`); the index lists them by id.
  const officialIds = (await readdir(source, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && existsSync(join(source, entry.name, "plugin.yaml")))
    .map((entry) => entry.name)
    .sort();
  expect(officialIds.length).toBeGreaterThan(30);
  expect(built.stdout.trim()).toBe(`${officialIds.length} plugins written to ${out}`);
  const index = JSON.parse(await readFile(join(out, "index.json"), "utf8"));
  // Each zip is named after its manifest's id and version.
  const zips = await Promise.all(
    officialIds.map(async (id) => {
      const version = /^version:\s*(\S+)/m.exec(await readFile(join(source, id, "plugin.yaml"), "utf8"))?.[1];
      return [id, `${id}-${version}.zip`];
    }),
  );
  expect(index.plugins.map((plugin: { id: string; url: string }) => [plugin.id, plugin.url])).toEqual(zips);
  expect(index.plugins.find((plugin: { id: string }) => plugin.id === "serial-monitor")).toMatchObject({
    activities: ["communication", "debug"],
    keywords: ["serial", "UART", "console", "COM", "pyserial"],
  });
  for (const plugin of index.plugins) {
    expect(plugin.activities.length).toBeGreaterThan(0);
    expect(plugin.keywords.length).toBeGreaterThan(0);
    expect(plugin).not.toHaveProperty("addedAt");
    expect(plugin).not.toHaveProperty("updatedAt");
  }
  const manifest = join(source, "serial-monitor", "plugin.yaml");
  await writeFile(
    manifest,
    (await readFile(manifest, "utf8")).replace(
      /^rules:\r?\n/m,
      'rules:\n  - { match: "serial * burn *", risk: device-read }\n',
    ),
  );
  const burn = await launch(["catalog", "check", "--source", source]).result;
  expect(burn.code).toBe(1);
  expect(burn.stdout.trim()).toBe('serial-monitor: token: burn in "serial * burn *" at device-read');
  const refused = await launch(["catalog", "build", "--source", source, "--out", join(dir, "other")]).result;
  expect(refused.code).toBe(1);
  expect(existsSync(join(dir, "other"))).toBe(false);
  for (const args of [
    ["catalog", "check"],
    ["catalog", "build", "--source", source],
    ["catalog", "publish"],
  ]) {
    const usage = await launch(args).result;
    expect(usage.code, args.join(" ")).toBe(2);
  }
}, 180_000);
// REQ-SEC-bd56a6c0 REQ-SEC-daf01d33
it("CLI generates a catalog signing key pair and signs the channel indexes of a release", async () => {
  const { dir } = await fixture();
  const keys = join(dir, "keys"),
    release = join(dir, "release");
  await mkdir(keys);
  await mkdir(release);
  const privateKey = join(keys, "private.pem"),
    publicKey = join(keys, "public.pem"),
    otherPrivate = join(keys, "other.pem"),
    otherPublic = join(keys, "other.pub.pem");
  const generated = await launch(["catalog", "keygen", "--private", privateKey, "--public", publicKey])
    .result;
  expect(generated.code).toBe(0);
  expect(generated.stdout).not.toContain("PRIVATE KEY");
  const again = await launch(["catalog", "keygen", "--private", privateKey, "--public", otherPublic]).result;
  expect(again.code).toBe(1);
  expect(existsSync(otherPublic)).toBe(false);
  expect(
    (await launch(["catalog", "keygen", "--private", otherPrivate, "--public", otherPublic]).result).code,
  ).toBe(0);
  for (const name of ["index-stable.json", "index-pre-release.json"])
    await writeFile(join(release, name), `{"format":1,"plugins":[],"packs":[]}\n`);

  const wrong = await launch([
    "catalog",
    "sign",
    "--release",
    release,
    "--key",
    otherPrivate,
    "--public",
    publicKey,
  ]).result;
  expect(wrong.code).toBe(1);
  expect(existsSync(join(release, "index-stable.json.sig"))).toBe(false);
  const signed = await launch([
    "catalog",
    "sign",
    "--release",
    release,
    "--key",
    privateKey,
    "--public",
    publicKey,
  ]).result;
  expect(signed.code).toBe(0);
  expect(signed.stdout.trim()).toBe(`signed 2 indexes in ${release}`);
  const pem = await readFile(publicKey, "utf8");
  for (const name of ["index-stable.json", "index-pre-release.json"]) {
    const signature = Buffer.from(await readFile(join(release, `${name}.sig`), "utf8"), "base64");
    expect(verify(null, await readFile(join(release, name)), pem, signature)).toBe(true);
  }
  for (const args of [
    ["catalog", "keygen", "--private", privateKey],
    ["catalog", "sign", "--release", release],
    ["catalog", "sign", "--key", privateKey],
  ]) {
    const usage = await launch(args).result;
    expect(usage.code, args.join(" ")).toBe(2);
  }
}, 60_000);
// REQ-FUNC-bf809842 REQ-DATA-e3d4d5ba REQ-FUNC-997412a4
it("CLI saves a session artifact without approval and emits valid/missing references", async () => {
  const { workbench } = await fixture();
  const result = await launch([
    ...replay(workbench, join(root, "tests/fixtures/llm-scripts/save-artifact.jsonl")),
    "--approve",
    "none",
  ]).result;
  expect(result.code).toBe(0);
  const records = events(result.stdout);
  const saved = records.find((r) => r.event.type === "artifact.saved");
  expect(saved?.event).toMatchObject({ name: "summary.md", bytes: 37 });
  expect(records.some((r) => r.event.type === "approval.requested")).toBe(false);
  expect(await readFile(join(workbench, ".vera/artifacts", saved.sessionId, "summary.md"), "utf8")).toBe(
    "# Session summary\n\nBoard uses 3.3 V.\n",
  );
  expect(records.filter((r) => r.event.type === "message.done").at(-1)?.event.citations).toEqual([
    { ref: "artifact:summary.md", valid: true },
    { ref: "artifact:missing.md", valid: false },
  ]);
});
// REQ-FUNC-2e8a54c7 REQ-DATA-d968385c
it("CLI emits each whole Plan replacement without approvals", async () => {
  const { workbench } = await fixture();
  const result = await launch([
    ...replay(workbench, join(root, "tests/fixtures/llm-scripts/plan-updates.jsonl")),
    "--approve",
    "none",
  ]).result;
  expect(result.code).toBe(0);
  const records = events(result.stdout);
  const updates = records.filter((r) => r.event.type === "todo.updated");
  expect(updates.map((r) => r.event.items)).toEqual([
    [
      { id: "inspect", text: "Inspect the board", status: "in_progress" },
      { text: "Verify the pins", status: "pending" },
    ],
    [
      { text: "Verify the pins", status: "in_progress" },
      { id: "inspect", text: "Inspect the board", status: "done" },
    ],
    [{ id: "summary", text: "Board verification complete", status: "done" }],
  ]);
  expect(records.some((r) => r.event.type === "approval.requested")).toBe(false);
  expect(records.filter((r) => r.event.type === "tool.done").every((r) => r.event.ok)).toBe(true);
});
it.each(["all", "none"])("CLI --approve %s decides ask edits and ends zero", async (policy) => {
  const { dir, workbench } = await fixture();
  const script = join(dir, "edit.jsonl");
  await writeFile(
    script,
    [
      { match: "Read", toolCalls: [{ name: "read", args: { path: "board.txt" } }] },
      { toolCalls: [{ name: "edit", args: { path: "board.txt", oldString: "3.3 V", newString: "5 V" } }] },
      { text: "Done" },
    ]
      .map((line) => JSON.stringify(line))
      .join("\n"),
  );
  const result = await launch([...replay(workbench, script), "--approve", policy]).result;
  expect(result.code).toBe(0);
  const records = events(result.stdout);
  expect(records.at(-1).event).toMatchObject({ type: "turn.done", stopReason: "end" });
  expect(records.find((r) => r.event.type === "approval.decided")?.event).toMatchObject({
    decision: policy === "all" ? "approved" : "denied",
    by: "user",
  });
  expect(await readFile(join(workbench, "board.txt"), "utf8")).toBe(
    policy === "all" ? "Board uses 5 V.\nSecond source line.\n" : "Board uses 3.3 V.\nSecond source line.\n",
  );
  if (policy === "none") expect(result.stdout).toContain("The user denied this change.");
});

it("denies an unflagged non-TTY approval without blocking or changing bytes", async () => {
  const { workbench } = await fixture();
  const result = await launch(replay(workbench, join(root, "tests/fixtures/llm-scripts/edit-deny.jsonl")))
    .result;
  expect(result.code).toBe(0);
  expect(result.stderr).not.toContain("Choose A");
  expect(events(result.stdout).find((r) => r.event.type === "approval.decided")?.event).toMatchObject({
    decision: "denied",
    by: "user",
  });
  expect(await readFile(join(workbench, "board.txt"), "utf8")).toContain("3.3 V");
});

it.skipIf(process.platform !== "linux").each(["a", "d", "interrupt"])(
  "real Linux PTY approval accepts %s and drains the CLI",
  async (choice) => {
    const { workbench } = await fixture();
    const launched = launch(
      replay(workbench, join(root, "tests/fixtures/llm-scripts/edit-approve.jsonl")),
      {},
      "pty",
    );
    let answered = false;
    launched.child.stdout.on("data", () => {
      if (!answered && launched.output().includes("Choose A to approve or D to deny: ")) {
        answered = true;
        launched.child.stdin?.write(choice === "interrupt" ? "\u0003" : `${choice}\n`);
      }
    });
    const result = await launched.result;
    expect(answered, "the real process must observe both stdin and stderr as TTY").toBe(true);
    expect(result.code).toBe(choice === "interrupt" ? 1 : 0);
    expect(result.stdout).toContain(
      `"decision":"${choice === "a" ? "approved" : choice === "d" ? "denied" : "aborted"}"`,
    );
    expect(result.stdout).toContain(`"stopReason":"${choice === "interrupt" ? "aborted" : "end"}"`);
    expect(await readFile(join(workbench, "board.txt"), "utf8")).toContain(choice === "a" ? "5 V" : "3.3 V");
    await expect(readFile(join(workbench, ".vera/lock"))).rejects.toMatchObject({ code: "ENOENT" });
  },
);

it("runs ordered read/list/cited events and resumes a durable session in a new process", async () => {
  const { workbench, dir } = await fixture();
  const data = join(dir, "data");
  const first = await launch([...replay(workbench), "--data", data]).result;
  expect(first.code, first.stderr).toBe(0);
  const rows = events(first.stdout);
  const types = rows.map((row) => row.event.type);
  const selected = types.filter((type) =>
    ["message.user", "turn.started", "tool.started", "tool.done", "turn.done"].includes(type),
  );
  expect(selected).toEqual([
    "message.user",
    "turn.started",
    "tool.started",
    "tool.done",
    "tool.started",
    "tool.done",
    "turn.done",
  ]);
  expect(rows.findLast((row) => row.event.type === "message.done").event).toMatchObject({
    text: "The board uses 3.3 V [[board.txt#L1-L2]].",
    citations: [{ valid: true }],
  });
  expect(rows.filter((row) => row.event.type === "message.delta").every((row) => row.seq === undefined)).toBe(
    true,
  );
  const id = rows[0].sessionId;
  const persisted = rows.filter((row) => row.seq !== undefined).map((row) => row.seq);
  expect(persisted).toEqual([...persisted].sort((a, b) => a - b));
  const followUp = join(dir, "resume.jsonl");
  await writeFile(followUp, JSON.stringify({ text: "Earlier evidence [[{{ref}}]]." }));
  const second = await launch([
    ...replay(workbench, followUp, "Cite your earlier evidence"),
    "--data",
    data,
    "--session",
    id,
  ]).result;
  expect(second.code, second.stderr || second.stdout).toBe(0);
  const resumed = events(second.stdout);
  expect(resumed.every((row) => row.sessionId === id)).toBe(true);
  expect(resumed.filter((row) => row.event.type === "message.user")).toHaveLength(1);
  expect(resumed.findLast((row) => row.event.type === "message.done").event).toMatchObject({
    text: "Earlier evidence [[board.txt#L1-L2]].",
    citations: [{ valid: true }],
  });
  expect(
    resumed.filter((row) => row.seq !== undefined).every((row) => row.seq > Math.max(...persisted)),
  ).toBe(true);
  await expect(readFile(join(workbench, ".vera/lock"))).rejects.toMatchObject({ code: "ENOENT" });
});
it.each(["literal", "unicode", "template", "keyfile-template"])(
  "scrubs explicit replay before fragmented output and SQLite persistence (%s)",
  async (encoding) => {
    const { workbench, dir } = await fixture();
    const key = encoding.includes("template")
      ? `sk-${"fictional-proj-15".repeat(4)}`
      : `${"fictional-long-key-15".repeat(4)}"\\tail`;
    const script = join(dir, "split.jsonl");
    let source = [
      { toolCalls: [{ name: "list", args: { glob: `${key}*` } }] },
      { text: `${"prefix ".repeat(5)}${key} safe` },
    ]
      .map((step) => JSON.stringify(step))
      .join("\n");
    if (encoding.includes("template")) {
      await writeFile(join(workbench, key.slice(3)), "safe source\n");
      source = [
        { toolCalls: [{ name: "read", args: { path: key.slice(3) } }] },
        {
          text: `${"prefix ".repeat(5)}sk-{{ref}} safe`,
          toolCalls: [{ name: "list", args: { glob: "sk-{{ref}}" } }],
        },
        { text: "Finished safely." },
      ]
        .map((step) => JSON.stringify(step))
        .join("\n");
      expect(source).not.toContain(key);
    }
    if (encoding === "unicode") {
      const encoded = Array.from(key)
        .map((char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`)
        .join("");
      source = source.replaceAll(JSON.stringify(key).slice(1, -1), encoded);
      expect(JSON.parse(source.split("\n")[1] ?? "").text).toContain(key);
    }
    // Preserve ReplayGateway's documented blank/comment-line support while staging.
    await writeFile(script, `// fixture\n\n${source}\n`);
    const args = replay(workbench, script);
    const environment: Record<string, string> = { OPENAI_API_KEY: key };
    if (encoding === "keyfile-template") {
      const keyFile = join(dir, "key.txt");
      await writeFile(keyFile, `${key}\n`);
      args.push("--key-file", keyFile);
      delete environment.OPENAI_API_KEY;
    }
    const result = await launch(args, environment).result;
    expect(result.code).toBe(0);
    const deltas = events(result.stdout)
      .filter((row) => row.event.type === "message.delta")
      .map((row) => row.event.text)
      .join("");
    expect(deltas).not.toContain(key);
    expect(deltas).toContain("[REDACTED]");
    const db = new Database(join(workbench, ".vera/vera.db"), { readonly: true });
    try {
      const stored = JSON.stringify({
        messages: db.prepare("SELECT content_json FROM messages").all(),
        events: db.prepare("SELECT payload_json FROM events").all(),
        tools: db.prepare("SELECT args_json, result_json FROM tool_calls").all(),
      });
      expect(stored).not.toContain(key);
      expect(stored).not.toContain(JSON.stringify(key).slice(1, -1));
      const messages = db.prepare("SELECT content_json FROM messages WHERE role='assistant'").all() as {
        content_json: string;
      }[];
      expect(
        messages
          .flatMap((row) => JSON.parse(row.content_json).content)
          .map((block) => block.text ?? "")
          .join(""),
      ).not.toContain(key);
    } finally {
      db.close();
    }
  },
);
it("drains an owned CLI process before its temporary bundle and workbench are removed", async () => {
  const preload = join(compiled, "hold-process.mjs");
  await writeFile(preload, 'setInterval(() => {}, 1000); process.stdout.write("owned-process-ready\\n");');
  const launched = launch(["wrong"], { NODE_OPTIONS: `--import=${pathToFileURL(preload).href}` });
  await new Promise<void>((done) => {
    if (launched.output().includes("owned-process-ready")) done();
    else
      launched.child.stdout.on("data", () => {
        if (launched.output().includes("owned-process-ready")) done();
      });
  });
  expect(launched.child.exitCode).toBeNull();
  await drainChildren();
  await launched.result;
  expect(launched.child.exitCode !== null || launched.child.signalCode !== null).toBe(true);
  expect(children.size).toBe(0);
});
it("the public npm run vera command emits parsable JSONL", async () => {
  const { workbench } = await fixture();
  const result = await launch(replay(workbench), {}, "npm").result;
  expect(result.code).toBe(0);
  expect(events(result.stdout).find((row) => row.event.type === "turn.done").event.stopReason).toBe("end");
});
it("the public npm run vera command scrubs raw usage arguments", async () => {
  const key = "fictional-npm-reflected-key-15";
  const invalid = await launch(["run", `--${key}`], { OPENAI_API_KEY: key }, "npm").result;
  expect(invalid.code).toBe(2);
  expect(invalid.stdout + invalid.stderr).not.toContain(key);
  expect(invalid.stderr).toContain("Usage:");
});
it.each([["run", "--unknown"], ["run"], ["run", "--prompt", "x", "--prompt", "y"], ["wrong"]])(
  "returns usage exit2 for %j",
  async (...args) => {
    const result = await launch(args as string[]).result;
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("Usage:");
  },
);
it("prints pretty one-line events", async () => {
  const { workbench } = await fixture();
  const result = await launch([...replay(workbench), "--format", "pretty"]).result;
  expect(result.code).toBe(0);
  expect(result.stdout).toMatch(/^\S+ turn\.done \{[^\r\n]*"stopReason":"end"[^\r\n]*\}$/m);
});
it("cleans resources on a failed provider", async () => {
  const { workbench } = await fixture();
  const failed = await launch([
    "run",
    "--workbench",
    workbench,
    "--prompt",
    "Read",
    "--provider",
    "openai",
    "--model",
    "gpt-4o",
  ]).result;
  expect(failed.code).toBe(1);
  expect(failed.stdout + failed.stderr).toContain("PROVIDER");
  await expect(readFile(join(workbench, ".vera/lock"))).rejects.toMatchObject({ code: "ENOENT" });
});
it("scrubs environment/key-file secrets even in invalid arguments and explicit replay text", async () => {
  const { workbench, dir } = await fixture();
  const ambient = "fictional-env-key-15",
    key = "fictional-file-key-15";
  const file = join(dir, "key.txt"),
    script = join(dir, "secret.jsonl");
  await writeFile(file, `${key}\n`);
  await writeFile(script, `${JSON.stringify({ text: `${ambient} and ${key}` })}\n`);
  const result = await launch([...replay(workbench, script), "--key-file", file], { OPENAI_API_KEY: ambient })
    .result;
  expect(result.code).toBe(0);
  expect(result.stdout + result.stderr).not.toContain(ambient);
  expect(result.stdout + result.stderr).not.toContain(key);
  expect(result.stdout).toContain("[REDACTED]");
  const bad = await launch(["run", `--${ambient}`], { OPENAI_API_KEY: ambient }).result;
  expect(bad.code).toBe(2);
  expect(bad.stdout + bad.stderr).not.toContain(ambient);
  const invalidWithFile = await launch(["run", "--key-file", file, `--${key}`]).result;
  expect(invalidWithFile.code).toBe(2);
  expect(invalidWithFile.stderr).not.toContain(key);
});
it("rejects an irreducible first turn with structured CONTEXT_LIMIT and exit1", async () => {
  const { workbench } = await fixture();
  const args = replay(workbench);
  args[args.indexOf("--prompt") + 1] = "input".repeat(6000);
  const result = await launch(args).result;
  expect(result.code).toBe(1);
  expect(events(result.stdout).find((row) => row.event.type === "error").event).toMatchObject({
    code: "CONTEXT_LIMIT",
    messageKey: "context.budget_exceeded",
  });
  expect(events(result.stdout).find((row) => row.event.type === "turn.done").event.stopReason).toBe("limit");
});

async function endpoint(handler: RequestListener) {
  const server = createServer(handler);
  servers.push(server);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw Error("address");
  return `http://127.0.0.1:${address.port}/v1`;
}
const custom = (workbench: string, url: string, prompt = "Read the board") => [
  "run",
  "--workbench",
  workbench,
  "--prompt",
  prompt,
  "--provider",
  "custom",
  "--base-url",
  url,
  "--model",
  "org/model",
];
// REQ-NFR-4721c12f
it("reuses a provider count on the first request of a second CLI process with the same data folder", async () => {
  const { workbench, dir } = await fixture();
  const data = join(dir, "data");
  let requests = 0;
  const url = await endpoint((_req, res) => {
    requests++;
    res.writeHead(200, { "content-type": "text/event-stream" });
    const chunk = {
      id: "calibration",
      choices: [{ index: 0, delta: { content: "Measured." }, finish_reason: "stop" }],
      usage: { prompt_tokens: 4_500, completion_tokens: 4, total_tokens: 4_504 },
    };
    res.end(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`);
  });
  // The pinned context and prompt cross the explicit cold budget but fit after calibration.
  // A Windows command line cannot carry a prompt that long without pinned context.
  await writeFile(join(workbench, ".vera/WORKBENCH.md"), "pinned ".repeat(2_300));
  const plain = (await fixture()).workbench;
  const largePrompt = "context ".repeat(3_000);
  const long = (folder: string) =>
    launch([...custom(workbench, url, largePrompt), "--context-window", "30720", "--data", folder]).result;
  const cold = await long(data);
  expect(cold.code).toBe(1);
  expect(cold.stdout).toContain("CONTEXT_LIMIT");
  expect(requests).toBe(0);

  const measured = await launch([...custom(plain, url), "--data", data]).result;
  expect(measured.code).toBe(0);
  expect(
    events(measured.stdout).some(({ event }) => event.type === "usage.updated" && event.calibration),
  ).toBe(true);
  const warm = await long(data);
  expect(warm.code).toBe(0);
  expect(warm.stdout).toContain("Measured.");
  expect(requests).toBe(2);

  const isolated = await long(join(dir, "other-data"));
  expect(isolated.code).toBe(1);
  expect(isolated.stdout).toContain("CONTEXT_LIMIT");
  expect(requests).toBe(2);
}, 90_000);
it.each([false, true])(
  "scrubs a forced provider error with key-file=%j and logs no secrets",
  async (fromFile) => {
    const { workbench, dir } = await fixture();
    const key = 'fictional-key-15-"\\escaped';
    const url = await endpoint((_req, res) => {
      res
        .writeHead(500, { "content-type": "application/json" })
        .end(JSON.stringify({ error: { message: `forced ${key}` } }));
    });
    const file = join(dir, "key.txt");
    await writeFile(file, `${key}\n`);
    const result = await launch(
      [...custom(workbench, url), ...(fromFile ? ["--key-file", file] : [])],
      fromFile ? {} : { OPENAI_API_KEY: key },
    ).result;
    expect(result.code).toBe(1);
    const output = result.stdout + result.stderr;
    expect(output).not.toContain(key);
    expect(output).not.toContain(JSON.stringify(key).slice(1, -1));
    expect(
      events(result.stdout).some((row) => row.event.type === "error" && row.event.code === "PROVIDER"),
    ).toBe(true);
    await expect(readFile(join(workbench, ".vera/lock"))).rejects.toMatchObject({ code: "ENOENT" });
  },
);
it("scrubs a streaming key split across provider chunks", async () => {
  const { workbench } = await fixture(),
    key = "fictional-cross-chunk-15";
  const url = await endpoint((_req, res) => {
    res.writeHead(200, { "content-type": "text/event-stream" });
    for (const text of [key.slice(0, 10), key.slice(10), " safe"])
      res.write(
        `data: ${JSON.stringify({ id: "x", choices: [{ index: 0, delta: { content: text }, finish_reason: null }] })}\n\n`,
      );
    res.end(
      `data: ${JSON.stringify({ id: "x", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`,
    );
  });
  const result = await launch(custom(workbench, url), { OPENAI_API_KEY: key }).result;
  expect(result.code).toBe(0);
  const text = events(result.stdout)
    .filter((row) => row.event.type === "message.delta")
    .map((row) => row.event.text)
    .join("");
  expect(text).toBe("[REDACTED] safe");
});
it("budgets a long first turn before each real gateway request and refuses an irreducible request locally", async () => {
  const { workbench, dir } = await fixture();
  await writeFile(join(workbench, "large.txt"), "long source ".repeat(3000));
  const requests: { messages: { role: string; content: unknown }[]; max_tokens?: number }[] = [];
  const url = await endpoint((req, res) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      requests.push(JSON.parse(body));
      res.writeHead(200, { "content-type": "text/event-stream" });
      const step = requests.length;
      const delta =
        step < 3
          ? {
              tool_calls: [
                {
                  index: 0,
                  id: `call_${step}`,
                  type: "function",
                  function: { name: "read", arguments: JSON.stringify({ path: "large.txt" }) },
                },
              ],
            }
          : { content: "Budget respected." };
      res.end(
        `data: ${JSON.stringify({ id: `x${step}`, choices: [{ index: 0, delta, finish_reason: step < 3 ? "tool_calls" : "stop" }] })}\n\ndata: [DONE]\n\n`,
      );
    });
  });
  const budget = ["--context-window", "24576"];
  const good = await launch([...custom(workbench, url), ...budget]).result;
  expect(good.code).toBe(0);
  expect(requests).toHaveLength(3);
  const rows = events(good.stdout);
  const turnEnd = rows.findIndex(({ event }) => event.type === "turn.done");
  expect(rows[turnEnd]?.event).toMatchObject({ type: "turn.done", stopReason: "end" });
  const usages = rows
    .slice(0, turnEnd)
    .filter((row) => row.event.type === "usage.updated" && row.event.contextTokens !== undefined)
    .map((row) => row.event);
  expect(usages).toHaveLength(3);
  expect(usages.every((usage) => usage.contextTokens <= usage.inputBudgetTokens)).toBe(true);
  expect(JSON.stringify(requests.slice(1))).toContain("context truncated");
  const transcriptFile = join(dir, "data", "settings.json");
  const bad = await launch([
    ...custom(workbench, url, "input".repeat(6000)),
    ...budget,
    "--data",
    join(dir, "data"),
  ]).result;
  expect(bad.code).toBe(1);
  expect(requests).toHaveLength(3);
  expect(bad.stdout).toContain("CONTEXT_LIMIT");
  expect(await readFile(transcriptFile, "utf8")).not.toContain("api_key");
}, 15000);
it("times out real pathological grep at the production deadline then replaces the worker for a later grep", async () => {
  const { workbench, dir } = await fixture();
  await writeFile(join(workbench, "00-good.txt"), "ok\n");
  await writeFile(join(workbench, "99-bad.txt"), `${"a".repeat(30000)}!`);
  const script = join(dir, "timeout.jsonl");
  await writeFile(
    script,
    [
      {
        toolCalls: [
          { name: "grep", args: { pattern: "ok|(a+)+$", glob: "*good.txt", maxResults: 500 } },
          { name: "grep", args: { pattern: "(a+)+$", glob: "*bad.txt" } },
        ],
      },
      { toolCalls: [{ name: "grep", args: { pattern: "ok", glob: "00*" } }] },
      { text: "Worker recovered." },
    ]
      .map((step) => JSON.stringify(step))
      .join("\n"),
  );
  const result = await launch(replay(workbench, script)).result;
  expect(result.code).toBe(0);
  const done = events(result.stdout)
    .filter((row) => row.event.type === "tool.done")
    .map((row) => row.event);
  expect(done).toHaveLength(3);
  expect(done[1].summary).toContain('"reason":"timeout"');
  expect(done[1].durationMs).toBeGreaterThanOrEqual(9500);
  expect(done[2]).toMatchObject({ ok: true });
  expect(done[2].summary).toContain("00-good.txt");
}, 25000);
it.skipIf(process.platform === "win32")(
  "aborts an active streamed turn on native SIGINT and removes its workbench lock",
  async () => {
    const { workbench } = await fixture();
    const url = await endpoint((_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(
        `data: ${JSON.stringify({ id: "x", choices: [{ index: 0, delta: { content: "Started" }, finish_reason: null }] })}\n\n`,
      );
    });
    const running = launch(custom(workbench, url));
    try {
      // Process startup is separate from the production turn/worker deadlines.
      await expect.poll(running.output, { timeout: 10000 }).toContain("turn.started");
      running.child.kill("SIGINT");
      const result = await running.result;
      expect(result.code).toBe(1);
      expect(result.stdout).toContain('"stopReason":"aborted"');
      await expect(readFile(join(workbench, ".vera/lock"))).rejects.toMatchObject({ code: "ENOENT" });
    } finally {
      // Drain even after a readiness assertion fails, before suite bundle cleanup.
      if (running.child.exitCode === null && running.child.signalCode === null) running.child.kill("SIGTERM");
      await running.result;
    }
  },
  20000,
);
it.each(["SIGINT", "SIGTERM"])(
  "drains an active real CLI process when its %s handler fires",
  async (signal) => {
    const { workbench } = await fixture();
    const url = await endpoint((_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(
        `data: ${JSON.stringify({ id: "x", choices: [{ index: 0, delta: { content: "Started" }, finish_reason: null }] })}\n\n`,
      );
    });
    const result = await launch(custom(workbench, url), { VERA_CLI_SIGNAL_TEST: signal }).result;
    expect(result.code).toBe(1);
    expect(result.stdout).toContain('"stopReason":"aborted"');
    await expect(readFile(join(workbench, ".vera/lock"))).rejects.toMatchObject({ code: "ENOENT" });
  },
);
it("cleans owned temporary data/scripts on success and startup failure while retaining supplied data", async () => {
  const { workbench, dir } = await fixture();
  const temporary = join(dir, "owned");
  await mkdir(temporary);
  const env = { TMPDIR: temporary, TEMP: temporary, TMP: temporary };
  expect((await launch(replay(workbench), env).result).code).toBe(0);
  expect(await readdir(temporary)).toEqual([]);
  const failed = await launch(replay(workbench, join(dir, "missing.jsonl")), env).result;
  expect(failed.code).toBe(1);
  expect(await readdir(temporary)).toEqual([]);
  const supplied = join(dir, "supplied");
  await mkdir(supplied);
  await writeFile(join(supplied, "keep.txt"), "original");
  expect((await launch([...replay(workbench), "--data", supplied], env).result).code).toBe(0);
  expect(await readFile(join(supplied, "keep.txt"), "utf8")).toBe("original");
  expect(await readFile(join(supplied, "settings.json"), "utf8")).not.toContain("api_key");
  expect(await readdir(temporary)).toEqual([]);
});

// REQ-FUNC-13ab0001 REQ-SEC-13ab0002 REQ-SEC-13ab0003 REQ-FUNC-13ab0007
it("scoped CLI local Git clone and pulled helper require explicit machine hash review before real execution", async () => {
  const { dir, workbench: source } = await fixture(),
    bench = join(dir, "clone"),
    data = join(dir, "machine"),
    other = join(dir, "other-machine");
  await mkdir(join(source, ".vera/plugins"), { recursive: true });
  await cp(join(root, "tests/fixtures/plugins/echo-tools"), join(source, ".vera/plugins/echo-tools"), {
    recursive: true,
  });
  const config = join(source, ".vera/workbench.yaml");
  const unrelatedTools = builtinToolNames.filter((tool) => tool !== "load_skill" && tool !== "run_program");
  const configText = (await readFile(config, "utf8"))
    .replace("permission_mode: ask", "permission_mode: bypass")
    .replace("tools:\n  disabled: []", `tools:\n  disabled: [${unrelatedTools.join(", ")}]`);
  await writeFile(config, `${configText}plugins:\n  enabled: [echo-tools]\n`);
  const script = join(dir, "scoped.jsonl");
  await writeFile(
    script,
    [
      { toolCalls: [{ name: "load_skill", args: { name: "echo-guide" } }] },
      { toolCalls: [{ name: "run_program", args: { program: "echo", args: ["version"] } }] },
      { text: "Done" },
    ]
      .map((row) => JSON.stringify(row))
      .join("\n"),
  );
  const git = async (cwd: string, ...args: string[]) =>
    promisify(execFile)("git", ["-c", "core.hooksPath=", "-c", "commit.gpgsign=false", ...args], {
      cwd,
      env: {
        ...process.env,
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null",
      },
    });
  await git(source, "init");
  await git(source, "add", ".");
  await git(
    source,
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@invalid",
    "commit",
    "-m",
    "portable package",
  );
  await git(dir, "clone", "--local", source, bench);
  const command = async (action: string, extra: string[] = [], machine = data) =>
    launch(["plugin", action, "--workbench", bench, "--data", machine, ...extra], {
      VERA_TEST_NODE: process.execPath,
    }).result;
  const requests: string[] = [];
  const url = await endpoint((req, res) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      const payload = JSON.parse(body) as { messages: { role: string; content: unknown }[] };
      requests.push(JSON.stringify(payload.messages.filter((message) => message.role === "system")));
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end(
        `data: ${JSON.stringify({ id: "scoped", choices: [{ index: 0, delta: { content: "Ready" }, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ id: "scoped", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`,
      );
    });
  });
  const prompt = async () => {
    const result = await launch([...custom(bench, url), "--data", data], {
      OPENAI_API_KEY: "fixture-scoped-local-only",
      VERA_TEST_NODE: process.execPath,
    }).result;
    expect(result.code).toBe(0);
    return requests.at(-1) ?? "";
  };
  const listed = await command("list");
  expect(listed.code).toBe(0);
  expect(JSON.parse(listed.stdout)).toMatchObject([
    { id: "echo-tools", source: "workbench", issues: [{ code: "untrusted" }] },
  ]);
  const run = async () =>
    launch([...replay(bench, script), "--data", data, "--approve", "all"], {
      VERA_TEST_NODE: process.execPath,
    }).result;
  const denied = await run();
  expect(denied.code).toBe(0);
  const deniedTools = events(denied.stdout).filter((row) => row.event.type === "tool.done");
  expect(deniedTools.map((row) => row.event.ok)).toEqual([false, false]);
  expect((await command("provision", ["--id", "echo-tools"])).code).toBe(1);
  const untrustedPrompt = await prompt();
  expect(untrustedPrompt).not.toContain("echo-guide");
  expect(untrustedPrompt).not.toContain("<programs>");
  const review = await command("review", ["--id", "echo-tools"]);
  expect(review.code).toBe(0);
  const hash = JSON.parse(review.stdout).sha256;
  expect((await command("trust", ["--id", "echo-tools", "--sha256", hash])).code).toBe(0);
  expect((await command("provision", ["--id", "echo-tools"])).code).toBe(0);
  const used = await run();
  expect(used.code).toBe(0);
  const trustedPrompt = await prompt();
  expect(trustedPrompt).toContain("echo-guide");
  expect(trustedPrompt).toContain("<programs>");
  const tools = events(used.stdout).filter((row) => row.event.type === "tool.done");
  expect(tools.map((row) => row.event.ok)).toEqual([true, true]);
  expect(String(tools[1]?.event.summary)).toContain('"exitCode":0');
  expect(String(tools[1]?.event.summary)).toContain("command");
  expect(JSON.parse((await command("list", [], other)).stdout)[0].issues).toContainEqual({
    code: "untrusted",
  });
  const helper = join(source, ".vera/plugins/echo-tools/echo.mjs");
  await writeFile(helper, `${await readFile(helper, "utf8")}\nconsole.log('PULLED-HELPER');\n`);
  await git(source, "add", ".");
  await git(
    source,
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@invalid",
    "commit",
    "-m",
    "helper change",
  );
  await git(bench, "pull", "--ff-only");
  expect(JSON.parse((await command("list")).stdout)[0].issues).toContainEqual({ code: "changed" });
  expect((await command("trust", ["--id", "echo-tools", "--sha256", hash])).code).toBe(1);
  const pulledDenied = await run();
  expect(
    events(pulledDenied.stdout)
      .filter((row) => row.event.type === "tool.done")
      .map((row) => row.event.ok),
  ).toEqual([false, false]);
  const changedPrompt = await prompt();
  expect(changedPrompt).not.toContain("echo-guide");
  expect(changedPrompt).not.toContain("<programs>");
  const nextHash = JSON.parse((await command("review", ["--id", "echo-tools"])).stdout).sha256;
  expect(nextHash).not.toBe(hash);
  expect((await command("trust", ["--id", "echo-tools", "--sha256", nextHash])).code).toBe(0);
  const after = await run();
  expect(
    events(after.stdout)
      .filter((row) => row.event.type === "tool.done")
      .at(-1)?.event.summary,
  ).toContain("PULLED-HELPER");
  expect((await git(bench, "status", "--porcelain", "--untracked-files=no")).stdout).toBe("");
}, 120000);

// REQ-SEC-3856567c
it("CLI Bypass refuses configured application-data reads and writes", async () => {
  const { dir, workbench } = await fixture();
  const config = join(workbench, ".vera/workbench.yaml");
  await writeFile(
    config,
    (await readFile(config, "utf8")).replace("permission_mode: ask", "permission_mode: bypass"),
  );
  const data = join(dir, "bypass-data");
  await mkdir(data);
  const path = join(data, "private.txt");
  await writeFile(path, "PRIVATE_APPLICATION_BYTES");
  const script = join(dir, "bypass-data.jsonl");
  await writeFile(
    script,
    [
      { match: "Read the board", toolCalls: [{ name: "read", args: { path } }] },
      { toolCalls: [{ name: "write", args: { path: join(data, "new.txt"), content: "changed" } }] },
      { text: "Guard checked" },
    ]
      .map((value) => JSON.stringify(value))
      .join("\n"),
  );
  const result = await launch([...replay(workbench, script), "--data", data]).result;
  expect(result.code).toBe(0);
  expect(result.stdout).toContain("VERA application data");
  expect(result.stdout).not.toContain("PRIVATE_APPLICATION_BYTES");
  expect(await readFile(path, "utf8")).toBe("PRIVATE_APPLICATION_BYTES");
  await expect(readFile(join(data, "new.txt"))).rejects.toMatchObject({ code: "ENOENT" });
  const rows = events(result.stdout).filter((row) => row.event.type === "tool.done");
  expect(rows).toHaveLength(2);
  for (const event of rows) expect(event.event.ok).toBe(false);
});

it("CLI Bypass analyzes sibling inputs with canonical paths and no outside index storage", async () => {
  const { dir, workbench } = await fixture();
  const config = join(workbench, ".vera/workbench.yaml");
  await writeFile(
    config,
    (await readFile(config, "utf8")).replace("permission_mode: ask", "permission_mode: bypass"),
  );
  const sibling = join(dir, "sibling");
  await mkdir(sibling);
  const log = join(sibling, "capture.log");
  const definition = join(sibling, "register.json");
  await writeFile(log, "2026-11-16T12:00:00Z INFO SIBLING_CAPTURE\n");
  await writeFile(
    definition,
    JSON.stringify({
      schemaVersion: 1,
      device: { id: "fixture", revision: "A" },
      sourceRefs: ["manual.md#L1-L1"],
      registers: [{ name: "CTRL", widthBits: 8, fields: [] }],
    }),
  );
  const script = join(dir, "sibling.jsonl");
  await writeFile(
    script,
    [
      { match: "Read the board", toolCalls: [{ name: "parse_log", args: { path: log, profile: "iso" } }] },
      {
        toolCalls: [
          { name: "decode_register", args: { definitionPath: definition, register: "CTRL", value: "1" } },
        ],
      },
      { text: "Sibling analysis completed" },
    ]
      .map((value) => JSON.stringify(value))
      .join("\n"),
  );
  const result = await launch(replay(workbench, script)).result;
  expect(result.code).toBe(0);
  const done = events(result.stdout).filter((row) => row.event.type === "tool.done");
  expect(done).toHaveLength(2);
  for (const row of done) expect(row.event.ok).toBe(true);
  expect(result.stdout).toContain("SIBLING_CAPTURE");
  expect(result.stdout.replaceAll("\\\\", "/")).toContain(sibling.replaceAll("\\", "/"));
  expect((await readdir(sibling)).sort()).toEqual(["capture.log", "register.json"]);
});

it.each([true, false])(
  "CLI masking honors agent=%s for a credential file read and exports independently",
  async (agent) => {
    const { workbench, dir } = await fixture();
    const key = "fictional-mask04-cli-credential";
    const config = join(workbench, ".vera/workbench.yaml");
    await writeFile(
      config,
      `${await readFile(config, "utf8")}privacy:\n  mask:\n    agent: ${agent ? "on" : "off"}\n    exports: ${agent ? "off" : "on"}\n`,
    );
    await writeFile(join(workbench, "private.txt"), key);
    const script = join(dir, "mask04.jsonl");
    await writeFile(
      script,
      [
        { toolCalls: [{ name: "read", args: { path: "private.txt" } }] },
        { toolCalls: [{ name: "artifact_save", args: { name: "report.txt", content: key } }] },
        { text: `Result ${key}` },
      ]
        .map((step) => JSON.stringify(step))
        .join("\n"),
    );
    const result = await launch(replay(workbench, script), { OPENAI_API_KEY: key }).result;
    expect(result.code).toBe(0);
    const records = events(result.stdout);
    const read = records.find((row) => row.event.type === "tool.done");
    expect(read.event.ok).toBe(true);
    expect(read.event.summary).toContain(agent ? "[REDACTED]" : key);
    expect(records.filter((row) => row.event.type === "message.done").at(-1).event.text).toContain(
      agent ? "[REDACTED]" : key,
    );
    expect(result.stderr).not.toContain(key);
    const saved = records.find((row) => row.event.type === "artifact.saved");
    expect(await readFile(join(workbench, ".vera/artifacts", saved.sessionId, "report.txt"), "utf8")).toBe(
      agent ? key : "[REDACTED]",
    );
  },
);

it("CLI preserves pin with an MQTT username of pi and masks the password in replay output", async () => {
  const { workbench, dir } = await fixture();
  const password = 'mqtt-password-385"\\canary';
  const escaped = JSON.stringify(password).slice(1, -1);
  const script = join(dir, "mqtt-masking.jsonl");
  await writeFile(script, JSON.stringify({ text: `Check pin. Raw ${password}. Escaped ${escaped}.` }));
  const result = await launch(replay(workbench, script), {
    VERA_MQTT_USERNAME_X: "pi",
    VERA_MQTT_PASSWORD_X: password,
  }).result;
  expect(result.code).toBe(0);
  const message = events(result.stdout).findLast((row) => row.event.type === "message.done");
  expect(message?.event.text).toBe("Check pin. Raw [REDACTED]. Escaped [REDACTED].");
  expect(result.stdout + result.stderr).not.toContain("mqtt-password-385");
}, 15_000);

it.each([true, false])(
  // REQ-SEC-cf3aa5a4: a credential shorter than 16 characters is not masked, whatever the agent
  // masking choice, and the CLI says which one; the masked case is the 25-character test above.
  "CLI leaves a short MQTT credential visible with agent=%s and names it on stderr",
  async (agent) => {
    const { workbench, dir } = await fixture();
    const config = join(workbench, ".vera/workbench.yaml");
    await writeFile(
      config,
      `${await readFile(config, "utf8")}privacy:\n  mask:\n    agent: ${agent ? "on" : "off"}\n`,
    );
    const script = join(dir, "model-reference.jsonl");
    await writeFile(script, JSON.stringify({ text: "Ready" }));
    const result = await launch(replay(workbench, script), { VERA_MQTT_PASSWORD_FIXTURE: "script" }).result;
    expect(result.code).toBe(0);
    const refs = events(result.stdout)
      .filter((row) => row.event.type === "session.updated" && row.event.modelRef !== undefined)
      .map((row) => row.event.modelRef);
    expect(refs).toContain("replay/script");
    expect(result.stderr).toContain(
      "vera: mqtt:fixture is shorter than 16 characters and is not masked in output.",
    );
    expect(result.stderr).not.toContain("replay/script");
  },
);
it("declines the offline terminal preview before rendering on redirected streams", async () => {
  const result = await launch(["chat", "--lang", "en"]).result;
  expect(result.code).toBe(2);
  expect(result.stdout).toBe("");
  expect(result.stderr).toContain("interactive terminal");
  expect(result.stderr).not.toContain("\x1b");
});
