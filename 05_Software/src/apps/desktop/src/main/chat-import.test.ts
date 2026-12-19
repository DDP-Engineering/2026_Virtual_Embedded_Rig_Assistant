// REQ-FUNC-d574903d REQ-REL-4565527c REQ-SEC-52ab6119
import { mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { ChatImports, chatImportRoots } from "./chat-import.js";
import { discoverChats, jsonLines, readChat } from "./chat-import-source.js";

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0))
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "vera-external-test-"));
  roots.push(root);
  const claude = join(root, "projects");
  const codex = join(root, "codex");
  const project = join(claude, "project");
  const archive = join(codex, "archived_sessions");
  await Promise.all([project, archive].map((path) => mkdir(path, { recursive: true })));
  const id = "a4be5c2a-ae95-4f90-b9b5-435b5168ad01";
  const claudePath = join(project, `${id}.jsonl`);
  const codexPath = join(archive, `rollout-2026-12-01T10-30-10-${id}.jsonl`);
  const question = { type: "user", cwd: root, message: { role: "user", content: "Claude question" } };
  const claudeText = [
    question,
    { type: "user", isMeta: true, message: { role: "user", content: "Hidden instruction" } },
    {
      type: "assistant",
      message: {
        role: "assistant",
        content: [
          { type: "thinking", thinking: "Private reasoning" },
          { type: "text", text: "Claude reply" },
        ],
      },
    },
  ]
    .map((line) => JSON.stringify(line))
    .join("\n");
  await Promise.all([
    writeFile(claudePath, claudeText),
    writeFile(
      codexPath,
      [
        { type: "session_meta", payload: { cwd: root } },
        {
          type: "response_item",
          payload: {
            type: "message",
            role: "user",
            content: [{ type: "input_text", text: "Codex question" }],
          },
        },
        { type: "event_msg", payload: { type: "user_message", message: "Codex question" } },
        { type: "event_msg", payload: { type: "agent_message", message: "Codex reply" } },
        {
          type: "response_item",
          payload: {
            type: "message",
            role: "assistant",
            content: [{ type: "output_text", text: "Codex reply" }],
          },
        },
      ]
        .map((line) => JSON.stringify(line))
        .join("\n"),
    ),
  ]);
  return { root, claude, codex, claudePath, codexPath, claudeText };
}

it("reads selected visible messages from supported local formats without duplicating Codex event representations", async () => {
  const { root, claude, codex, claudePath, claudeText } = await fixture();
  expect(chatImportRoots(root, { CLAUDE_CONFIG_DIR: root, CODEX_HOME: codex })).toEqual({ claude, codex });
  const localClaude = await discoverChats("claude", claude);
  const localCodex = await discoverChats("codex", codex);
  expect(localClaude.chats).toEqual([expect.objectContaining({ title: "Claude question", project: root })]);
  expect(localCodex.chats).toEqual([expect.objectContaining({ title: "Codex question", project: root })]);
  expect(await readChat(localClaude.chats[0]!)).toEqual([
    { role: "user", text: "Claude question" },
    { role: "assistant", text: "Claude reply" },
  ]);
  expect(await readChat(localCodex.chats[0]!)).toEqual([
    { role: "user", text: "Codex question" },
    { role: "assistant", text: "Codex reply" },
  ]);
  expect(await readFile(claudePath, "utf8")).toBe(claudeText);
  expect((await discoverChats("claude", join(root, "missing"))).availability).toBe("missing");
});

it("skips redirected directories and reports replaced files or unknown handles without aborting healthy imports", async () => {
  const { root, claude, codex, claudePath, claudeText } = await fixture();
  const extra = join(root, "outside");
  await mkdir(extra);
  await writeFile(join(extra, "a4be5c2a-ae95-4f90-b9b5-435b5168ad02.jsonl"), claudeText);
  await symlink(extra, join(claude, "redirect"), "junction");
  const write = vi.fn(async () => true);
  const host = new ChatImports({
    roots: { claude, codex },
    recent: () => [{ id: "wb_01J71DG3SPFFJF38YNP2PD0M4A", name: "Fixture workbench", folder: root }],
    scrub: (text) => text,
    withWorkbench: async (_destination, task) => task(write),
  });
  const catalog = await host.list();
  expect(catalog.chats).toHaveLength(2);
  const original = catalog.chats.find(({ source }) => source === "claude")!;
  const healthy = catalog.chats.find(({ source }) => source === "codex")!;
  await rename(claudePath, `${claudePath}.aside`);
  await writeFile(claudePath, claudeText);
  const unknown = "a4be5c2a-ae95-4f90-b9b5-435b5168ad03";
  const destination = catalog.destinations[0]!.key;
  expect(await host.import({ destination, ids: [original.id, unknown, healthy.id] })).toEqual([
    { id: original.id, status: "failed" },
    { id: unknown, status: "failed" },
    { id: healthy.id, status: "imported" },
  ]);
  expect(write).toHaveBeenCalledTimes(1);
  expect(await readFile(claudePath, "utf8")).toBe(claudeText);
  await expect(host.import({ destination: "e".repeat(64), ids: [healthy.id] })).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
});

