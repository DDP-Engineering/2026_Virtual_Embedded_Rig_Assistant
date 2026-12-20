import { createHash } from "node:crypto";
import { once } from "node:events";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron } from "@playwright/test";
import type { VeraBridge } from "@vera/shared";
import { expect, test } from "./fixtures.js";
import { installNetworkGuard, outboundAttempts } from "./network-guard.js";
import { changeSetting } from "./settings-navigation.js";

test("native UI skill creation/edit/disable changes the NEXT turn system prompt", async () => {
  test.setTimeout(90000);
  const root = await mkdtemp(join(tmpdir(), "vera-wp29-native-")),
    folder = join(root, "Board ă");
  await mkdir(folder);
  const requests: {
    messages: { role: string; content: string }[];
    tools: { function: { name: string } }[];
  }[] = [];
  const server = createServer((req, res) => {
    if (req.method === "GET")
      return void res
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify({ data: [{ id: "skills" }] }));
    let raw = "";
    req.on("data", (b) => (raw += b));
    req.on("end", () => {
      const request: (typeof requests)[number] = JSON.parse(raw);
      requests.push(request);
      const lastMessage = request.messages.at(-1);
      // A user message starts with its recorded local time line (REQ-FUNC-ccb22310).
      const discover = lastMessage?.role === "user" && lastMessage.content.endsWith("\nAfter creation");
      const discoveryCall = {
        tool_calls: [
          {
            index: 0,
            id: "discover-skill-tools",
            type: "function",
            function: { name: "discover_tools", arguments: "{}" },
          },
        ],
      };
      res.writeHead(200, { "content-type": "text/event-stream" });
      for (const [delta, finish] of [
        [discover ? discoveryCall : { content: "OK" }, null],
        [{}, discover ? "tool_calls" : "stop"],
      ])
        res.write(
          `data: ${JSON.stringify({ id: "skills", object: "chat.completion.chunk", created: 0, model: "skills", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`,
        );
      res.end("data: [DONE]\n\n");
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const addr = server.address();
  if (!addr || typeof addr === "string") throw Error("address");
  const env = Object.fromEntries(
    Object.entries(process.env).filter((e): e is [string, string] => typeof e[1] === "string"),
  );
  delete env.ELECTRON_RUN_AS_NODE;
  const executable = resolve(
    "node_modules/electron/dist",
    process.platform === "win32" ? "electron.exe" : "electron",
  );
  const args = [resolve("src/apps/desktop"), `--user-data-dir=${join(root, "data")}`];
  const started = new Date().toISOString();
  const app = await _electron.launch({ executablePath: executable, args, chromiumSandbox: true, env });
  try {
    await installNetworkGuard(app);
    const page = await app.firstWindow();
    const setup = await page.evaluate(
      async ({ folder, baseUrl }) => {
        const api = (window as unknown as { vera: VeraBridge }).vera;
        await api.invoke("app.settings.update", { language: "en" });
        const wb = await api.invoke("workbench.create", {
          folder,
          name: "Board",
          config: { interface: { right_panel_tabs: ["context"] } },
        });
        await api.invoke("providers.save", {
          provider: "custom",
          config: {
            name: "Skills",
            baseUrl,
            model: "skills",
            contextWindow: 131072,
            maxOutputTokens: 4096,
            supportsTools: true,
          },
        });
        const session = await api.invoke("session.create", { modelRef: "custom:skills/skills" });
        return { wb, session };
      },
      { folder, baseUrl: `http://127.0.0.1:${addr.port}/v1` },
    );
    const turn = async (text: string) =>
      page.evaluate(
        async ({ sessionId, text }) => {
          const api = (window as unknown as { vera: VeraBridge }).vera;
          const sinceSeq = (await api.invoke("session.get", { sessionId })).seq;
          const done = new Promise<void>((resolve) => {
            const off = api.subscribe("session", sessionId, sinceSeq, (event) => {
              if (event.type === "turn.done") {
                off();
                resolve();
              }
            });
          });
          await api.invoke("session.send", { sessionId, text });
          await done;
          return api.invoke("session.get", { sessionId });
        },
        { sessionId: setup.session.id, text },
      );
    await turn("Before creation");
    expect(requests[0]?.messages.find((m) => m.role === "system")?.content).not.toContain("ui-reader:");
    await page.reload();
    const openSkillsEditor = async () => {
      await page.locator('[data-action="edit-workbench-overview"]').click();
      await page.locator('[data-project-section="skills"]').click();
    };
    const saveActivation = async () => {
      await page.locator("[data-project-save]").click();
      await expect(page.locator(".workbench-editor")).toHaveCount(0);
    };
    await openSkillsEditor();
    // The Skills section shows the skills panel inline in the workbench editor.
    const panel = page.locator(".workbench-editor [data-skills-panel]");
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("button", { name: "Retry", exact: true })).toHaveCount(0);
    await panel.locator('[data-action="refresh-skills"]').click();
    await expect(panel.getByRole("status").filter({ hasText: "Skill list refreshed." })).toBeVisible();
    await panel.locator('[data-skill="create-plugin"] [data-action="open-skill"]').click();
    await expect(page.locator("[data-skill-content]")).toHaveJSProperty("readOnly", true);
    await expect(page.locator('[data-action="save-skill"]')).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(panel.locator('[data-skill="create-plugin"] [data-action="open-skill"]')).toBeFocused();
    await panel.locator('[data-action="new-skill"]').click();
    await expect(panel.locator("[data-skill-name]")).toBeFocused();
    await expect(panel.locator('[data-action="create-skill"]')).toBeDisabled();
    await panel.locator("[data-skill-name]").fill("Invalid name");
    await expect(panel.locator('[data-action="create-skill"]')).toBeDisabled();
    await panel.locator("[data-skill-name]").fill("ui-reader");
    await panel.locator('[data-action="create-skill"]').click();
    await expect(panel.locator(".skills-list li")).toHaveCount(2);
    await expect(panel.locator(".skills-list li").filter({ hasText: "create-plugin" })).toHaveCount(1);
    const createdSkill = panel.locator(".skills-list li").filter({ hasText: "ui-reader" });
    await expect(createdSkill).toHaveCount(1);
    const content = page.locator("[data-skill-content]");
    await expect(
      page.getByText("Skill created. These instructions are a template", { exact: false }),
    ).toBeVisible();
    await expect(content).toBeFocused();
    await content.fill(
      "---\nname: ui-reader\ndescription: Use for UI-created board reviews.\n---\nBODY NOT IN PROMPT\n",
    );
    await page.locator('[data-action="save-skill"]').click();
    await expect(createdSkill.locator('[data-action="open-skill"]')).toBeFocused();
    await turn("After creation");
    const prompt = requests[1]?.messages.find((m) => m.role === "system")?.content ?? "";
    expect(prompt).toContain("ui-reader: Use for UI-created board reviews.");
    expect(prompt).not.toContain("BODY NOT IN PROMPT");
    expect(requests[1]?.tools.map((tool) => tool.function.name)).toContain("discover_tools");
    expect(requests[1]?.tools.map((tool) => tool.function.name)).not.toContain("load_skill");
    expect(requests[2]?.tools.map((tool) => tool.function.name)).toContain("load_skill");
    await createdSkill.locator('input[type="checkbox"]').click();
    await expect(createdSkill.locator('input[type="checkbox"]')).not.toBeChecked();
    await saveActivation();
    await turn("After disabling");
    expect(requests.at(-1)?.messages.find((m) => m.role === "system")?.content).not.toContain("ui-reader:");
    await openSkillsEditor();
    await createdSkill.locator('input[type="checkbox"]').click();
    await expect(createdSkill.locator('input[type="checkbox"]')).toBeChecked();
    await createdSkill.locator('[data-action="open-skill"]').click();
    await expect(content).toBeFocused();
    await content.fill(
      "---\nname: ui-reader\ndescription: Updated metadata for next turn.\n---\nEDITED BODY\n",
    );
    await page.locator('[data-action="save-skill"]').click();
    await expect(content).toHaveCount(0);
    await saveActivation();
    await turn("After edit");
    expect(requests.at(-1)?.messages.find((m) => m.role === "system")?.content).toContain(
      "ui-reader: Updated metadata for next turn.",
    );
    const skillPath = join(folder, ".vera/skills/ui-reader/SKILL.md");
    expect(await readFile(skillPath, "utf8")).toContain("Updated metadata");
    await openSkillsEditor();
    await createdSkill.locator('[data-action="open-skill"]').click();
    await expect(content).toBeFocused();
    await content.fill("Unsaved draft");
    await writeFile(
      skillPath,
      "---\nname: ui-reader\ndescription: Changed externally.\n---\nExternal body\n",
    );
    await page.locator('[data-action="save-skill"]').click();
    await expect(page.getByText("Instructions could not be saved.", { exact: false })).toBeVisible();
    await expect(content).toHaveValue("Unsaved draft");
    await expect(page.locator('[data-action="save-skill"]')).toBeEnabled();
    await page.keyboard.press("Escape");
    await createdSkill.locator('[data-action="open-skill"]').click();
    await expect(content).toHaveValue(/Changed externally/);
    await page.keyboard.press("Escape");
    await panel.locator('[data-action="new-skill"]').click();
    await panel.locator("[data-skill-name]").fill("ui-reader");
    await panel.locator('[data-action="create-skill"]').click();
    await expect(
      panel.getByRole("alert").filter({ hasText: "The change could not be saved." }),
    ).toBeVisible();
    await expect(panel.getByRole("button", { name: "Retry", exact: true })).toBeEnabled();
    await panel.locator("[data-skill-name]").fill("profile-reader");
    await panel.locator("[data-skill-source]").selectOption("user");
    await expect(panel.getByText("Saved in the current VERA user profile", { exact: false })).toBeVisible();
    await panel.locator('[data-action="create-skill"]').click();
    await expect(content).toBeFocused();
    expect(await readFile(join(root, "data/skills/profile-reader/SKILL.md"), "utf8")).toContain(
      "name: profile-reader",
    );
    await page.keyboard.press("Escape");
    await panel.locator('[data-action="refresh-skills"]').click();
    await expect(panel.getByRole("status").filter({ hasText: "Skill list refreshed." })).toBeVisible();
    await page.evaluate(
      async ({ path, workbenchId }) => {
        const api = (window as unknown as { vera: VeraBridge }).vera;
        const review = await api.invoke("plugins.review", { path });
        await api.invoke("plugins.install", { path, sha256: review.sha256 });
        await api.invoke("plugins.toggle", { workbenchId, id: "echo-tools", enabled: true });
      },
      { path: resolve("tests/fixtures/plugins/echo-tools"), workbenchId: setup.wb.config.id },
    );
    await panel.locator('[data-action="refresh-skills"]').click();
    const plugin = panel.locator('[data-skill="echo-guide"]');
    await plugin.getByRole("button", { name: "View instructions: echo-guide" }).click();
    await expect(content).toBeFocused();
    await expect(content).toHaveJSProperty("readOnly", true);
    await expect(content).toHaveValue(/name: echo-guide/);
    await expect(page.locator('[data-action="save-skill"]')).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(plugin.locator("button")).toBeFocused();
    if (process.platform !== "win32") {
      const userSkills = join(root, "data/skills");
      await chmod(userSkills, 0);
      try {
        await panel.locator('[data-action="refresh-skills"]').click();
        await expect(panel.getByText("Could not load the skill list.", { exact: false })).toBeVisible();
        await expect(panel.getByRole("button", { name: "Retry", exact: true })).toBeEnabled();
      } finally {
        await chmod(userSkills, 0o700);
      }
      await panel.getByRole("button", { name: "Retry", exact: true }).click();
      await expect(panel.getByRole("button", { name: "Retry", exact: true })).toHaveCount(0);
      await expect(panel.locator(".skills-list li")).toHaveCount(4);
    }
    await page.locator("[data-project-cancel]").click();
    await page.locator(`[data-session="${setup.session.id}"]`).click();
    if ((await page.locator('[data-toggle="right"]').getAttribute("aria-expanded")) !== "true")
      await page.locator('[data-toggle="right"]').click();
    await page.locator("#tab-context").click();
    const trigger = page.locator('[data-action="skills-settings"]');
    await trigger.click();
    const dialog = page.locator(".skills-dialog");
    await expect(dialog.getByRole("heading", { name: "Skills", exact: true })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeVisible();
    const save = dialog.locator('[data-action="skills-activation-save"]');
    await expect(save).toBeDisabled();
    const viewOfficial = dialog.locator('[data-skill="create-plugin"] [data-action="open-skill"]');
    await viewOfficial.click();
    await expect(content).toBeFocused();
    await expect(content).toHaveJSProperty("readOnly", true);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeVisible();
    await expect(viewOfficial).toBeFocused();
    await dialog.locator('[data-action="new-skill"]').click();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('[data-action="new-skill"]')).toBeFocused();
    const toggle = dialog.locator('[data-skill="ui-reader"] input');
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await expect(toggle).toBeEnabled();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await trigger.click();
    await expect(toggle).toBeChecked();
    await toggle.click();
    await save.click();
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    const configuration = await page.evaluate(async () =>
      (window as unknown as { vera: VeraBridge }).vera.invoke("workbench.config.get", {}),
    );
    expect(configuration.config.skills.disabled).toContain("ui-reader");
    await page.screenshot({ path: test.info().outputPath("skills-native.png") });
    expect(await outboundAttempts(app)).toEqual([]);
    if (process.env.VERA_E2E_EVIDENCE_DIR) {
      const loaded = await app.evaluate(({ app, BrowserWindow }) => ({
        entry: app.getAppPath(),
        preload: (
          BrowserWindow.getAllWindows()[0]?.webContents as unknown as {
            _getPreloadScript(): { filePath: string } | null;
          }
        )?._getPreloadScript()?.filePath,
        argv: process.argv,
        cwd: process.cwd(),
        execPath: process.execPath,
      }));
      const hashes: Record<string, string> = {};
      for (const [name, path] of Object.entries({
        main: join(loaded.entry, "out/main/index.js"),
        preload: loaded.preload ?? "",
        executable,
      }))
        hashes[name] = createHash("sha256")
          .update(await readFile(path))
          .digest("hex");
      await writeFile(
        join(process.env.VERA_E2E_EVIDENCE_DIR, "skills-native.json"),
        JSON.stringify(
          { started, ended: new Date().toISOString(), args, ...loaded, hashes, requests },
          null,
          2,
        ),
      );
    }
  } finally {
    await app.close();
    server.close();
    server.closeAllConnections();
    await once(server, "close");
    await rm(root, { recursive: true, force: true });
  }
});

test("browser skills editor fits en/ro/de/fr, light/dark and every text scale with keyboard focus", async ({
  page,
  context,
  rendererUrl,
}) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 1024, height: 640 });
  const errors: string[] = [],
    attempts: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await context.route("**/*", async (route) => {
    if (new URL(route.request().url()).hostname === "127.0.0.1") await route.continue();
    else {
      attempts.push(route.request().url());
      await route.abort();
    }
  });
  for (const lang of ["en", "ro", "de", "fr"]) {
    await page.goto(`${rendererUrl}?mock=chat`);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.locator('[data-i18n="nav.settings"]').click();
    await changeSetting(page, "appearance", () => page.locator("#language").selectOption(lang));
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    if (await page.locator('[data-action="leave-settings"]').isVisible())
      await page.locator('[data-action="leave-settings"]').click();
    await page.locator('[data-i18n="nav.welcome"]').click();
    await page.locator("[data-workbench-entry] .workbench-group-name").click();
    await page.locator('[data-action="edit-workbench-overview"]').click();
    await page.locator('[data-project-section="skills"]').click();
    // The Skills section shows the skills panel inline in the workbench editor.
    const panel = page.locator(".workbench-editor [data-skills-panel]");
    await panel.locator('[data-action="new-skill"]').click();
    await panel.locator("[data-skill-name]").fill("browser-reader");
    await panel.locator('[data-action="create-skill"]').click();
    await expect(panel.locator(".skills-list li")).toHaveCount(2);
    await expect(panel.locator(".skills-list li").filter({ hasText: "create-plugin" })).toHaveCount(1);
    await expect(panel.locator(".skills-list li").filter({ hasText: "browser-reader" })).toHaveCount(1);
    await expect(page.locator("[data-skill-content]")).toBeFocused();
    await page.keyboard.press("Escape");
    const openSkill = panel.locator('[data-skill="browser-reader"] [data-action="open-skill"]');
    for (const theme of ["light", "dark"])
      for (const scale of [0.875, 1, 1.125, 1.25, 1.5]) {
        await page.evaluate(
          async ({ theme, scale }) => {
            const module = "/api/index.ts";
            const { api } = await import(/* @vite-ignore */ module);
            await api.updateSettings({ theme, textScale: scale });
          },
          { theme, scale },
        );
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await expect
          .poll(() => page.locator("html").evaluate((el) => getComputedStyle(el).fontSize))
          .toBe(`${14 * scale}px`);
        await expect(panel).toBeVisible();
        expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
        await openSkill.focus();
        await page.keyboard.press("Enter");
        await expect(page.locator("[data-skill-content]")).toBeFocused();
        const editor = page.locator("dialog[open]").last();
        expect(await editor.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        if (scale === 1.5)
          await page.screenshot({ path: test.info().outputPath(`skills-${lang}-${theme}.png`) });
        await page.keyboard.press("Escape");
        await expect(openSkill).toBeFocused();
      }
  }
  expect(errors).toEqual([]);
  expect(attempts).toEqual([]);
});
