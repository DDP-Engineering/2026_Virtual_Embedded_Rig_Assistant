// REQ-UX-b429f75e REQ-FUNC-d574903d REQ-FUNC-f2e13325 REQ-DATA-9d9c02ca REQ-REL-4565527c REQ-SEC-52ab6119
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron, expect, test } from "@playwright/test";
import type { Channel, Request, Response, VeraBridge } from "@vera/shared";
import { installNetworkGuard, outboundAttempts } from "./network-guard.js";

const claudeId = "a4be5c2a-ae95-4f90-b9b5-435b5168ad01";
const codexId = "a4be5c2a-ae95-4f90-b9b5-435b5168ad02";
const brokenId = "a4be5c2a-ae95-4f90-b9b5-435b5168ad03";
const unselectedId = "a4be5c2a-ae95-4f90-b9b5-435b5168ad04";

test("lists local chat sources and imports only the selection into another workbench once", async () => {
  test.setTimeout(120_000);
  const root = await mkdtemp(join(tmpdir(), "vera-external-chats-"));
  const claude = join(root, "claude");
  const codex = join(root, "codex");
  const target = join(root, "target");
  const current = join(root, "current");
  const project = join(claude, "projects", "project");
  const archive = join(codex, "archived_sessions");
  await Promise.all([project, archive, target, current].map((folder) => mkdir(folder, { recursive: true })));
  const user = (text: string) =>
    JSON.stringify({ type: "user", cwd: target, message: { role: "user", content: text } });
  const claudePath = join(project, `${claudeId}.jsonl`);
  const longTitle =
    "Unselected fixture chat with a long title about reviewing the project notes and collecting the questions for the next design meeting with the team";
  const original = [
    user("Claude fixture question"),
    JSON.stringify({
      type: "assistant",
      message: {
        role: "assistant",
        content: [
          { type: "text", text: "Claude fixture reply" },
          { type: "tool_use", input: { command: "never restore this tool call" } },
        ],
      },
    }),
  ].join("\n");
  await Promise.all([
    writeFile(claudePath, original),
    writeFile(join(project, `${brokenId}.jsonl`), `${user("Damaged fixture chat")}\nnot JSON`),
    writeFile(join(project, `${unselectedId}.jsonl`), user(longTitle)),
    writeFile(
      join(archive, `rollout-2026-12-01T10-30-10-${codexId}.jsonl`),
      [
        { type: "session_meta", payload: { id: codexId, cwd: target } },
        {
          type: "event_msg",
          payload: {
            type: "item_completed",
            item: { type: "UserMessage", content: [{ type: "text", text: "Codex fixture question" }] },
          },
        },
        {
          type: "event_msg",
          payload: {
            type: "item_completed",
            item: { type: "AgentMessage", content: [{ type: "Text", text: "Codex fixture reply" }] },
          },
        },
      ]
        .map((line) => JSON.stringify(line))
        .join("\n"),
    ),
  ]);

  const env = Object.fromEntries(
    Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
  delete env.ELECTRON_RUN_AS_NODE;
  env.CLAUDE_CONFIG_DIR = claude;
  env.CODEX_HOME = codex;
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
    await call("app.settings.update", { language: "en" });
    const destination = await call("workbench.create", { folder: target, name: "Import destination" });
    const foreground = await call("workbench.create", { folder: current, name: "Foreground bench" });
    await page.locator('[data-i18n="nav.settings"]').click();
    const importTab = page.getByRole("tab", { name: "Import chats" });
    await expect(importTab).toBeVisible({ timeout: 5_000 });
    await importTab.click();
    await page.setViewportSize({ width: 900, height: 760 });
    for (const source of ["Claude Code", "Codex"]) {
      const card = page.locator(".chat-import-source").filter({ hasText: source });
      await expect(card).toContainText("Local folder available");
      await expect(card.getByRole("button", { name: `Choose folder (${source})` })).toBeEnabled();
    }
    const longRow = page.getByRole("row").filter({ has: page.getByRole("checkbox", { name: longTitle }) });
    const title = longRow.locator(".chat-import-title");
    await expect(title).toHaveAttribute("title", longTitle);
    await expect
      .poll(() => title.evaluate((element) => element.scrollHeight > element.clientHeight))
      .toBe(true);
    await expect(longRow.getByRole("cell", { name: "target", exact: true })).toBeVisible();
    await expect(longRow.locator(".chat-import-project")).toHaveAttribute("title", target);
    const workbench = page.getByRole("combobox", { name: "Destination workbench" });
    await expect(workbench.locator("option").filter({ hasText: "Import destination" })).toHaveCount(1);
    const key = await workbench
      .locator("option")
      .filter({ hasText: "Import destination" })
      .getAttribute("value");
    await workbench.selectOption(key ?? "");
    for (const title of ["Claude fixture question", "Codex fixture question", "Damaged fixture chat"]) {
      await page.getByRole("checkbox", { name: title }).check();
    }
    await page.getByRole("button", { name: "Import selected (3)", exact: true }).click();
    await expect(page.getByRole("status")).toHaveText("Imported 2 · Already imported 0 · Failed 1");
    expect(await call("session.list", { workbenchId: foreground.config.id })).toHaveLength(0);

    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await page.getByRole("checkbox", { name: "Claude fixture question" }).check();
    await page.getByRole("button", { name: "Import selected (1)", exact: true }).click();
    await expect(page.getByRole("status")).toHaveText("Imported 0 · Already imported 1 · Failed 0");
    await call("workbench.open", { folder: target });
    const sessions = await call("session.list", { workbenchId: destination.config.id });
    expect(sessions.map(({ title }) => title).sort()).toEqual([
      "Claude fixture question",
      "Codex fixture question",
    ]);
    const chat = sessions.find(({ title }) => title === "Claude fixture question");
    const restored = await call("session.get", { sessionId: chat?.id ?? "" });
    expect(restored.snapshot.items).toEqual([
      expect.objectContaining({ kind: "user", text: "Claude fixture question" }),
      expect.objectContaining({ kind: "assistant", text: "Claude fixture reply" }),
    ]);
    const codexChat = sessions.find(({ title }) => title === "Codex fixture question");
    const restoredCodex = await call("session.get", { sessionId: codexChat?.id ?? "" });
    expect(restoredCodex.snapshot.items).toEqual([
      expect.objectContaining({ kind: "user", text: "Codex fixture question" }),
      expect.objectContaining({ kind: "assistant", text: "Codex fixture reply" }),
    ]);
    expect(await readFile(claudePath, "utf8")).toBe(original);
    expect(await outboundAttempts(app)).toEqual([]);
  } finally {
    await app.close();
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
