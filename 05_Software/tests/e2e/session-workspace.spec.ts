import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron, expect } from "@playwright/test";
import type { VeraBridge } from "@vera/shared";
import { test } from "./fixtures.js";
import { installNetworkGuard, outboundAttempts } from "./network-guard.js";

test("compact composer grows, caps, shrinks and keeps context on demand at desktop widths", {
  tag: "@parallel-browser",
}, async ({ page, rendererUrl }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${rendererUrl}/?mock=chat`);
  await page.locator('[data-i18n="nav.welcome"]').click();
  await page.locator("#workbench-name").fill("Layout bench");
  await page.locator('[data-action="choose-create"]').click();
  await page.locator('[data-action="create-workbench"]').click();
  await page.locator('[data-action="new-session"]').click();
  const input = page.getByRole("textbox", { name: "Message", exact: true });
  await expect(input).toBeEnabled();
  const current = page.locator('[data-session][aria-current="page"]');
  await expect(current.locator("strong")).toBeVisible();
  await expect(current.locator("[data-session-status]")).toHaveClass("sr-only");
  await expect(page.locator(".session-workspace").getByRole("button", { name: /Export/ })).toHaveCount(0);
  await expect(page.locator("[data-usage]")).toHaveCount(0);
  const height = () => input.evaluate((node) => node.getBoundingClientRect().height);
  const initial = await height();
  await input.fill("Detailed request\n".repeat(8));
  await expect.poll(height).toBeGreaterThan(initial);
  await input.fill("Detailed request\n".repeat(80));
  expect(await height()).toBeLessThanOrEqual(316);
  expect(await input.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
  await input.fill("Short");
  await expect.poll(height).toBeLessThan(initial + 5);
  const context = page.locator('[data-action="show-context"]');
  await context.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("dialog").locator("[data-usage]")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(context).toBeFocused();
  await expect(page.locator("[data-usage]")).toHaveCount(0);
  for (const width of [1280, 760]) {
    await page.setViewportSize({ width, height: 720 });
    await expect(input).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const bounds = await page.locator(".composer").boundingBox();
    expect(bounds && bounds.x + bounds.width).toBeLessThanOrEqual(width);
  }
  await input.fill("");
  const row = current.locator("..");
  await row.locator("summary").click();
  await expect(row.getByRole("button", { name: "Export Markdown", exact: true })).toBeVisible();
  await row.locator('[data-action="archive-session"]').click();
  const archived = page.locator(".archived-sessions");
  await expect(archived.locator("[data-session]")).toHaveCount(1);
  await archived.locator(".session-options summary").click();
  await archived.locator('[data-action="restore-session"]').click();
  await expect(archived).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("keeps the composer controls on one row at every width", { tag: "@parallel-browser" }, async ({
  page,
  rendererUrl,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(`${rendererUrl}/?mock=chat`);
  await page.locator('[data-i18n="nav.welcome"]').click();
  await page.locator("#workbench-name").fill("One row");
  await page.locator('[data-action="choose-create"]').click();
  await page.locator('[data-action="create-workbench"]').click();
  const sessionId = await page.locator('[data-session][aria-current="page"]').getAttribute("data-session");
  await page.evaluate(async (sessionId) => {
    const modulePath = "/api/index.ts";
    const { api } = await import(modulePath);
    const invoke = api.invoke.bind(api);
    const modelRef = "openai/a-model-with-a-rather-long-name";
    api.invoke = async (channel: string, request: unknown) =>
      channel === "session.reasoning.get"
        ? { modelRef, options: ["low", "medium", "high"], selected: "medium" }
        : invoke(channel, request);
    await api.invoke("session.model.set", { sessionId, modelRef });
    await api.invoke("session.mode.set", { sessionId, mode: "bypass", acknowledged: true });
  }, sessionId);
  await expect(page.locator("[data-reasoning-picker]")).toBeEnabled();
  await expect(page.locator("[data-permission-picker]")).toHaveValue("bypass");
  const bar = page.locator(".composer-controls");
  for (const width of [1600, 1280, 1160, 1024, 900, 760]) {
    await page.setViewportSize({ width, height: 720 });
    const { rows, overflow, mode } = await bar.evaluate((node) => ({
      rows: new Set(
        [...node.querySelectorAll("select, button")].map((control) => {
          const { top, height } = control.getBoundingClientRect();
          return Math.round((top + height / 2) / 4);
        }),
      ).size,
      overflow: node.scrollWidth - node.clientWidth,
      mode: node.querySelector("[data-permission-picker]")?.getBoundingClientRect().width ?? 0,
    }));
    expect({ width, rows, overflow }).toEqual({ width, rows: 1, overflow: 0 });
    expect(mode).toBeGreaterThan(60);
  }
});

test("keeps composer controls in place when the provider rejects a reasoning change", {
  tag: "@parallel-browser",
}, async ({ page, rendererUrl }) => {
  await page.setViewportSize({ width: 1024, height: 720 });
  await page.goto(`${rendererUrl}/?mock=chat`);
  await page.locator('[data-i18n="nav.welcome"]').click();
  await page.locator("#workbench-name").fill("Reasoning layout");
  await page.locator('[data-action="choose-create"]').click();
  await page.locator('[data-action="create-workbench"]').click();
  const current = page.locator('[data-session][aria-current="page"]');
  await expect(current).toBeVisible();
  const sessionId = await current.getAttribute("data-session");
  await page.evaluate(async (id) => {
    const modulePath = "/api/index.ts";
    const { api } = await import(modulePath);
    const invoke = api.invoke.bind(api);
    const details = { modelRef: "openai/layout-test", options: ["low", "high"], selected: null };
    let failed = false;
    api.invoke = async (channel: string, request: unknown) => {
      if (channel === "session.reasoning.get") return details;
      if (channel === "session.reasoning.set") {
        if (!failed) {
          failed = true;
          throw { code: "PROVIDER", messageKey: "errors.PROVIDER" };
        }
        return { ...details, selected: (request as { reasoning: string }).reasoning };
      }
      return invoke(channel, request);
    };
    await api.invoke("session.model.set", { sessionId: id, modelRef: details.modelRef });
  }, sessionId);

  const model = page.locator("[data-model-picker]");
  const reasoning = page.locator("[data-reasoning-picker]");
  const send = page.getByRole("button", { name: "Send", exact: true });
  const message = page.getByRole("textbox", { name: "Message", exact: true });
  const notice = page.getByRole("alert").filter({ hasText: "The provider could not complete the request." });
  await expect(reasoning).toBeEnabled();
  await message.fill("Keep this draft");
  const controls = [model, reasoning, send];
  const positions = () => Promise.all(controls.map((control) => control.boundingBox()));
  const before = await positions();
  await reasoning.selectOption("high");
  await expect(notice).toBeVisible();
  await expect(model).toBeEnabled();
  await expect(reasoning).toBeEnabled();
  expect(await positions()).toEqual(before);
  const noticeBounds = await notice.boundingBox();
  const messageBounds = await message.boundingBox();
  expect(noticeBounds && messageBounds && noticeBounds.y + noticeBounds.height <= messageBounds.y).toBe(true);
  await expect(message).toHaveValue("Keep this draft");
  await reasoning.selectOption("high");
  await expect(reasoning).toHaveValue("high");
  await expect(notice).toBeHidden();
});

test("native session exposes live tools/context and durable sidebar archive without replacing history", async () => {
  test.setTimeout(60000);
  const root = await mkdtemp(join(tmpdir(), "vera-session-workspace-"));
  const folder = join(root, "board");
  await mkdir(folder);
  await writeFile(join(folder, "board.txt"), "Board uses 3.3 V.\nSecond source line.\n");
  const env = Object.fromEntries(
    Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
  delete env.ELECTRON_RUN_AS_NODE;
  env.VERA_REPLAY_DIR = resolve("tests/fixtures/llm-scripts");
  env.VERA_REPLAY_DELAY_MS = "50";
  const app = await _electron.launch({
    executablePath: resolve(
      "node_modules/electron/dist",
      process.platform === "win32" ? "electron.exe" : "electron",
    ),
    args: [resolve("src/apps/desktop"), `--user-data-dir=${join(root, "profile")}`],
    env,
  });
  try {
    await installNetworkGuard(app);
    const page = await app.firstWindow();
    await page.waitForFunction(() => !!(window as unknown as { vera?: VeraBridge }).vera);
    await expect(page.locator('[data-i18n="nav.welcome"]')).toBeVisible();
    await page.evaluate(async (folder) => {
      await (window as unknown as { vera: VeraBridge }).vera.invoke("workbench.create", {
        folder,
        name: "Native layout",
        config: { chat: { detail: "verbose" } },
      });
    }, folder);
    await page.reload();
    await page.locator('[data-action="new-session"]').click();
    const id = await page.locator('[data-session][aria-current="page"]').getAttribute("data-session");
    if (!id) throw Error("Missing session identity");
    await page.evaluate(
      async (id) =>
        (window as unknown as { vera: VeraBridge }).vera.invoke("session.model.set", {
          sessionId: id,
          modelRef: "replay/read-then-answer",
        }),
      id,
    );
    await page.getByRole("textbox", { name: "Message", exact: true }).fill("Read the board");
    await page.getByRole("textbox", { name: "Message", exact: true }).press("Enter");
    const transcript = page.locator("[data-transcript]");
    await expect(page.locator(".transcript-frame")).toHaveAttribute("data-chat-detail", "verbose");
    await expect(transcript.locator("[data-tool-row]")).toHaveCount(2);
    await expect
      .poll(async () =>
        page.evaluate(
          async (id) =>
            (await (window as unknown as { vera: VeraBridge }).vera.invoke("session.get", { sessionId: id }))
              .snapshot.activeTurnId,
          id,
        ),
      )
      .toBeNull();
    const history = await transcript.textContent();
    const read = transcript.locator('[data-tool-row="read"]');
    await read.locator("button.disclosure-toggle").click();
    await expect(read).toContainText("board.txt");
    await expect(read).toContainText("3.3 V");
    await expect(transcript.locator('[data-message-kind="assistant"]').last()).toContainText("3.3 V");
    await page.locator('[data-action="show-context"]').click();
    await expect(page.getByRole("dialog").locator("[data-usage]")).toBeVisible();
    await page.locator('[data-action="close-inspector"]').click();
    await page.locator(`[data-session="${id}"]`).locator("..").locator("summary").click();
    await page.locator('[data-action="archive-session"]').click();
    await expect(page.locator(`.archived-sessions [data-session="${id}"]`)).toBeVisible();
    await page.reload();
    const archivedRow = page.locator(`.archived-sessions [data-session="${id}"]`).locator("..");
    await expect(archivedRow).toBeVisible();
    await archivedRow.locator("summary").click();
    await archivedRow.locator('[data-action="restore-session"]').click();
    await expect(page.locator(`.archived-sessions [data-session="${id}"]`)).toHaveCount(0);
    await page.locator(`[data-session="${id}"]`).click();
    await expect(page.locator("[data-transcript]")).toHaveText(history ?? "");
    expect(await outboundAttempts(app)).toEqual([]);
  } finally {
    await app.close();
    await rm(root, { recursive: true, force: true });
  }
});
