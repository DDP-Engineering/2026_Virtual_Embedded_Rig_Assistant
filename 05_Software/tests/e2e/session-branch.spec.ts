import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron, type ElectronApplication, type Page } from "@playwright/test";
import type { SessionState, VeraBridge } from "@vera/shared";
import { expect, test } from "./fixtures.js";
import { installNetworkGuard, outboundAttempts } from "./network-guard.js";

type Api = { vera: VeraBridge };
const report = "# Board report\n\nSupply 12 V.\n";
const slowAnswer = `${"Measuring the board, please wait a moment. ".repeat(60)}MEASURED`;
const scripts = {
  board: [
    { match: "Read the board", toolCalls: [{ name: "read", args: { path: "board.txt" } }] },
    { text: "The board runs at 12 V." },
  ],
  photo: [{ match: "Check the photo", text: "The photo shows the board." }],
  report: [
    {
      match: "Save the report",
      toolCalls: [
        { name: "artifact_save", args: { name: "report.md", content: report, description: "Board report" } },
      ],
    },
    { text: "The report is saved." },
  ],
  slow: [{ match: "Measure slowly", text: slowAnswer }],
};

const box = (page: Page) => page.locator("#chat-message");
const chips = (page: Page) => page.locator("[data-image-attachment]");
const heading = (page: Page) => page.locator(".session-heading h2");
const line = (page: Page) => page.locator("[data-branch-origin]");
const openSession = (page: Page) =>
  page.locator('[data-session][aria-current="page"]').getAttribute("data-session");
const snapshot = (page: Page, sessionId: string): Promise<SessionState> =>
  page.evaluate(
    async (sessionId) =>
      (await (window as unknown as Api).vera.invoke("session.get", { sessionId })).snapshot,
    sessionId,
  );
const summary = (page: Page, sessionId: string) =>
  page.evaluate(
    async (sessionId) =>
      (await (window as unknown as Api).vera.invoke("session.list", {})).find(({ id }) => id === sessionId),
    sessionId,
  );

async function setup() {
  const root = await mkdtemp(join(tmpdir(), "vera-branch-"));
  const folder = join(root, "bench");
  const replay = join(root, "scripts");
  await mkdir(folder);
  await mkdir(replay);
  await writeFile(join(folder, "board.txt"), "Supply: 12 V\n");
  for (const [name, steps] of Object.entries(scripts))
    await writeFile(join(replay, `${name}.jsonl`), steps.map((step) => JSON.stringify(step)).join("\n"));
  const env = Object.fromEntries(
    Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
  delete env.ELECTRON_RUN_AS_NODE;
  env.VERA_REPLAY_DIR = replay;
  env.VERA_REPLAY_DELAY_MS = "100";
  const launch = async () => {
    const app = await _electron.launch({
      executablePath: resolve(
        "node_modules/electron/dist",
        process.platform === "win32" ? "electron.exe" : "electron",
      ),
      chromiumSandbox: true,
      args: [resolve("src/apps/desktop"), `--user-data-dir=${join(root, "data")}`],
      env,
    });
    await installNetworkGuard(app);
    const page = await app.firstWindow();
    await page.waitForFunction(() => !!(window as unknown as { vera?: VeraBridge }).vera);
    return { app, page };
  };
  return { root, folder, launch };
}

async function newSession(page: Page, folder: string) {
  await page.evaluate(
    (folder) =>
      (window as unknown as Api).vera.invoke("workbench.create", {
        folder,
        name: "Bench",
        config: { agent: { model: "replay/auto" } },
      }),
    folder,
  );
  await page.reload();
  await page.locator('[data-action="new-session"]').click();
  await expect(box(page)).toBeEnabled();
  const id = await openSession(page);
  if (!id) throw Error("Missing session");
  return id;
}

async function paste(page: Page, name: string, bytes: Buffer) {
  await box(page).evaluate(
    (target, { name, data }) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([Uint8Array.from(atob(data), (value) => value.charCodeAt(0))], name));
      target.dispatchEvent(
        new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }),
      );
    },
    { name, data: bytes.toString("base64") },
  );
  await expect(chips(page)).toHaveCount(1);
}

async function send(page: Page, sessionId: string, text: string, reply: string) {
  const turns = (await snapshot(page, sessionId)).turns.length;
  await box(page).fill(text);
  await box(page).press("Enter");
  await expect
    .poll(async () => {
      const state = await snapshot(page, sessionId);
      return [state.turns.length, state.activeTurnId ?? null, state.turns.at(-1)?.stopReason];
    })
    .toEqual([turns + 1, null, "end"]);
  await expect(page.locator('[data-message-kind="assistant"]').last()).toContainText(reply);
}

/** Uses the nth branch button of its kind and returns the ID of the branch that it opened. */
async function branch(page: Page, kind: "message" | "reply", nth: number, title: string) {
  const button = page.locator(`[data-branch="${kind}"]`).nth(nth);
  await button.focus();
  await button.press("Enter");
  await expect(heading(page)).toHaveText(title);
  await expect(box(page)).toBeFocused();
  const id = await openSession(page);
  if (!id) throw Error("Missing branch");
  return id;
}

async function expectSentImage(page: Page) {
  const image = page.locator('[data-message-kind="user"] .transcript-image-preview img').first();
  await expect
    .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
    .toBeGreaterThan(0);
}

