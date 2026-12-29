import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron, type ElectronApplication, expect, type Page, test } from "@playwright/test";
import type { VeraBridge } from "@vera/shared";
import { installNetworkGuard } from "./network-guard.js";

const here = dirname(fileURLToPath(import.meta.url));
const desktop = join(here, "../../src/apps/desktop");
const plugin = join(here, "../fixtures/plugins/echo-tools");
type Asked = { message: string; buttons: string[]; defaultId: number; cancelId: number };

async function launch(root: string, folder: string) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.VERA_TEST_ALLOW_WRITES;
  env.VERA_REPLAY_DIR = join(desktop, "../../../tests/fixtures/llm-scripts");
  env.VERA_TEST_DIALOG_PATH = folder;
  env.VERA_TEST_PROGRAMS = JSON.stringify({ "echo-tools/echo": { executable: process.execPath } });
  // Test builds ask only on request: the other suites close VERA with work open.
  env.VERA_TEST_QUIT_QUESTION = "1";
  const app = await _electron.launch({
    args: [desktop, `--user-data-dir=${join(root, "data")}`],
    chromiumSandbox: true,
    env,
  });
  await installNetworkGuard(app);
  // The stub answers Cancel. After `quitOnce` it answers Quit VERA to one question and Cancel again to
  // any further one, so an application that asked twice on its way out would stay open.
  await app.evaluate(({ dialog }) => {
    const question = { asked: [] as unknown[], quit: false };
    Object.assign(globalThis, { quitQuestion: question });
    dialog.showMessageBox = (async (_owner: unknown, options: unknown) => {
      question.asked.push(options);
      const response = question.quit ? 1 : 0;
      question.quit = false;
      return { response, checkboxChecked: false };
    }) as typeof dialog.showMessageBox;
  });
  return app;
}
const quitOnce = (app: ElectronApplication) =>
  app.evaluate(() => {
    (globalThis as unknown as { quitQuestion: { quit: boolean } }).quitQuestion.quit = true;
  });
const invoke = <T>(page: Page, channel: string, payload: unknown) =>
  page.evaluate(
    async ({ channel, payload }) =>
      (window as unknown as { vera: VeraBridge }).vera.invoke(channel as never, payload as never),
    { channel, payload },
  ) as Promise<T>;
async function createWorkbench(page: Page) {
  await page.locator('[data-i18n="nav.welcome"]').click();
  await page.locator("#workbench-name").fill("Board");
  await page.locator('[data-i18n="nav.welcome"]').click();
  await page.locator('[data-action="choose-create"]').click();
  await page.locator('[data-action="create-workbench"]').click();
}
async function newSession(page: Page, modelRef: string) {
  await page.locator('[data-action="new-session"]').click();
  const input = page.getByRole("textbox", { name: "Message", exact: true });
  await expect(input).toBeEnabled();
  const sessionId = (await page
    .locator('[data-session][aria-current="page"]')
    .getAttribute("data-session")) as string;
  await invoke(page, "session.model.set", { sessionId, modelRef });
  return { input, sessionId };
}
const asked = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as unknown as { quitQuestion: { asked: Asked[] } }).quitQuestion.asked);
const closeWindow = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());

