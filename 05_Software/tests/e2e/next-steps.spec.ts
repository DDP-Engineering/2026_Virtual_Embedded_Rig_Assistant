import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron, expect, test } from "@playwright/test";
import type { Channel, Request, Response, VeraBridge } from "@vera/shared";
import { installNetworkGuard, outboundAttempts } from "./network-guard.js";
import { saveSettings } from "./settings-navigation.js";

test("suggestions inherit at creation, survive reload and only insert into the draft", async () => {
  test.setTimeout(120_000);
  const root = await mkdtemp(join(tmpdir(), "vera-next-steps-"));
  const folder = join(root, "bench");
  const scripts = join(root, "scripts");
  await mkdir(folder);
  await mkdir(scripts);
  const steps = ["Run the missing tests", "Check the layout", "Review the diagnostics", "Extra step"];
  await writeFile(
    join(scripts, "suggestions.jsonl"),
    JSON.stringify({
      text: `The review is complete.\n<vera-next-steps>${JSON.stringify(steps)}</vera-next-steps>`,
    }),
  );
  const env = Object.fromEntries(
    Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
  delete env.ELECTRON_RUN_AS_NODE;
  env.VERA_REPLAY_DIR = scripts;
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
    const page = await app.firstWindow();
    const call = <C extends Channel>(channel: C, request: Request<C>) =>
      page.evaluate(
        ({ channel, request }) =>
          (window as unknown as { vera: VeraBridge }).vera.invoke(channel as never, request as never),
        { channel, request },
      ) as Promise<Response<C>>;
    await call("app.settings.update", { language: "en", notifications: { turnCompletion: "never" } });
    const bench = await call("workbench.create", { folder, name: "Suggestions bench" });
    const workbenchId = bench.config.id;
    const createSession = (reuseEmpty = false) =>
      call("session.create", { workbenchId, modelRef: "replay/suggestions", reuseEmpty });
    const before = await createSession();
    await page.locator('[data-i18n="nav.settings"]').click();
    await page.locator('[data-section="appearance"]').click();
    const setting = page.getByRole("checkbox", { name: "Suggest next steps", exact: true });
    await expect(setting).toBeVisible();
    await expect(setting).not.toBeChecked();
    await setting.check();
    await saveSettings(page);
    await page.locator('[data-action="leave-settings"]').click();
    const inherited = await createSession(true);
    expect(inherited.id).not.toBe(before.id);
    expect((await call("session.get", { sessionId: before.id })).snapshot.suggestNextSteps).toBeUndefined();
    expect((await call("session.get", { sessionId: inherited.id })).snapshot.suggestNextSteps).toBe(true);

    await page.locator(`[data-workbench-entry="${workbenchId}"] .workbench-group-name`).click();
    await page.locator('[data-action="edit-workbench-overview"]').click();
    await page.locator('[data-project-section="agent"]').click();
    const override = page.getByRole("combobox", { name: "Suggest next steps", exact: true });
    await expect(override).toHaveValue("inherit");
    await override.selectOption("off");
    await page.locator("[data-project-save]").click();
    await expect
      .poll(async () => (await call("workbench.config.get", {})).config.chat.suggest_next_steps)
      .toBe("off");
    const optedOut = await createSession();
    expect((await call("session.get", { sessionId: optedOut.id })).snapshot.suggestNextSteps).toBeUndefined();
    const selectInherited = () => page.locator(`[data-session="${inherited.id}"]`).click();
    await selectInherited();
    const input = page.getByRole("textbox", { name: "Message", exact: true });
    await input.fill("Review the board");
    await input.press("Enter");
    const suggestionGroup = page.getByRole("group", { name: "Suggested next steps" });
    const suggestions = suggestionGroup.getByRole("button");
    await expect(suggestions).toHaveText(steps.slice(1, 3));
    await expect(suggestions.first()).toHaveCSS("font-style", "italic");
    const inlineShortcut = page.getByRole("button", { name: "Insert suggestion" });
    await expect(inlineShortcut).toHaveText("Tab");
    await expect(input).toHaveAttribute("placeholder", steps[0] ?? "");
    expect(await input.evaluate((element) => getComputedStyle(element, "::placeholder").fontStyle)).toBe(
      "italic",
    );
    const transcript = page.locator("[data-transcript]");
    await expect(transcript).toContainText("The review is complete.");
    await expect(transcript).not.toContainText("<vera-next-steps>");
    await expect(input).toHaveValue("");
    await input.press("Shift+Tab");
    await expect(input).toHaveValue("");
    await input.focus();
    await input.press("Tab");
    await expect(input).toHaveValue(steps[0] ?? "");
    await expect(inlineShortcut).toHaveCount(0);
    await expect(suggestions).toHaveText(steps.slice(1, 3));
    await expect(input).toBeFocused();
    await expect(transcript.locator('[data-message-kind="user"]')).toHaveCount(1);
    await input.press("Tab");
    await expect(input).not.toBeFocused();
    await input.fill("");
    await inlineShortcut.click();
    await expect(input).toHaveValue(steps[0] ?? "");
    await input.fill("Before after");
    await expect(suggestions).toHaveText(steps.slice(0, 3));
    await input.evaluate((element: HTMLTextAreaElement) => element.setSelectionRange(6, 6));
    await suggestions.first().click();
    await expect(input).toHaveValue("Before Run the missing tests after");
    await expect(input).toBeFocused();
    await expect(transcript.locator('[data-message-kind="user"]')).toHaveCount(1);

    await page.reload();
    await selectInherited();
    await expect(suggestions).toHaveText(steps.slice(1, 3));
    await expect(input).toHaveAttribute("placeholder", steps[0] ?? "");
    expect(await outboundAttempts(app)).toEqual([]);
  } finally {
    await app.close();
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
