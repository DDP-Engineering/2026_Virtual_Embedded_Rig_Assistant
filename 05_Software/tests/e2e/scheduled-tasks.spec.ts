import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron, expect } from "@playwright/test";
import type { ListedTask, VeraBridge, WorkbenchSnapshot } from "@vera/shared";
import { test } from "./fixtures.js";
import { installNetworkGuard } from "./network-guard.js";

test("a task made on the page is stored, runs beside the window and reports its result and its failure", async () => {
  test.setTimeout(90000);
  const root = await mkdtemp(join(tmpdir(), "vera-schedule-"));
  for (const folder of ["rig", "scripts"]) await mkdir(join(root, folder));
  await writeFile(join(root, "scripts", "report.jsonl"), JSON.stringify({ text: "The nightly report." }));
  const env = Object.fromEntries(
    Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.ELECTRON_RENDERER_URL;
  env.VERA_REPLAY_DIR = join(root, "scripts");
  const app = await _electron.launch({
    executablePath: resolve(
      "node_modules/electron/dist",
      process.platform === "win32" ? "electron.exe" : "electron",
    ),
    args: [
      env.VERA_BUILD_ROOT ? resolve(env.VERA_BUILD_ROOT, "main/index.js") : resolve("src/apps/desktop"),
      `--user-data-dir=${join(root, "profile")}`,
    ],
    env,
  });
  try {
    await installNetworkGuard(app);
    await app.evaluate(({ Notification }) => {
      const notices: Electron.Notification[] = [];
      Object.assign(globalThis, { veraTestNotices: notices });
      Notification.isSupported = () => true;
      Notification.prototype.show = function () {
        notices.push(this);
        this.emit("show");
      };
    });
    const page = await app.firstWindow();
    await page.waitForFunction(() => !!(window as unknown as { vera?: unknown }).vera);
    const call = <T>(channel: string, payload: unknown) =>
      page.evaluate(
        ([channel, payload]) =>
          (window as unknown as { vera: VeraBridge }).vera.invoke(channel as never, payload as never),
        [channel, payload] as const,
      ) as Promise<T>;
    await call("app.settings.update", { language: "en" });
    await call<WorkbenchSnapshot>("workbench.create", { folder: join(root, "rig"), name: "Rig" });
    await page.reload();

    await page.locator('[data-action="schedule-nav"]').click();
    await page.locator('[data-action="new-task"]').click();
    await page.locator('[data-task-field="name"]').fill("Nightly report");
    await page.locator('[data-task-field="prompt"]').fill("Write the report.");
    await page.locator('[data-task-kind="interval"]').check();
    await page.locator('[data-task-field="every"]').fill("2");
    await page.locator("[data-settings-save]").click();
    const row = page.locator("[data-task]");
    await expect(row.locator("[data-task-when]")).toHaveText("Every 2 hours");
    await expect(row.locator("[data-task-next]")).toBeVisible();
    await expect(page.locator("[data-schedule-notice]")).toBeVisible();
    const stored = JSON.parse(await readFile(join(root, "profile", "scheduled-tasks.json"), "utf8"));
    expect(stored.tasks).toMatchObject([
      { name: "Nightly report", mode: "ask", when: { kind: "interval", minutes: 120 } },
    ]);

    const [listed] = await call<ListedTask[]>("schedule.list", {});
    if (!listed) throw Error("The task is not listed");
    const { handledUntil: _, runs: __, next: ___, ...task } = listed;
    const refused = await page.evaluate(
      (request) =>
        (window as unknown as { vera: VeraBridge }).vera.invoke("schedule.save", request).then(
          () => "stored",
          (error: { code?: string }) => error.code,
        ),
      { ...task, mode: "bypass" as const },
    );
    expect(refused).toBe("DENIED");
    expect((await call<ListedTask[]>("schedule.list", {}))[0]?.mode).toBe("ask");

    await call("schedule.save", { ...task, modelRef: "replay/report" });
    await row.locator('[data-action="run-task"]').click();
    const result = row.locator("button[data-run-result]");
    await expect(result).toHaveText("Completed", { timeout: 20000 });
    await result.click();
    await expect(page.locator(".schedule-page")).toHaveCount(0);
    await expect(page.locator(".chat-panel, main").first()).toContainText("The nightly report.");

    await call("schedule.save", {
      ...task,
      workbench: { ...task.workbench, folder: join(root, "moved") },
    });
    await page.locator('[data-action="plugins-nav"]').click();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.minimize());
    await call("schedule.run", { id: task.id });
    const notices = () =>
      app.evaluate(() =>
        (globalThis as unknown as { veraTestNotices: Electron.Notification[] }).veraTestNotices.map(
          ({ body }) => body,
        ),
      );
    await expect.poll(notices, { timeout: 20000 }).toContain("A scheduled task failed.");
    await app.evaluate(() =>
      (globalThis as unknown as { veraTestNotices: Electron.Notification[] }).veraTestNotices
        .at(-1)
        ?.emit("click"),
    );
    await expect(row.getByRole("alert")).toContainText("Folder missing");
    await expect(row.locator("[data-run-result]")).toHaveText("Failed");
  } finally {
    await app.close();
    await rm(root, { recursive: true, force: true, maxRetries: 5 });
  }
});
