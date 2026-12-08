// REQ-UX-fcd1ad10 REQ-UX-9ea9184f REQ-DATA-96ef3dd6 REQ-UX-8663749f REQ-UX-91d7a481 REQ-UX-692b8471
import { expect, test } from "./fixtures.js";

const toolCalls = '[data-advanced-field="toolCallsPerTurn"] input';

test("Show advanced settings reveals the Advanced sections and a session value is stored", {
  tag: "@parallel-browser",
}, async ({ page, rendererUrl }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${rendererUrl}/?mock=chat`);
  await page.locator('[data-i18n="nav.welcome"]').click();
  await page.locator("#workbench-name").fill("Advanced bench");
  await page.locator('[data-action="choose-create"]').click();
  await page.locator('[data-action="create-workbench"]').click();
  await page.locator('[data-action="new-session"]').click();
  const sessionId = await page.locator('[data-session][aria-current="page"]').getAttribute("data-session");
  const row = page.locator(`[data-session="${sessionId}"]`).locator("..");
  const menu = row.locator("summary");

  // Off: the session menu has no Advanced item.
  await menu.click();
  await expect(page.locator('[data-action="session-advanced"]')).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Settings > Advanced shows only the switch until it is on.
  await page.locator('[data-i18n="nav.settings"]').click();
  await page.locator('[data-section="advanced"]').click();
  await expect(page.locator("[data-advanced-field]")).toHaveCount(0);
  await page.locator("[data-show-advanced]").click();
  await expect(page.locator("[data-show-advanced]")).toBeChecked();
  const appField = page.locator(`[data-settings-section="advanced"] ${toolCalls}`);
  await expect(appField).toHaveAttribute("placeholder", "200 (default)");
  const providers = page.locator('[data-advanced-group="providers"]');
  await expect(providers).toHaveJSProperty("open", false);
  await providers.locator("summary").click();
  await expect(providers).toHaveJSProperty("open", true);
  // ADV-03 application settings show their defaults (REQ-UX-9ea9184f).
  await expect(
    page.locator('[data-settings-section="advanced"] [data-advanced-field="downloadMB"] input'),
  ).toHaveAttribute("placeholder", "100 (default)");
  await expect(providers.locator('[data-advanced-field="browserNavigationTimeout"] input')).toHaveAttribute(
    "placeholder",
    "Automatic (default)",
  );
  const scroll = page.locator("[data-advanced-scroll]");
  const save = page.locator("[data-settings-save]");
  const saveTop = (await save.boundingBox())?.y;
  await scroll.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  expect(await scroll.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  expect((await save.boundingBox())?.y).toBe(saveTop);
  await expect(save).toBeInViewport();
  await expect(page.locator("[data-settings-cancel]")).toBeInViewport();
  await appField.fill("90");
  await page.locator("[data-advanced-modified]").check();
  await expect(page.locator("[data-advanced-field]")).toHaveCount(1);
  await expect(appField).toHaveValue("90");
  // Nothing is written until the page header Save (REQ-UX-032aab57).
  await page.locator("[data-settings-save]").click();
  await expect(page.locator("[data-settings-save]")).toBeDisabled();
  await page.locator('[data-action="leave-settings"]').click();

  // The session dialog inherits 90 from the application and stores its own value.
  await page.locator(`[data-session="${sessionId}"]`).click();
  await menu.click();
  await row.locator('[data-action="session-advanced"]').click();
  const sessionField = page.locator(`[data-session-advanced] ${toolCalls}`);
  await expect(sessionField).toHaveAttribute("placeholder", "90 (application)");
  await sessionField.fill("501");
  await expect(page.locator("[data-session-advanced] [role=alert]")).toHaveText(
    "Use a whole number from 10 to 500.",
  );
  await expect(page.locator('[data-action="save-session-advanced"]')).toBeDisabled();
  await sessionField.fill("300");
  // A switch inherits On from the default and is stored as Off (REQ-UX-91d7a481).
  const automatic = page.locator('[data-session-advanced] [data-advanced-field="autoCompaction"] select');
  await expect(automatic.locator("option").first()).toHaveText("Inherit: On (default)");
  await automatic.selectOption("off");
  await page.locator('[data-action="save-session-advanced"]').click();
  await expect(page.locator("[data-session-advanced]")).toHaveCount(0);
  await menu.click();
  await row.locator('[data-action="session-advanced"]').click();
  await expect(page.locator(`[data-session-advanced] ${toolCalls}`)).toHaveValue("300");
  await expect(automatic).toHaveValue("off");

  // Compact now runs at once, outside the draft, and reports the outcome (REQ-UX-692b8471).
  await page.locator('[data-action="compact-session"]').click();
  await expect(page.locator("[data-compact-status]")).toHaveText("Not enough history to summarize yet.");
  await expect(page.locator('[data-action="save-session-advanced"]')).toBeDisabled();
  expect(errors).toEqual([]);
});

test("diagnostic capture aligns start and export controls", {
  tag: "@parallel-browser",
}, async ({ page, rendererUrl }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${rendererUrl}/?mock=chat`);
  await page.evaluate(async () => {
    const modulePath = "/api/index.ts";
    const { api } = await import(modulePath);
    await api.updateSettings({ showAdvanced: true });
    const invoke = api.invoke.bind(api);
    api.invoke = async (channel: string, input: unknown) => {
      const result = await invoke(channel, input);
      if (channel === "diagnostics.capture.runs") {
        result.runs[1].label = "Run a command with many arguments ".repeat(20);
      }
      return result;
    };
  });

  await page.locator('[data-i18n="nav.welcome"]').click();
  await page.locator("#workbench-name").fill("Diagnostic export bench");
  await page.locator('[data-action="choose-create"]').click();
  await page.locator('[data-action="create-workbench"]').click();
  await page.locator(".workbench-group-name", { hasText: "Diagnostic export bench" }).click();
  await page.locator('[data-action="edit-workbench-overview"]').click();
  await page.locator('[data-project-section="advanced"]').click();
  const capture = page.locator("[data-diagnostic-capture-panel]");
  const startControls = capture.locator("h3, [data-action='capture-start'], [data-capture-minutes]");
  await expect(startControls).toHaveCount(3);
  for (const width of [1440, 900]) {
    await page.setViewportSize({ width, height: 900 });
    const positions = await startControls.evaluateAll((elements) =>
      elements.map((element) => {
        const { left, top, width, height } = element.getBoundingClientRect();
        return { tag: element.tagName, left, width, center: top + height / 2 };
      }),
    );
    const centers = positions.map(({ center }) => center);
    expect(
      Math.max(...centers) - Math.min(...centers),
      `Capture controls at ${width}px: ${JSON.stringify(positions)}`,
    ).toBeLessThan(1);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('[data-action="capture-start"]').click();
  await page.locator('[data-action="capture-stop"]').click();
  await page.locator('[data-action="capture-export-choose"]').click();

  const rows = page.locator(".diagnostic-capture-runs label");
  await expect(rows).toHaveCount(2);
  for (const width of [1440, 900]) {
    await page.setViewportSize({ width, height: 900 });
    const [short, long] = await rows.evaluateAll((labels) =>
      labels.map((label) => {
        const checkbox = label.querySelector("input");
        const command = label.querySelector("code");
        const status = label.querySelector("span");
        if (!checkbox || !command || !status) throw Error("Incomplete diagnostic run");
        return {
          row: label.getBoundingClientRect().toJSON(),
          checkbox: checkbox.getBoundingClientRect().toJSON(),
          command: command.getBoundingClientRect().toJSON(),
          status: status.getBoundingClientRect().toJSON(),
          truncated: command.scrollWidth > command.clientWidth,
        };
      }),
    );
    if (!short || !long) throw Error("Expected two diagnostic runs");
    for (const run of [short, long]) {
      expect(run.checkbox.left).toBeCloseTo(run.row.left);
      expect(run.checkbox.width).toBeLessThan(30);
      expect(run.checkbox.right).toBeLessThan(run.command.left);
      expect(run.command.right).toBeLessThan(run.status.left);
      expect(run.status.right).toBeCloseTo(run.row.right);
      expect(run.status.top + run.status.height / 2).toBeCloseTo(run.checkbox.top + run.checkbox.height / 2);
    }
    expect(short.command.left).toBeCloseTo(long.command.left);
    expect(long.truncated).toBe(true);
  }
});