// A11: a chat past the import limits read only "Import failed"; the result now says why.
it("says a chat failed because it is past the import limits", async () => {
  const { root, claude, codex, codexPath } = await fixture();
  const long = "x".repeat(4 * 1024 * 1024 + 1);
  await writeFile(
    codexPath,
    [
      { type: "session_meta", payload: { cwd: root } },
      { type: "event_msg", payload: { type: "user_message", message: "Large question" } },
      { type: "event_msg", payload: { type: "agent_message", message: long } },
    ]
      .map((line) => JSON.stringify(line))
      .join("\n"),
  );
  const write = vi.fn(async () => true);
  const host = new ChatImports({
    roots: { claude, codex },
    recent: () => [{ id: "wb_01J71DG3SPFFJF38YNP2PD0M4A", name: "Fixture workbench", folder: root }],
    scrub: (text) => text,
    withWorkbench: async (_destination, task) => task(write),
  });
  const catalog = await host.list();
  const large = catalog.chats.find(({ source }) => source === "codex")!;
  const destination = catalog.destinations[0]!.key;
  expect(await host.import({ destination, ids: [large.id] })).toEqual([
    { id: large.id, status: "failed", reason: "too-large" },
  ]);
  expect(write).not.toHaveBeenCalled();
});

it("keeps the Codex thread identity and visible completed items after a rollback", async () => {
  const { root, codex } = await fixture();
  const old = (await discoverChats("codex", codex)).chats[0]!;
  const replacement = join(
    codex,
    "archived_sessions",
    `rollout-2026-12-01T10-30-10-${old.externalId}_37827546-8b9b-4faa-8050-e67fb9919b16.jsonl`,
  );
  await rename(old.file, replacement);
  const event = (type: string, extra = {}) => ({ type: "event_msg", payload: { type, ...extra } });
  const item = (type: string, text: string, extra = {}) =>
    event("item_completed", {
      item: { type, content: [{ type: type === "UserMessage" ? "text" : "Text", text }], ...extra },
    });
  await writeFile(
    replacement,
    [
      { type: "session_meta", payload: { id: old.externalId, cwd: root } },
      event("task_started"),
      event("user_message", { message: "Earlier legacy prompt" }),
      event("agent_message", { message: "Earlier legacy answer" }),
      event("task_started"),
      item("UserMessage", "Abandoned prompt"),
      item("AgentMessage", "Abandoned answer"),
      event("thread_rolled_back", { num_turns: 1 }),
      event("task_started"),
      {
        type: "response_item",
        payload: { type: "message", role: "user", content: [{ type: "input_text", text: "Raw prompt" }] },
      },
      item("UserMessage", "Current prompt"),
      {
        type: "response_item",
        payload: {
          type: "message",
          role: "assistant",
          content: [{ type: "output_text", text: "Raw answer" }],
        },
      },
      item("AgentMessage", "Unshown answer", { moderation: { moderated: true } }),
      item("AgentMessage", "Current displayed answer"),
    ]
      .map((line) => JSON.stringify(line))
      .join("\n"),
  );
  const chat = (await discoverChats("codex", codex)).chats[0]!;
  expect(chat.externalId).toBe(old.externalId);
  expect(await readChat(chat)).toEqual([
    { role: "user", text: "Earlier legacy prompt" },
    { role: "assistant", text: "Earlier legacy answer" },
    { role: "user", text: "Current prompt" },
    { role: "assistant", text: "Current displayed answer" },
  ]);
});

const claudeMessage = (
  role: "user" | "assistant",
  uuid: string,
  parentUuid: string | null,
  content: string,
) => ({ type: role, uuid, parentUuid, message: { role, content } });

// F9: a rewound Claude chat failed with no reason; it now imports the branch Claude Code resumes.
it.each([
  ["base", ["First prompt", "Rewound prompt", "Rewound reply"]],
  [null, ["Rewound prompt", "Rewound reply"]],
])("imports the surviving branch of a Claude rewind to %s", async (parent, texts) => {
  const { claude, claudePath } = await fixture();
  await writeFile(
    claudePath,
    [
      claudeMessage("user", "base", null, "First prompt"),
      claudeMessage("assistant", "branch", "base", "Earlier reply"),
      claudeMessage("user", "old", "branch", "Abandoned prompt"),
      claudeMessage("user", "new", parent, "Rewound prompt"),
      { type: "system", uuid: "note", parentUuid: "new", content: "Internal" },
      claudeMessage("assistant", "answer", "note", "Rewound reply"),
    ]
      .map((line) => JSON.stringify(line))
      .join("\n"),
  );
  const chat = (await discoverChats("claude", claude)).chats[0]!;
  expect((await readChat(chat)).map(({ text }) => text)).toEqual(texts);
});

