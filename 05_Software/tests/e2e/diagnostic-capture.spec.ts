// REQ-FUNC-c3ab7fe5 REQ-SEC-c828aa3b REQ-DATA-c4be21a4 REQ-SEC-e7d03547 REQ-DATA-a539f49a REQ-FUNC-3d74b52d
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron, type ElectronApplication, expect, type Page, test } from "@playwright/test";
import {
  type Channel,
  DIAGNOSTIC_EXCERPTS_MAX,
  type DiagnosticEntry,
  diagnosticManifestSchema,
  type ProgramRunRecord,
  type Request,
  type Response,
  type VeraBridge,
} from "@vera/shared";
import { strFromU8, unzipSync } from "fflate";
import { installNetworkGuard, outboundAttempts } from "./network-guard.js";

const invoke = <C extends Channel>(page: Page, channel: C, request: Request<C>): Promise<Response<C>> =>
  page.evaluate(
    async ({ channel, request }) =>
      (window as unknown as { vera: VeraBridge }).vera.invoke(channel as never, request as never),
    { channel, request },
  ) as Promise<Response<C>>;
const quote = (value: string) =>
  process.platform === "win32" ? `'${value.replaceAll("'", "''")}'` : `'${value.replaceAll("'", "'\"'\"'")}'`;
const node = (code: string) =>
  `${process.platform === "win32" ? "& " : ""}${quote(process.execPath)} -e ${quote(code)}`;
// A fictive value saved as a provider key once the commands ran, so the export must mask it.
const SECRET = "diag-fictive-provider-key-5150";

