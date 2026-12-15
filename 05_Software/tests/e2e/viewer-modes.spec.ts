import { copyFile, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron, expect, type Page } from "@playwright/test";
import type { Channel, Request, Response, VeraBridge } from "@vera/shared";
import { test } from "./fixtures.js";
import { installNetworkGuard, outboundAttempts } from "./network-guard.js";
import { saveSettings } from "./settings-navigation.js";

const evidence = resolve("test-outputs/viewer-modes");
const invoke = <C extends Channel>(page: Page, channel: C, request: Request<C>): Promise<Response<C>> =>
  page.evaluate(
    async ({ channel, request }) =>
      (window as unknown as { vera: VeraBridge }).vera.invoke(channel as never, request as never),
    { channel, request },
  ) as Promise<Response<C>>;
const panel = (page: Page) => page.locator("[data-source-current]");
const choose = async (page: Page, mode: string) => {
  await panel(page).locator(`[data-viewer-mode="${mode}"]`).click();
  await expect(panel(page).locator(`[data-viewer-mode="${mode}"]`)).toHaveAttribute("aria-pressed", "true");
};
async function markdownModes(page: Page) {
  await expect(panel(page).locator("[data-heading]").first()).toBeVisible();
  await choose(page, "text");
  await expect(panel(page).locator("[data-text-encoding]")).toBeVisible();
  await choose(page, "rendered");
  await expect(panel(page).locator("[data-heading]").first()).toBeVisible();
  await choose(page, "hex");
  await expect(panel(page).locator('[data-hex-byte="0"]')).toBeVisible();
}