test("a close or quit that would stop a waiting approval asks first (REQ-UX-bdac6bee, REQ-REL-a83ec11d, REQ-REL-7d5db8d6)", async () => {
  test.setTimeout(120000);
  const root = await mkdtemp(join(tmpdir(), "vera-quit-"));
  const folder = join(root, "Board");
  await mkdir(folder);
  await writeFile(join(folder, "board.txt"), "Board uses 3.3 V.\nSecond line.\n");
  const app = await launch(root, folder);
  const exited = once(app.process(), "exit");
  try {
    const page = await app.firstWindow();
    await createWorkbench(page);
    const { input, sessionId } = await newSession(page, "replay/edit-approve");
    await input.fill("Edit the board");
    await input.press("Enter");
    const card = page.locator("[data-approval-card]");
    await expect(card).toBeVisible();
    const decision = async () =>
      (
        await invoke<{ snapshot: { approvals: { decision: string | null }[] } }>(page, "session.get", {
          sessionId,
        })
      ).snapshot.approvals[0]?.decision ?? null;

    // The window's close button: one question, and Cancel changes nothing.
    await closeWindow(app);
    await expect.poll(async () => (await asked(app)).length).toBe(1);
    expect((await asked(app))[0]).toMatchObject({
      message: "Quit VERA and stop the work in progress?",
      buttons: ["Cancel", "Quit VERA"],
      defaultId: 0,
      cancelId: 0,
    });
    await expect(card).toBeVisible();
    expect(await decision()).toBeNull();
    await closeWindow(app);
    await expect.poll(async () => (await asked(app)).length).toBe(2);

    // Quit from the tray while the window is hidden: the window comes back with the question.
    await app.evaluate(({ app: electron, BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.hide();
      electron.quit();
    });
    await expect.poll(async () => (await asked(app)).length).toBe(3);
    await expect
      .poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isVisible()))
      .toBe(true);
    expect(await decision()).toBeNull();

    // Quit VERA: the application ends, without a second question on the way out.
    await quitOnce(app);
    await closeWindow(app).catch(() => {});
    const [code] = await exited;
    expect(code).toBe(0);
  } finally {
    await quitOnce(app).catch(() => {});
    await app.close().catch(() => {});
    await rm(root, { recursive: true, force: true });
  }
});

test("a quit that would stop a background program alone asks first, and Quit VERA ends the application (REQ-UX-bdac6bee, REQ-REL-7d5db8d6)", async () => {
  test.setTimeout(120000);
  const root = await mkdtemp(join(tmpdir(), "vera-quit-program-"));
  const folder = join(root, "Board");
  await mkdir(folder);
  const app = await launch(root, folder);
  const exited = once(app.process(), "exit");
  try {
    const page = await app.firstWindow();
    await createWorkbench(page);
    const { config } = await invoke<{ config: { id: string } }>(page, "workbench.config.get", {});
    const { sha256 } = await invoke<{ sha256: string }>(page, "plugins.review", { path: plugin });
    await invoke(page, "plugins.install", { path: plugin, sha256 });
    await invoke(page, "plugins.toggle", { workbenchId: config.id, id: "echo-tools", enabled: true });
    const { input, sessionId } = await newSession(page, "replay/program-serve");
    await input.fill("Start the echo serve program");
    await input.press("Enter");
    const runs = async () =>
      (await invoke<{ runs: { state: string }[] }>(page, "runs.list", { workbenchId: config.id })).runs;
    await expect.poll(runs).toMatchObject([{ state: "running" }]);
    // The turn has ended and no approval waits: the program is the only work left.
    await expect
      .poll(
        async () =>
          (await invoke<{ snapshot: { status: string } }>(page, "session.get", { sessionId })).snapshot
            .status,
      )
      .toBe("idle");

    await app.evaluate(({ app: electron }) => electron.quit());
    await expect.poll(async () => (await asked(app)).length).toBe(1);
    expect(await runs()).toMatchObject([{ state: "running" }]);

    // Quit VERA through the quit itself, not through the window's close.
    await quitOnce(app);
    await app.evaluate(({ app: electron }) => electron.quit()).catch(() => {});
    const [code] = await exited;
    expect(code).toBe(0);
  } finally {
    await quitOnce(app).catch(() => {});
    await app.close().catch(() => {});
    await rm(root, { recursive: true, force: true });
  }
});

test("an idle application closes without a question (REQ-UX-a555897f)", async () => {
  test.setTimeout(60000);
  const root = await mkdtemp(join(tmpdir(), "vera-quit-idle-"));
  const app = await launch(root, root);
  const exited = once(app.process(), "exit");
  try {
    const page = await app.firstWindow();
    // A close during the start is a failed start; this test is about a running application.
    await expect(page.locator('[data-i18n="nav.welcome"]')).toBeVisible();
    // The stub would answer Cancel and keep the application open.
    await closeWindow(app).catch(() => {});
    const [code] = await exited;
    expect(code).toBe(0);
  } finally {
    await quitOnce(app).catch(() => {});
    await app.close().catch(() => {});
    await rm(root, { recursive: true, force: true });
  }
});