// F9: the user learns why a chat could not be imported instead of a bare "Import failed".
it("says a chat is still being written or a rewound Claude chat has no complete branch", async () => {
  const { root, claude, codex, claudePath, codexPath } = await fixture();
  await writeFile(
    claudePath,
    [
      claudeMessage("user", "base", null, "First prompt"),
      claudeMessage("assistant", "branch", "base", "Earlier reply"),
      claudeMessage("user", "new", "base", "Rewound prompt"),
      claudeMessage("assistant", "answer", "lost", "Reply to a missing record"),
    ]
      .map((line) => JSON.stringify(line))
      .join("\n"),
  );
  const complete = JSON.stringify({ type: "event_msg", payload: { type: "user_message", message: "Hi" } });
  await writeFile(codexPath, `${complete}\n{"type":"event_msg","payload":{"type":"agent_mes`);
  const write = vi.fn(async () => true);
  const host = new ChatImports({
    roots: { claude, codex },
    recent: () => [{ id: "wb_01J71DG3SPFFJF38YNP2PD0M4A", name: "Fixture workbench", folder: root }],
    scrub: (text) => text,
    withWorkbench: async (_destination, task) => task(write),
  });
  const catalog = await host.list();
  const id = (source: string) => catalog.chats.find((chat) => chat.source === source)!.id;
  expect(
    await host.import({ destination: catalog.destinations[0]!.key, ids: [id("codex"), id("claude")] }),
  ).toEqual([
    { id: id("codex"), status: "failed", reason: "in-progress" },
    { id: id("claude"), status: "failed", reason: "rewound" },
  ]);
  // A damaged record before the end is not a chat in progress.
  await writeFile(codexPath, `{"type":\n${complete}`);
  const [result] = await host.import({ destination: catalog.destinations[0]!.key, ids: [id("codex")] });
  expect(result).toEqual({ id: id("codex"), status: "failed" });
  expect(write).not.toHaveBeenCalled();
});

it("creates the Codex session title from the surviving chat after the original prompt was rolled back", async () => {
  const { root, claude, codex, codexPath } = await fixture();
  await writeFile(
    codexPath,
    [
      { type: "user_message", message: "Discarded title" },
      { type: "agent_message", message: "Discarded answer" },
      { type: "thread_rolled_back", num_turns: 1 },
      { type: "user_message", message: "Current title" },
    ]
      .map((payload) => JSON.stringify({ type: "event_msg", payload }))
      .join("\n"),
  );
  const write = vi.fn(async () => true);
  const host = new ChatImports({
    roots: { claude, codex },
    recent: () => [{ id: "wb_01J71DG3SPFFJF38YNP2PD0M4A", name: "Fixture workbench", folder: root }],
    scrub: (text) => text,
    withWorkbench: async (_destination, task) => task(write),
  });
  const catalog = await host.list();
  const chat = catalog.chats.find(({ source }) => source === "codex")!;
  await host.import({ ids: [chat.id], destination: catalog.destinations[0]!.key });
  expect(write).toHaveBeenCalledExactlyOnceWith(expect.any(String), "Current title", [
    { role: "user", text: "Current title" },
  ]);
});

it("shortens a long first prompt to a title at a word, with an ellipsis (B10)", async () => {
  const { root, claude, codex, codexPath } = await fixture();
  const prompt = "Please check the boot log of the bench controller and explain why the watchdog resets";
  await writeFile(
    codexPath,
    JSON.stringify({ type: "event_msg", payload: { type: "user_message", message: prompt } }),
  );
  const write = vi.fn(async () => true);
  const host = new ChatImports({
    roots: { claude, codex },
    recent: () => [{ id: "wb_01J71DG3SPFFJF38YNP2PD0M4A", name: "Fixture workbench", folder: root }],
    scrub: (text) => text,
    withWorkbench: async (_destination, task) => task(write),
  });
  const catalog = await host.list();
  const chat = catalog.chats.find(({ source }) => source === "codex")!;
  await host.import({ ids: [chat.id], destination: catalog.destinations[0]!.key });
  expect(write).toHaveBeenCalledExactlyOnceWith(
    expect.any(String),
    "Please check the boot log of the bench controller and…",
    [{ role: "user", text: prompt }],
  );
});

it("imports a chat whose text holds U+2028 or U+2029, which JSON leaves unescaped (G4)", async () => {
  const { claude, claudePath } = await fixture();
  const text = "Line one line two end";
  await writeFile(
    claudePath,
    [
      { type: "user", message: { role: "user", content: "Separators" } },
      { type: "assistant", message: { role: "assistant", content: [{ type: "text", text }] } },
    ]
      .map((line) => JSON.stringify(line))
      .join("\r\n"),
  );
  const local = await discoverChats("claude", claude);
  expect(await readChat(local.chats[0]!)).toEqual([
    { role: "user", text: "Separators" },
    { role: "assistant", text },
  ]);
});

it("splits JSON Lines only at LF, across chunk and multi-byte character boundaries", async () => {
  const bytes = Buffer.from('{"a":"ă b"}\r\n{"c":1}\n\n{"d":2}', "utf8");
  async function* chunks() {
    for (let index = 0; index < bytes.length; index += 3) yield bytes.subarray(index, index + 3);
  }
  const lines: string[] = [];
  for await (const line of jsonLines(chunks())) lines.push(line);
  expect(lines).toEqual(['{"a":"ă b"}', '{"c":1}', "", '{"d":2}']);
});