test("Files previews reuse one tab and respect the workbench preference", {
  tag: "@parallel-browser",
}, async ({ page, rendererUrl }) => {
  test.setTimeout(75_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${rendererUrl}/?mock=chat`);
  await page.locator('[data-i18n="nav.settings"]').click();
  await page.locator('[data-section="appearance"]').click();
  const global = page.getByRole("combobox", { name: "Tab opening mode", exact: true });
  await expect(global).toHaveValue("separate");
  const themeBounds = await page.locator("#appearance-theme").boundingBox();
  const modeBounds = await global.boundingBox();
  if (!themeBounds || !modeBounds) throw Error("Missing appearance control bounds");
  expect(modeBounds.x).toBeGreaterThan(themeBounds.x + themeBounds.width);
  expect(modeBounds.y + modeBounds.height / 2).toBeCloseTo(themeBounds.y + themeBounds.height / 2, 0);
  await global.selectOption("preview");
  await saveSettings(page);
  await page.locator('[data-action="leave-settings"]').click();

  const overview = page.locator("[data-workbench-entry] .workbench-group-name");
  await overview.click();
  const session = page.locator("[data-session]").first();
  await session.click();
  const toggle = page.locator('[data-toggle="right"]');
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  await page.locator("#tab-docs").click();
  const files = page.locator("#panel-docs");
  const docs = files.locator('[data-tree-path="docs"]');
  if ((await docs.getAttribute("aria-expanded")) === "false") await docs.click();
  const board = files.locator('[data-tree-path="board.txt"]');
  const markdown = files.locator('[data-tree-path="docs/a.md"]');
  const html = files.locator('[data-tree-path="docs/a.html"]');
  const strip = page.locator("[data-document-tabs]");
  const tabs = strip.getByRole("tab");
  const preview = strip.locator("[data-preview]").getByRole("tab");
  const menu = files.locator("[data-tree-menu]");
  const openingActions = menu.locator(
    '[data-menu-action="open"], [data-menu-action="open-preview"], [data-menu-action="open-separate"]',
  );

  await markdown.click();
  await expect(preview).toHaveText("a.md");
  await board.focus();
  await board.press("Enter");
  await expect(preview).toHaveText("board.txt");
  await expect(tabs).toHaveText(["Chat", "board.txt"]);
  await expect(panel(page)).toContainText("Board uses 3.3 V.");

  await board.click({ button: "right" });
  await expect(openingActions).toHaveText(["Open", "Open in separate tab"]);
  await menu.getByRole("menuitem", { name: "Open in separate tab", exact: true }).click();
  await expect(tabs).toHaveText(["Chat", "board.txt"]);
  await expect(preview).toHaveCount(0);
  await markdown.click();
  await preview.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Pin tab", exact: true }).click();
  await html.click();
  await expect(preview).toHaveText("a.html");
  await expect(strip.locator("[data-pinned]").getByRole("tab")).toHaveText("a.md");

  const chooseWorkbenchMode = async (before: string, after: string) => {
    await overview.click();
    await page.locator('[data-action="edit-workbench-overview"]').click();
    await page.locator('[data-project-section="interface"]').click();
    const option = page.getByRole("combobox", { name: "Tab opening mode", exact: true });
    await expect(option).toHaveValue(before);
    const restoreBounds = await page.locator("[data-restore-panel-tabs]").boundingBox();
    const optionBounds = await option.boundingBox();
    if (!restoreBounds || !optionBounds) throw Error("Missing workbench control bounds");
    expect(restoreBounds.x).toBeGreaterThan(optionBounds.x + optionBounds.width);
    expect(restoreBounds.y + restoreBounds.height / 2).toBeCloseTo(
      optionBounds.y + optionBounds.height / 2,
      0,
    );
    await option.selectOption(after);
    await page.locator("[data-project-save]").click();
    await session.click();
  };
  await chooseWorkbenchMode("inherit", "separate");
  const closeBoard = strip.getByRole("button", { name: "Close board.txt", exact: true });
  await closeBoard.click();
  await board.click({ button: "right" });
  await expect(openingActions).toHaveText(["Open", "Open as preview"]);
  await menu.getByRole("menuitem", { name: "Open", exact: true }).click();
  await expect(preview).toHaveText("a.html");
  await expect(tabs).toHaveText(["Chat", "a.md", "a.html", "board.txt"]);

  await closeBoard.click();
  await board.click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Open as preview", exact: true }).click();
  await expect(preview).toHaveText("board.txt");
  await expect(tabs).toHaveText(["Chat", "a.md", "board.txt"]);

  await chooseWorkbenchMode("separate", "inherit");
  await closeBoard.click();
  await board.click({ button: "right" });
  await expect(openingActions).toHaveText(["Open", "Open in separate tab"]);
  await menu.getByRole("menuitem", { name: "Open", exact: true }).click();
  await expect(preview).toHaveText("board.txt");
  await expect(tabs).toHaveText(["Chat", "a.md", "board.txt"]);

  await page.reload();
  await overview.click();
  await session.click();
  await expect(tabs).toHaveText(["Chat", "a.md"]);
  await expect(strip.locator("[data-pinned]").getByRole("tab")).toHaveText("a.md");
});

test("Chat and the chosen tab split, resize and fall back to the same tab strip", {
  tag: "@parallel-browser",
}, async ({ page, rendererUrl }) => {
  await page.setViewportSize({ width: 1440, height: 820 });
  await page.goto(`${rendererUrl}/?mock=chat`);
  await page.locator("[data-workbench-entry] .workbench-group-name").click();
  await page.locator("[data-session]").first().click();
  const chat = page.locator("[data-chat-panel]");
  const composer = chat.getByRole("textbox", { name: "Message", exact: true });
  await composer.fill("Keep this draft while reviewing tabs.");
  await page.locator('[data-toggle="right"]').click();
  await page.locator("#tab-docs").click();
  const docs = page.locator('[data-tree-path="docs"]');
  if ((await docs.getAttribute("aria-expanded")) === "false") await docs.click();
  await page.locator('[data-tree-path="docs/a.md"]').click();
  await page.locator('[data-tree-path="board.txt"]').click();
  await page.locator('[data-toggle="right"]').click();
  const strip = page.locator("[data-document-tabs]");
  const chatTab = page.locator('[role="tab"][data-tab-key="chat"]');
  const markdown = page.locator('[role="tab"][data-tab-key="file:docs/a.md"]');
  const board = page.locator('[role="tab"][data-tab-key="file:board.txt"]');
  await markdown.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Show beside Chat", exact: true }).click();
  const divider = page.getByRole("separator", { name: "Resize Chat and document panes" });
  await expect(divider).toBeVisible();
  await expect(markdown).toHaveAttribute("aria-selected", "true");
  await expect(chatTab).toHaveAttribute("aria-selected", "true");
  await expect(composer).toHaveValue("Keep this draft while reviewing tabs.");
  await expect(composer).toBeEditable();
  await expect(panel(page).locator("[data-heading]").first()).toBeVisible();
  const handle = await divider.boundingBox();
  if (!handle) throw Error("Missing splitter bounds");
  const chatWidth = () => chat.evaluate((node) => node.getBoundingClientRect().width);
  const original = await chatWidth();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + 50);
  await page.mouse.down();
  await page.mouse.move(handle.x + 64, handle.y + 50, { steps: 6 });
  await page.mouse.up();
  await expect.poll(chatWidth).toBeGreaterThan(original + 40);
  const expanded = await chatWidth();
  await divider.press("ArrowLeft");
  await expect.poll(chatWidth).toBeLessThan(expanded);
  await divider.press("Home");
  await expect.poll(chatWidth).toBe(280);
  await board.click();
  await expect(panel(page)).toContainText("Board uses 3.3 V.");
  expect((await panel(page).boundingBox())?.x).toBeGreaterThan((await chat.boundingBox())?.x ?? 0);
  await panel(page).focus();
  await page.keyboard.press("Escape");
  await expect(chatTab).toBeFocused();
  await expect(panel(page)).toBeVisible();
  await composer.press("Control+Shift+PageUp");
  await expect(strip.getByRole("tab")).toHaveText(["Chat", "a.md", "board.txt"]);
  await composer.press("Control+w");
  await expect(board).toBeVisible();
  await board.press("Control+w");
  await expect(board).toHaveCount(0);
  await page.getByRole("button", { name: "Reopen last closed tab" }).click();
  await expect(board).toBeFocused();
  await chatTab.click();
  await expect(panel(page)).toBeVisible();
  await page.setViewportSize({ width: 750, height: 660 });
  await expect(divider).toHaveCount(0);
  await expect(chat).toHaveAttribute("inert", "");
  await chatTab.click();
  await expect(composer).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  await markdown.click();
  await expect(panel(page)).toBeVisible();
  await expect(chat).toHaveAttribute("inert", "");
  await page.setViewportSize({ width: 1440, height: 820 });
  await expect(divider).toBeVisible();
  await page.getByRole("button", { name: "Exit split view", exact: true }).click();
  await expect(divider).toHaveCount(0);
  await expect(markdown).toHaveAttribute("aria-selected", "true");
  await expect(strip.getByRole("tab")).toHaveCount(3);
  await chatTab.click();
  await expect(composer).toHaveValue("Keep this draft while reviewing tabs.");
});

test("tab search opens in the viewport center and keeps its controls visible", {
  tag: "@parallel-browser",
}, async ({ page, rendererUrl }) => {
  await page.goto(`${rendererUrl}/?mock=chat`);
  await page.locator("[data-workbench-entry] .workbench-group-name").click();
  await page.locator('[data-toggle="right"]').click();
  await page.locator("#tab-docs").click();
  const docs = page.locator('[data-tree-path="docs"]');
  if ((await docs.getAttribute("aria-expanded")) === "false") await docs.click();
  await page.locator('[data-tree-path="docs/a.md"]').click();
  const search = page.getByRole("button", { name: "Search open tabs", exact: true });
  await search.click();
  const dialog = page.getByRole("dialog", { name: "Search open tabs" });
  await expect(dialog.getByRole("searchbox")).toBeFocused();
  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 600, height: 360 },
  ]) {
    await page.setViewportSize(viewport);
    const box = await dialog.boundingBox();
    if (!box) throw new Error("Search dialog is not visible");
    expect(Math.abs(box.x + box.width / 2 - viewport.width / 2)).toBeLessThan(2);
    expect(Math.abs(box.y + box.height / 2 - viewport.height / 2)).toBeLessThan(2);
    expect(box.x).toBeGreaterThan(0);
    expect(box.y).toBeGreaterThan(0);
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeInViewport();
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(search).toBeFocused();
});

test("browser unknown defaults Hex, Markdown switches and remembers its extension on reload", {
  tag: "@parallel-browser",
}, async ({ page, rendererUrl }) => {
  test.setTimeout(90000);
  await mkdir(evidence, { recursive: true });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await page.goto(`${rendererUrl}/?mock=chat`);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.locator("[data-workbench-entry] .workbench-group-name").click();
    await page.locator('[data-toggle="right"]').click();
    await page.locator("#tab-docs").click();
    await page.locator('[data-tree-path="manuals"]').click();
    await page.locator('[data-tree-path="manuals/scope-capture.png"]').click();
    await expect(panel(page).locator("[data-image-retry]")).toBeVisible();
    await choose(page, "hex");
    await expect(panel(page).locator('[data-hex-byte="0"]')).toHaveText("00");
    await expect(panel(page).locator('[data-viewer-mode="rendered"]')).toHaveCount(1);
    await choose(page, "text");
    await panel(page).locator("[data-show-as-text]").click();
    await expect(panel(page).locator('[data-line="1"]')).toBeVisible();
    await page.locator('[data-tree-path="docs"]').click();
    await page.locator('[data-tree-path="docs/a.md"]').click();
    await markdownModes(page);
    await page.reload();
    await page.locator("[data-workbench-entry] .workbench-group-name").click();
    if (!(await page.locator("#tab-docs").isVisible())) await page.locator('[data-toggle="right"]').click();
    await page.locator("#tab-docs").click();
    const folder = page.locator('[data-tree-path="docs"]');
    if ((await folder.getAttribute("aria-expanded")) === "false") await folder.click();
    await page.locator('[data-tree-path="docs/a.md"]').click();
    await expect(panel(page).locator('[data-viewer-mode="hex"]')).toHaveAttribute("aria-pressed", "true");
    await page.screenshot({ path: join(evidence, "browser-modes.png") });
    await writeFile(
      join(evidence, "browser-receipt.json"),
      JSON.stringify(
        { unknownHex: true, markdownModes: ["rendered", "text", "hex"], reloadRemembered: true, errors },
        null,
        2,
      ),
    );
    expect(errors).toEqual([]);
  } catch (error) {
    if (!page.isClosed()) {
      await page.screenshot({ path: join(evidence, "browser-failure.png"), timeout: 3000 }).catch(() => {});
      await writeFile(
        join(evidence, "browser-failure.txt"),
        await page
          .locator("body")
          .innerText({ timeout: 1000 })
          .catch(() => "Page unavailable"),
      );
    }
    throw error;
  } finally {
  }
});

test("native binary automatic Hex and real extension preference survive full application restart", async () => {
  test.setTimeout(150000);
  await mkdir(evidence, { recursive: true });
  const scratch = await mkdtemp(join(evidence, "native-owned-"));
  const folder = join(scratch, "bench"),
    profile = join(scratch, "profile");
  await mkdir(folder);
  await mkdir(profile);
  const secret = "view05-private-stem";
  await writeFile(join(folder, "binary.bin"), Uint8Array.of(0, 255, 65, 66));
  await writeFile(join(folder, "invalid.unknown"), Uint8Array.of(111, 107, 255));
  await writeFile(join(folder, `${secret}.md`), "# First heading\n\nFirst source text.\n");
  await writeFile(join(folder, "second.md"), "# Second heading\n\nSecond source text.\n");
  await writeFile(join(folder, "ordinary.txt"), "Independent text extension.");
  await mkdir(join(folder, "unindexed"));
  await writeFile(join(folder, "unindexed/source.md"), "# Unindexed source\nReadable without indexing.");
  await copyFile(resolve("tests/fixtures/documents/pages.pdf"), join(folder, "unindexed/container.pdf"));
  const env = Object.fromEntries(
    Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
  delete env.ELECTRON_RUN_AS_NODE;
  const launch = () =>
    _electron.launch({
      executablePath: resolve(
        "node_modules/electron/dist",
        process.platform === "win32" ? "electron.exe" : "electron",
      ),
      args: [resolve("src/apps/desktop"), `--user-data-dir=${profile}`],
      env,
      chromiumSandbox: true,
    });
  let app = await launch();
  const errors: string[] = [];
  let sessionId = "",
    workbenchId = "",
    identity = "";
  try {
    await installNetworkGuard(app);
    let page = await app.firstWindow();
    page.on("pageerror", (error) => errors.push(error.message));
    await invoke(page, "app.settings.update", { language: "en" });
    const bench = await invoke(page, "workbench.create", {
      folder,
      name: "VIEW05",
      config: { docs: { include: [`${secret}.md`, "second.md"], exclude: [] } },
    });
    workbenchId = bench.config.id;
    await writeFile(join(folder, ".vera/ignored.md"), "# Ignored source\nReadable while ignored.");
    await invoke(page, "docs.reindex", {});
    await expect
      .poll(
        async () =>
          (await invoke(page, "docs.list", { workbenchId })).documents.filter(
            (doc) => doc.kind === "markdown" && doc.status === "indexed",
          ).length,
        { timeout: 45000 },
      )
      .toBe(2);
    const session = await invoke(page, "session.create", { workbenchId });
    sessionId = session.id;
    await invoke(page, "pluginCredentials.save", {
      scope: "mqtt",
      ref: "view05",
      password: secret,
      storageConsent: true,
    });
    await invoke(page, "app.settings.update", { privacy: { mask: { display: true } } });
    await page.reload();
    await page.locator(`[data-session="${sessionId}"]`).click();
    await page.locator('[data-toggle="right"]').click();
    await page.locator("#tab-docs").click();
    const tree = await invoke(page, "docs.tree", { workbenchId, path: "" });
    identity = tree.entries.find((entry) => entry.name === "[REDACTED].md")?.path ?? "";
    expect(identity).not.toContain(secret);
    expect(identity).toBeTruthy();
    await page.locator('[data-tree-path="binary.bin"]').click();
    await expect(panel(page).locator('[data-hex-byte="1"]')).toHaveText("FF");
    await page.locator('[data-tree-path="invalid.unknown"]').click();
    await expect(panel(page).locator('[data-viewer-mode="text"]')).toHaveAttribute("aria-pressed", "true");
    await panel(page).locator("[data-show-as-text]").click();
    await expect(panel(page).locator('[data-line="1"]')).toContainText("ok�");
    await page.locator('[data-tree-path="unindexed"]').click();
    await page.locator('[data-tree-path="unindexed/source.md"]').click();
    await expect(panel(page).locator('[data-viewer-mode="text"]')).toHaveAttribute("aria-pressed", "true");
    await expect(panel(page).locator('[data-viewer-mode="rendered"]')).toHaveCount(0);
    await expect(panel(page).locator('[data-line="1"]')).toContainText("# Unindexed source");
    await page.locator(`[data-tree-path="${identity}"]`).click();
    await markdownModes(page);
    await choose(page, "rendered");
    const preferences = await page.evaluate(() => localStorage.getItem("vera.viewer.modes"));
    await page.locator('[data-tree-path=".vera"]').click();
    await page.locator('[data-tree-path=".vera/ignored.md"]').click();
    await expect(panel(page).locator('[data-viewer-mode="text"]')).toHaveAttribute("aria-pressed", "true");
    await expect(panel(page).locator('[data-line="1"]')).toContainText("# Ignored source");
    await expect(panel(page).locator('[role="alert"]')).toHaveCount(0);
    await page.locator('[data-tree-path="unindexed/source.md"]').click();
    await expect(panel(page).locator('[data-viewer-mode="text"]')).toHaveAttribute("aria-pressed", "true");
    await page.locator('[data-tree-path="unindexed/container.pdf"]').click();
    await expect(panel(page).locator(".pdf-sheet[data-page-number='1']")).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("vera.viewer.modes"))).toBe(preferences);
    await page.locator(`[data-tree-path="${identity}"]`).click();
    await expect(panel(page).locator('[data-viewer-mode="rendered"]')).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.locator('[data-tree-path=".vera/ignored.md"]').click();
    await choose(page, "text");
    await page.locator(`[data-tree-path="${identity}"]`).click();
    await expect(panel(page).locator('[data-viewer-mode="text"]')).toHaveAttribute("aria-pressed", "true");
    await expect(panel(page).locator("[data-text-encoding]")).toBeVisible();
    await choose(page, "hex");
    await page.locator('[data-tree-path="second.md"]').click();
    await expect(panel(page).locator('[data-viewer-mode="hex"]')).toHaveAttribute("aria-pressed", "true");
    await page.locator('[data-tree-path="ordinary.txt"]').click();
    await expect(panel(page).locator("[data-text-encoding]")).toBeVisible();
    await expect(page.locator("[data-document-tabs]")).not.toContainText(secret);
    expect(await outboundAttempts(app)).toEqual([]);
    await app.close();
    app = await launch();
    await installNetworkGuard(app);
    page = await app.firstWindow();
    page.on("pageerror", (error) => errors.push(error.message));
    await page.locator('[data-i18n="nav.welcome"]').click();
    await page.locator("[data-workbench-entry] .workbench-group-name").click();
    await page.locator(`[data-session="${sessionId}"]`).click();
    await page.locator("#tab-docs").click();
    await page.locator('[data-tree-path="second.md"]').click();
    await expect(panel(page).locator('[data-viewer-mode="hex"]')).toHaveAttribute("aria-pressed", "true");
    await expect(panel(page).locator('[data-hex-byte="0"]')).toHaveText("23");
    await page.locator('[data-tree-path="invalid.unknown"]').click();
    await expect(panel(page).locator('[data-viewer-mode="text"]')).toHaveAttribute("aria-pressed", "true");
    await expect(panel(page).locator("[data-text-encoding]")).toBeVisible();
    await page.locator('[data-tree-path="second.md"]').click();
    for (const [language, rendered, text] of [
      ["ro", "Randat", "Text"],
      ["de", "Gerendert", "Text"],
      ["fr", "Rendu", "Texte"],
      ["en", "Rendered", "Text"],
    ] as const) {
      await invoke(page, "app.settings.update", { language });
      await expect(panel(page).locator('[data-viewer-mode="rendered"]')).toHaveText(rendered);
      await expect(panel(page).locator('[data-viewer-mode="text"]')).toHaveText(text);
      await expect(panel(page).locator('[data-hex-byte="0"]')).toHaveText("23");
    }
    await page.screenshot({ path: join(evidence, "native-restarted-modes.png") });
    expect(await outboundAttempts(app)).toEqual([]);
    expect(errors).toEqual([]);
    await writeFile(
      join(evidence, "native-receipt.json"),
      JSON.stringify(
        {
          platform: process.platform,
          workbenchId,
          sessionId,
          identity,
          binaryHex: true,
          markdownModes: ["rendered", "text", "hex"],
          anotherFileRemembered: true,
          fullRestartRemembered: true,
          opaqueExtension: ".md",
          unknownExtensionRemembered: true,
          unindexedAndIgnoredText: true,
          unavailableRenderedPreferencePreserved: true,
          activeFallbackChoiceRemembered: true,
          errors,
        },
        null,
        2,
      ),
    );
  } finally {
    await app.close();
  }
});