test("a capture traces a delegated session's failing run to its exit code and leaves out another workbench", async () => {
  test.setTimeout(180000);
  const evidence = resolve(process.env.VERA_DIAGNOSTIC_EVIDENCE_DIR ?? "test-outputs/diagnostic-capture");
  await mkdir(evidence, { recursive: true });
  const scratch = await realpath(await mkdtemp(join(evidence, "owned-")));
  const benchA = join(scratch, "bench-a");
  const benchB = join(scratch, "bench-b");
  const scripts = join(scratch, "scripts");
  for (const folder of [benchA, benchB, scripts]) await mkdir(folder);
  const script = (name: string, rows: unknown[]) =>
    writeFile(join(scripts, `${name}.jsonl`), rows.map((row) => JSON.stringify(row)).join("\n"));
  const call = (name: string, args: Record<string, unknown>) => ({ toolCalls: [{ name, args }] });
  await script("coordinate", [
    call("session_launch", { instruction: "Run the failing check", modelRef: "replay/child" }),
    call("session_wait", { sessionId: "{{sessionId}}", turnId: "{{turnId}}", waitMs: 30000 }),
    { text: "Coordinator saw the child" },
  ]);
  await script("child", [
    call("run_command", { command: node(`console.log('checking ${SECRET}'); process.exit(3)`) }),
    { text: "Child reported exit 3" },
  ]);
  // The same scenario again under other script names: a replay script is read once per model.
  await script("coordinate-again", [
    call("session_launch", { instruction: "Run the failing check", modelRef: "replay/child-again" }),
    call("session_wait", { sessionId: "{{sessionId}}", turnId: "{{turnId}}", waitMs: 30000 }),
    { text: "Coordinator saw the child" },
  ]);
  // The key is a stored credential by then, and a command naming one is refused: this one names none.
  await script("child-again", [
    call("run_command", { command: node("console.log('checking again'); process.exit(3)") }),
    { text: "Child reported exit 3" },
  ]);
  await script("other", [
    call("run_command", { command: node("console.log('other bench')") }),
    { text: "Other bench done" },
  ]);
  const env = Object.fromEntries(
    Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
  delete env.ELECTRON_RUN_AS_NODE;
  env.VERA_REPLAY_DIR = scripts;
  env.VERA_TEST_DIALOG_PATH = benchA;
  const profile = join(scratch, "profile");
  let app: ElectronApplication | undefined = await _electron.launch({
    executablePath: resolve(
      "node_modules/electron/dist",
      process.platform === "win32" ? "electron.exe" : "electron",
    ),
    args: [resolve("src/apps/desktop"), `--user-data-dir=${profile}`],
    env,
    chromiumSandbox: true,
  });
  try {
    await installNetworkGuard(app);
    const page = await app.firstWindow();
    const dialogPath = (path: string) =>
      (app as ElectronApplication).evaluate((_electron, path) => {
        process.env.VERA_TEST_DIALOG_PATH = path;
      }, path);
    await invoke(page, "app.settings.update", { showAdvanced: true });
    await invoke(page, "app.settings.delegatedFullAccess.set", { enabled: true, acknowledged: true });
    const create = async (name: string, folder: string) => {
      await dialogPath(folder);
      await page.locator('[data-i18n="nav.welcome"]').click();
      await page.locator("#workbench-name").fill(name);
      await page.locator('[data-action="choose-create"]').click();
      await page.locator('[data-action="create-workbench"]').click();
      await expect(page.locator('[data-session][aria-current="page"]')).toBeVisible();
      await expect(page.locator(".workbench-group-name", { hasText: name })).toBeVisible();
      return (await invoke(page, "workbench.config.get", {})).config.id;
    };
    const editAdvanced = async () => {
      await page.locator('.workbench-group-name[aria-current="page"]').click();
      await expect(page.locator('[data-workbench="active"]')).toBeVisible();
      await page.locator('[data-action="edit-workbench-overview"]').click();
      await page.locator('[data-project-section="advanced"]').click();
      await expect(page.locator("[data-diagnostic-capture-panel]")).toBeVisible();
    };
    const send = async (model: string, reply: string) => {
      const selected = '[data-session][aria-current="page"]';
      await page.locator('[data-action="new-session"]').click();
      // An empty session is shown (a new one, or the empty one New session reuses) before it is configured.
      await expect(page.locator("[data-transcript]")).toContainText("Start by sending a message.");
      const sessionId = await page.locator(selected).getAttribute("data-session");
      if (!sessionId) throw Error("Missing session");
      await page.locator(".composer [data-permission-picker]").selectOption("bypass");
      await page.locator('[data-action="confirm-bypass"]').click();
      // The warning closes once the mode is set and gives focus back to the picker; text typed before
      // then would land in the picker.
      await expect(page.locator(".composer [data-permission-picker]")).toBeFocused();
      await invoke(page, "session.model.set", { sessionId, modelRef: `replay/${model}` });
      await expect(page.locator(".composer [data-model-picker]")).toHaveValue(`replay/${model}`);
      const input = page.getByRole("textbox", { name: "Message", exact: true });
      await input.fill(`Start ${model}`);
      await input.press("Enter");
      await expect(page.locator("[data-transcript]")).toContainText(reply, { timeout: 60000 });
      await expect(input).toBeEnabled();
      return sessionId;
    };

    // 1. Start a capture of workbench A from Edit workbench > Advanced; the sidebar shows it.
    const idA = await create("Diagnostics bench", benchA);
    const settingsBefore = await readFile(join(profile, "settings.json"), "utf8");
    const configBefore = await readFile(join(benchA, ".vera", "workbench.yaml"), "utf8");
    await editAdvanced();
    await page.locator("[data-capture-minutes]").selectOption("15");
    await page.locator('[data-action="capture-start"]').click();
    await expect(page.locator('[data-capture-state="active"]')).toBeVisible();
    await expect(page.locator("[data-capture-marker]")).toHaveCount(1);
    expect(await readFile(join(profile, "settings.json"), "utf8")).toBe(settingsBefore);
    expect(await readFile(join(benchA, ".vera", "workbench.yaml"), "utf8")).toBe(configBefore);
    await page.keyboard.press("Escape");

    // 2. Under the Verbose detail level, a parent session delegates; the child runs a benign program that
    // exits with code 3. A second capture below repeats it under Minimal and must record the same.
    await invoke(page, "workbench.config.update", { patch: { chat: { detail: "verbose" } } });
    const parentId = await send("coordinate", "Coordinator saw the child");

    // 3. Another workbench works while A's capture runs; none of it may enter A's bundle.
    const idB = await create("Other bench", benchB);
    const otherId = await send("other", "Other bench done");
    await page.locator(".workbench-group-name", { hasText: "Diagnostics bench" }).click();
    await expect(page.locator("[data-capture-marker]")).toHaveCount(1);

    // 4. Stop from the editor, then export with the child run's output chosen as an excerpt.
    await editAdvanced();
    await page.locator('[data-action="capture-stop"]').click();
    await expect(page.locator('[data-capture-state="stopped"]')).toHaveAttribute(
      "data-capture-reason",
      "user",
    );
    await expect(page.locator("[data-capture-marker]")).toHaveCount(0);
    const status = await invoke(page, "diagnostics.capture.status", { workbenchId: idA });
    const captureId = status.capture?.id ?? "";
    const runs = await invoke(page, "diagnostics.capture.runs", { workbenchId: idA, captureId });
    expect(runs.runs).toHaveLength(1);
    const runId = runs.runs[0]?.id ?? "";
    let saved = await invoke(page, "providers.save", { provider: "openai", apiKey: SECRET, model: "unused" });
    if (saved.status === "consent-required")
      saved = await invoke(page, "providers.save", {
        provider: "openai",
        apiKey: SECRET,
        model: "unused",
        storageConsent: false,
      });
    expect(saved.status).toBe("saved");
    const preview = await invoke(page, "diagnostics.capture.preview", { workbenchId: idA, captureId, runId });
    expect(preview.text).toContain("checking [REDACTED]");
    // Fill the list with fixture run records rather than launching hundreds of processes.
    const runFolder = join(benchA, ".vera", "runs");
    const original = JSON.parse(await readFile(join(runFolder, `${runId}.json`), "utf8")) as ProgramRunRecord;
    const extraIds = Array.from(
      { length: DIAGNOSTIC_EXCERPTS_MAX - 1 },
      (_, index) => `01JDRVN${String(index).padStart(19, "0")}`,
    );
    for (const id of extraIds) {
      await writeFile(
        join(runFolder, `${id}.json`),
        JSON.stringify({ ...original, id, toolCallId: undefined }),
      );
      await writeFile(join(runFolder, `${id}.log`), `Fixture ${id}\n`);
    }

    const zip = join(scratch, "bundle.zip");
    await dialogPath(zip);
    await page.locator('[data-action="capture-export-choose"]').click();
    const checkboxes = page.locator('[data-action="capture-excerpt"]');
    const selected = page.locator('[data-action="capture-excerpt"]:checked');
    const selectAll = page.getByRole("button", { name: "Select all", exact: true });
    await expect(checkboxes).toHaveCount(DIAGNOSTIC_EXCERPTS_MAX);
    await expect(selected).toHaveCount(0);
    await selectAll.click();
    await expect(selected).toHaveCount(DIAGNOSTIC_EXCERPTS_MAX);
    await page.getByRole("button", { name: "Deselect all", exact: true }).click();
    await expect(selected).toHaveCount(0);
    await selectAll.click();
    await expect(page.locator("[data-capture-preview]")).toHaveCount(DIAGNOSTIC_EXCERPTS_MAX);
    await page.getByRole("button", { name: "Export ZIP", exact: true }).click();
    await expect(page.locator("[data-capture-exported]")).toBeVisible();
    expect(await outboundAttempts(app)).toEqual([]);

    // 5. Follow the call to the run and its exit code from the bundle alone.
    const files = unzipSync(new Uint8Array(await readFile(zip)));
    const folder = `vera-diagnostics-${captureId}`;
    const text = (name: string) => strFromU8(files[`${folder}/${name}`] as Uint8Array);
    const manifest = diagnosticManifestSchema.parse(JSON.parse(text("manifest.json")));
    expect([...manifest.privacy.excerpts].sort()).toEqual([runId, ...extraIds].sort());
    expect(Object.keys(files).sort()).toEqual(manifest.files.map((name) => `${folder}/${name}`).sort());
    for (const id of extraIds) expect(text(`excerpts/${id}.txt`)).toBe(`Fixture ${id}\n`);
    const timeline = text("timeline.jsonl")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as DiagnosticEntry);
    await writeFile(join(evidence, "manifest.json"), text("manifest.json"));
    await writeFile(join(evidence, "summary.md"), text("summary.md"));
    expect(manifest).toMatchObject({
      workbenchId: idA,
      complete: true,
      sessions: { direct: 1, delegated: 1 },
    });
    const child = timeline.find((entry) => entry.type === "session.summary" && entry.data?.delegated);
    expect(child?.data?.parentSessionId).toBe(parentId);
    const result = timeline.find(
      (entry) => entry.type === "call.result" && entry.sessionId === child?.sessionId,
    );
    expect(result).toMatchObject({
      runId,
      data: {
        tool: "run_command",
        runLink: "record",
        "program.end": "exited",
        "program.exitCode": 3,
        "recorded.status": "ok",
        "model.seen": true,
        "model.exitCode": 3,
      },
    });
    const ended = timeline.find((entry) => entry.type === "run.ended" && entry.runId === runId);
    expect(ended).toMatchObject({ callId: result?.callId, data: { exitCode: 3 } });
    expect(
      timeline.some((entry) => entry.type === "model.request.ended" && entry.sessionId === child?.sessionId),
    ).toBe(true);
    expect(text(`excerpts/${runId}.txt`)).toBe(preview.text);
    const everything = Object.values(files)
      .map((bytes) => strFromU8(bytes))
      .join("\n");
    for (const absent of [
      SECRET,
      idB,
      otherId,
      benchA,
      benchB,
      "other bench",
      "verbose",
      "Run the failing check",
    ])
      expect(everything).not.toContain(absent);

    // 6. The run record names its call, and the daily log has the lifecycle lines without command text.
    const record = JSON.parse(
      await readFile(join(benchA, ".vera", "runs", `${runId}.json`), "utf8"),
    ) as ProgramRunRecord;
    expect(record).toMatchObject({ toolCallId: result?.callId, exitCode: 3 });
    const logs = join(profile, "logs");
    const lines = (await Promise.all((await readdir(logs)).map((name) => readFile(join(logs, name), "utf8"))))
      .join("")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(
      lines.find((line) => line.message === "run.ended" && line.data?.runId === runId)?.data,
    ).toMatchObject({
      workbenchId: idA,
      exitCode: 3,
    });
    expect(lines.some((line) => line.message === "turn.ended" && line.data?.sessionId === parentId)).toBe(
      true,
    );
    expect(JSON.stringify(lines)).not.toContain("checking");
    expect(lines.some((line) => String(line.message).startsWith("diag."))).toBe(false);

    // 7. The same scenario under Minimal records the same kinds of entries with the same fields.
    const shape = (entries: DiagnosticEntry[]) =>
      entries
        .filter((entry) => !["session.summary", "call.result"].includes(entry.type) || entry.sessionId)
        .map(
          (entry) =>
            `${entry.type}|${entry.scope}|${Object.keys(entry.data ?? {})
              .sort()
              .join(",")}`,
        )
        .sort();
    await invoke(page, "workbench.config.update", { patch: { chat: { detail: "minimal" } } });
    await invoke(page, "diagnostics.capture.start", { workbenchId: idA, minutes: 15 });
    await send("coordinate-again", "Coordinator saw the child");
    const second = (await invoke(page, "diagnostics.capture.stop", { workbenchId: idA })).capture?.id ?? "";
    const zip2 = join(scratch, "bundle-minimal.zip");
    await dialogPath(zip2);
    await invoke(page, "diagnostics.capture.export", { workbenchId: idA, captureId: second, excerpts: [] });
    const files2 = unzipSync(new Uint8Array(await readFile(zip2)));
    const timeline2 = strFromU8(files2[`vera-diagnostics-${second}/timeline.jsonl`] as Uint8Array)
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as DiagnosticEntry);
    expect(shape(timeline2)).toEqual(shape(timeline));

    await app.close();
    app = undefined;
  } finally {
    await app?.close();
    if (!process.env.VERA_DIAGNOSTIC_EVIDENCE_DIR)
      await rm(scratch, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
  }
});