test("native branches keep working after the original is deleted and VERA restarts", async () => {
  test.setTimeout(120_000);
  const { root, folder, launch } = await setup();
  let running: ElectronApplication | undefined;
  try {
    let { app, page } = await launch();
    running = app;
    const original = await newSession(page, folder);
    const { default: sharp } = await import("sharp");
    const photo = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#298042" } })
      .png()
      .toBuffer();
    await paste(page, "bench.png", photo);
    await send(page, original, "Save the report", "The report is saved.");
    await paste(page, "board.png", photo);
    await send(page, original, "Check the photo", "The photo shows the board.");
    await send(page, original, "Read the board", "The board runs at 12 V.");
    const before = [await snapshot(page, original), await summary(page, original)];

    const edited = await branch(page, "message", 1, "Save the report (2)");
    await expect(box(page)).toHaveValue("Check the photo");
    await expect(chips(page)).toHaveCount(1);
    expect(await chips(page).getAttribute("data-image-attachment")).toContain(`.vera/attachments/${edited}/`);
    await expect(line(page)).toHaveText("Branched from Save the report. Files keep their current content.");
    await expect(page.locator('[data-message-kind="user"]')).toHaveCount(1);
    await send(page, edited, "Check the photo of the new board", "The photo shows the board.");

    await line(page).getByRole("button").click();
    await expect(heading(page)).toHaveText("Save the report");
    const continued = await branch(page, "reply", 0, "Save the report (3)");
    await expect(box(page)).toHaveValue("");
    await expect(chips(page)).toHaveCount(0);
    await send(page, continued, "Read the board", "The board runs at 12 V.");
    expect([await snapshot(page, original), await summary(page, original)]).toEqual(before);

    const row = page.locator(".session-entry", { has: page.locator(`[data-session="${original}"]`) });
    await row.locator(".session-options summary").click();
    await row.getByRole("button", { name: "Delete Save the report", exact: true }).click();
    await page.locator('[data-action="confirm-delete"]').click();
    await expect(page.locator(`[data-session="${original}"]`)).toHaveCount(0);
    await expect(line(page)).toContainText("Branched from Save the report.");
    await expect(line(page).getByRole("button")).toHaveCount(0);
    for (const kind of ["attachments", "artifacts"])
      await expect(access(join(folder, ".vera", kind, original))).rejects.toMatchObject({ code: "ENOENT" });
    expect(await outboundAttempts(app)).toEqual([]);
    await app.close();

    ({ app, page } = await launch());
    running = app;
    await page.locator("[data-workbench-entry] .workbench-group-name").click();
    for (const [id, title, texts] of [
      [edited, "Save the report (2)", ["Save the report", "Check the photo of the new board"]],
      [continued, "Save the report (3)", ["Save the report", "Read the board"]],
    ] as const) {
      await page.locator(`[data-session="${id}"]`).click();
      await expect(heading(page)).toHaveText(title);
      const { items } = await snapshot(page, id);
      const sent = items.filter((item) => item.kind === "user");
      expect(sent.map(({ text }) => text)).toEqual(texts);
      const images = sent.flatMap((item) => item.images ?? []);
      expect(images).toHaveLength(id === edited ? 2 : 1);
      for (const image of images) {
        expect(image).toContain(`.vera/attachments/${id}/`);
        expect(await readFile(join(folder, image))).toEqual(photo);
      }
      await expectSentImage(page);
      await expect(line(page).getByRole("button")).toHaveCount(0);

      const files = page.getByRole("tab", { name: "Changes and artifacts", exact: true });
      if (!(await files.isVisible())) await page.locator('[data-toggle="right"]').click();
      await files.click();
      await page.locator("#panel-changes [data-artifact]").click();
      await expect(page.locator(".artifact-viewer h1")).toHaveText("Board report");
      expect(await readFile(join(folder, ".vera/artifacts", id, "report.md"), "utf8")).toBe(report);
      await send(page, id, "Read the board", "The board runs at 12 V.");
    }
    expect(await outboundAttempts(app)).toEqual([]);
  } finally {
    await running?.close();
    await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
  }
});

test("native branch of a running Bypass session starts in Ask and lets the original finish", async () => {
  test.setTimeout(90_000);
  const { root, folder, launch } = await setup();
  const { app, page } = await launch();
  try {
    const original = await newSession(page, folder);
    await send(page, original, "Check the photo", "The photo shows the board.");
    await send(page, original, "Read the board", "The board runs at 12 V.");
    const { items } = await snapshot(page, original);
    const picker = page.locator(".composer [data-permission-picker]");
    await picker.selectOption("bypass");
    await page.locator('[data-action="confirm-bypass"]').click();
    await expect(picker).toHaveValue("bypass");
    await box(page).fill("Measure slowly");
    await box(page).press("Enter");
    await expect(page.locator('[data-message-kind="assistant"]').last()).toContainText("Measuring the board");

    const copy = await branch(page, "message", 1, "Check the photo (2)");
    expect((await snapshot(page, original)).activeTurnId).toBeTruthy();
    await expect(picker).toHaveValue("ask");
    expect((await snapshot(page, copy)).mode).toBe("ask");
    await send(page, copy, "Read the board", "The board runs at 12 V.");

    await expect
      .poll(async () => (await snapshot(page, original)).activeTurnId ?? null, { timeout: 30_000 })
      .toBeNull();
    const after = await snapshot(page, original);
    expect(after.mode).toBe("bypass");
    expect(after.turns.at(-1)?.stopReason).toBe("end");
    expect(after.items.at(-1)).toMatchObject({ kind: "assistant", text: slowAnswer });
    expect(after.items.slice(0, items.length)).toEqual(items);
    expect(await outboundAttempts(app)).toEqual([]);
  } finally {
    await app.close();
    await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
  }
});