test("saves and resets the workbench instructions limit without discarding text", {
  tag: "@parallel-browser",
}, async ({ page, rendererUrl }) => {
  await page.goto(`${rendererUrl}/?mock=chat`);
  await page.evaluate(async () => {
    const modulePath = "/api/index.ts";
    const { api } = await import(modulePath);
    await api.updateSettings({ showAdvanced: true });
  });
  await page.locator('[data-i18n="nav.welcome"]').click();
  await page.locator("#workbench-name").fill("Instructions limit bench");
  await page.locator('[data-action="choose-create"]').click();
  await page.locator('[data-action="create-workbench"]').click();
  await page.locator(".workbench-group-name", { hasText: "Instructions limit bench" }).click();
  const open = page.locator('[data-action="edit-workbench-overview"]');
  const dialog = page.locator(".workbench-editor");
  const advanced = dialog.locator('[data-project-section="advanced"]');
  const instructions = dialog.locator('[data-project-section="instructions"]');
  const limit = dialog.locator('[data-advanced-field="pinnedContextKiB"]');
  const field = limit.locator("input");
  const warning = dialog.getByRole("status").filter({ hasText: "Context exceeds" });
  const save = dialog.locator("[data-project-save]");
  await open.click();
  await advanced.click();
  await expect(field).toHaveAttribute("placeholder", "16 (default)");
  await instructions.click();
  const text = "ă".repeat(10 * 1024);
  await dialog.locator("#pinned-content").fill(text);
  await expect(warning).toContainText("16 KiB");

  await advanced.click();
  await field.fill("129");
  await expect(save).toBeDisabled();
  await field.fill("18");
  await expect(warning).toContainText("18 KiB");
  await field.fill("32");
  await expect(warning).toHaveCount(0);
  await save.click();
  await expect(dialog).not.toBeVisible();

  await open.click();
  await advanced.click();
  await expect(field).toHaveValue("32");
  await instructions.click();
  await expect(dialog.locator("#pinned-content")).toHaveValue(text);
  await advanced.click();
  await limit.getByRole("button", { name: "Reset" }).click();
  await expect(warning).toContainText("16 KiB");
  await save.click();
  await expect(dialog).not.toBeVisible();

  await open.click();
  await advanced.click();
  await expect(field).toHaveValue("");
  await expect(warning).toContainText("16 KiB");
  await instructions.click();
  await expect(dialog.locator("#pinned-content")).toHaveValue(text);
});
