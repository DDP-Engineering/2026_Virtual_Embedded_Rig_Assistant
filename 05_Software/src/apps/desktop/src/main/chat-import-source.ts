// REQ-FUNC-d574903d REQ-SEC-52ab6119 REQ-REL-4565527c
import { constants } from "node:fs";
import { lstat, open, opendir, realpath } from "node:fs/promises";
import { basename, isAbsolute, join, relative, sep } from "node:path";
import { StringDecoder } from "node:string_decoder";
import type { ChatImportEntry, ChatImportSource } from "@vera/shared";

const previewBytes = 96 * 1024;
const maxTranscriptBytes = 128 * 1024 * 1024;
const maxTextBytes = 4 * 1024 * 1024;
const maxMessages = 20_000;
const maxEntries = 12_000;
const maxChats = 500;
/** A chat past the import limits: a 128 MiB file, 4 MiB of text or 20,000 messages. */
export class ChatTooLargeError extends Error {
  constructor() {
    super("chat exceeds import limits");
    this.name = "ChatTooLargeError";
  }
}
/**
 * A chat the user can import later or not at all, with the reason to show: its last record is
 * still being written, or a rewound Claude chat whose surviving branch cannot be followed.
 */
export class ChatUnreadableError extends Error {
  constructor(readonly reason: "in-progress" | "rewound") {
    super(reason === "in-progress" ? "chat is still being written" : "branched Claude chat");
    this.name = "ChatUnreadableError";
  }
}
const uuidPattern = "[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}";
const claudeName = new RegExp(`^(${uuidPattern})\\.jsonl$`, "i");
const codexName = new RegExp(`^rollout-.+-(${uuidPattern})(?:_${uuidPattern})?\\.jsonl$`, "i");

type RecordObject = Record<string, unknown>;
type MessageRole = "user" | "assistant";
type Message = { role: MessageRole; text: string };
type Projected = Message & { priority: number };
export type SourceChat = Omit<ChatImportEntry, "id"> & {
  root: string;
  file: string;
  externalId: string;
  device: number;
  inode: number;
};
type DiscoveredChats = {
  availability: "ready" | "missing" | "unavailable";
  limited: boolean;
  chats: SourceChat[];
};

function object(value: unknown): RecordObject | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as RecordObject)
    : undefined;
}

function blocks(value: unknown, types: readonly string[]): string {
  if (typeof value === "string") return value.trim();
  if (!Array.isArray(value)) return "";
  return value
    .map(object)
    .flatMap((block) =>
      block && typeof block.type === "string" && types.includes(block.type) && typeof block.text === "string"
        ? [block.text]
        : [],
    )
    .join("\n")
    .trim();
}

function visibleUserText(text: string): string {
  return text.replace(/<(system-reminder|local-command-caveat)>[\s\S]*?<\/\1>/g, "").trim();
}

function projectMessage(source: ChatImportSource, record: RecordObject): Projected | undefined {
  if (source === "claude") {
    const data = object(record.message);
    const role = record.type;
    if (record.isMeta === true || record.isSidechain === true || data?.role !== role) return undefined;
    if (role !== "user" && role !== "assistant") return undefined;
    const text = blocks(data?.content, ["text"]);
    if (role === "user" && /^<(?:command-name|local-command-stdout)\b/.test(text)) return undefined;
    return { role, text: role === "user" ? visibleUserText(text) : text, priority: 1 };
  }

  const data = object(record.payload);
  if (!data) return undefined;
  if (record.type === "event_msg" && data.type === "item_completed") {
    const item = object(data.item);
    if (item?.type === "UserMessage")
      return { role: "user", text: blocks(item.content, ["text"]), priority: 3 };
    if (item?.type === "AgentMessage") {
      const text = object(item.moderation)?.moderated === true ? "" : blocks(item.content, ["Text"]);
      return { role: "assistant", text, priority: 3 };
    }
  }
  if (record.type === "event_msg" && (data.type === "user_message" || data.type === "agent_message")) {
    const role = data.type === "user_message" ? "user" : "assistant";
    const text = typeof data.message === "string" ? data.message.trim() : "";
    return { role, text, priority: role === "user" ? 2 : 1 };
  }
  if (record.type !== "response_item" || data.type !== "message") return undefined;
  const { role } = data;
  if (role !== "user" && role !== "assistant") return undefined;
  const text = blocks(data.content, role === "user" ? ["input_text"] : ["output_text", "text"]);
  if (role === "user" && /^(?:<environment_context>|# AGENTS\.md instructions)/.test(text)) return undefined;
  return { role, text, priority: role === "user" ? 1 : 2 };
}

const missing = (error: unknown) =>
  error instanceof Error && "code" in error && (error.code === "ENOENT" || error.code === "ENOTDIR");

function contained(root: string, file: string): boolean {
  const path = relative(root, file);
  return path !== "" && path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

/** Reads a pinned local transcript through a verified handle, within a byte limit. */
/**
 * The records of a JSON Lines file: only LF ends one, and a CR before it is dropped. readline also ended
 * a line at U+2028 and U+2029, which JSON writes unescaped inside strings, and so cut such a record in two.
 */
export async function* jsonLines(chunks: AsyncIterable<Buffer | string>): AsyncGenerator<string> {
  const decoder = new StringDecoder("utf8");
  const line = (text: string) => (text.endsWith("\r") ? text.slice(0, -1) : text);
  let rest = "";
  for await (const chunk of chunks) {
    rest += typeof chunk === "string" ? chunk : decoder.write(chunk);
    let start = 0;
    for (let end = rest.indexOf("\n"); end >= 0; end = rest.indexOf("\n", start)) {
      yield line(rest.slice(start, end));
      start = end + 1;
    }
    rest = rest.slice(start);
  }
  rest += decoder.end();
  if (rest) yield line(rest);
}

async function* lines(chat: SourceChat, preview: boolean): AsyncGenerator<string> {
  const resolved = await realpath(chat.file);
  if (!contained(chat.root, resolved) || relative(chat.file, resolved) !== "")
    throw new Error("redirected chat");
  const before = await lstat(resolved);
  if (!before.isFile() || before.dev !== chat.device || before.ino !== chat.inode)
    throw new Error("replaced chat");
  const flags = process.platform === "win32" ? 0 : constants.O_NOFOLLOW | constants.O_NONBLOCK;
  const handle = await open(resolved, constants.O_RDONLY | flags);
  try {
    const info = await handle.stat();
    const current = await lstat(resolved);
    if (
      !info.isFile() ||
      !current.isFile() ||
      info.dev !== chat.device ||
      info.ino !== chat.inode ||
      info.dev !== current.dev ||
      info.ino !== current.ino ||
      relative(resolved, await realpath(resolved)) !== ""
    ) {
      throw new Error("replaced chat");
    }
    if (!info.size) throw new Error("invalid chat size");
    if (!preview && info.size > maxTranscriptBytes) throw new ChatTooLargeError();
    const stream = handle.createReadStream({
      start: 0,
      end: Math.min(info.size, preview ? previewBytes : info.size) - 1,
      autoClose: false,
    });
    try {
      yield* jsonLines(stream);
    } finally {
      stream.destroy();
    }
  } finally {
    await handle.close();
  }
}

function titleText(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, 250);
}

async function describe(chat: SourceChat): Promise<void> {
  let title = "";
  let priority = 0;
  for await (const line of lines(chat, true)) {
    let record: RecordObject | undefined;
    try {
      record = object(JSON.parse(line));
    } catch {
      continue;
    }
    if (!record) continue;
    const meta = chat.source === "codex" && record.type === "session_meta" ? object(record.payload) : record;
    if (!chat.project && typeof meta?.cwd === "string") chat.project = meta.cwd.slice(0, 4096);
    if (record.type === "custom-title" && typeof record.customTitle === "string") {
      chat.title = titleText(record.customTitle);
      continue;
    }
    const message = projectMessage(chat.source, record);
    if (message?.role === "user" && message.text && message.priority > priority) {
      title = titleText(message.text);
      priority = message.priority;
    }
    const eventType = object(record.payload)?.type;
    if (
      chat.source === "codex" &&
      title &&
      record.type === "event_msg" &&
      (eventType === "task_started" || eventType === "turn_started")
    )
      break;
  }
  if (!chat.title) chat.title = title;
}

function chatId(source: ChatImportSource, name: string): string | undefined {
  return name.match(source === "claude" ? claudeName : codexName)?.[1]?.toLowerCase();
}

/** Lists local Claude projects or Codex session and archive trees without following directory links. */
export async function discoverChats(source: ChatImportSource, directory: string): Promise<DiscoveredChats> {
  let root: string;
  try {
    if (process.platform === "win32" && directory.startsWith("\\\\"))
      throw new Error("nonlocal source directory");
    root = await realpath(directory);
    if (process.platform === "win32" && root.startsWith("\\\\")) throw new Error("nonlocal source directory");
    if (!(await lstat(root)).isDirectory()) throw new Error("invalid source directory");
  } catch (error) {
    return { availability: missing(error) ? "missing" : "unavailable", chats: [], limited: false };
  }

  const chats: SourceChat[] = [];
  let seen = 0;
  let partial = false;
  async function visit(folder: string, depth: number): Promise<void> {
    if (seen >= maxEntries) return;
    try {
      if (relative(folder, await realpath(folder)) !== "") return;
      for await (const entry of await opendir(folder)) {
        if (++seen > maxEntries) break;
        if (entry.isSymbolicLink()) continue;
        const path = join(folder, entry.name);
        if (entry.isDirectory() && depth > 0) {
          if (source === "claude" || /^\d{2,4}$/.test(entry.name)) await visit(path, depth - 1);
        } else if (entry.isFile()) {
          const externalId = chatId(source, entry.name);
          if (!externalId) continue;
          const info = await lstat(path).catch(() => undefined);
          if (!info?.isFile() || !info.size) continue;
          chats.push({
            source,
            root,
            externalId,
            file: path,
            title: "",
            project: "",
            device: info.dev,
            inode: info.ino,
            size: info.size,
            modifiedAt: Math.max(0, Math.trunc(info.mtimeMs)),
          });
        }
      }
    } catch (error) {
      if (!missing(error)) throw error;
    }
  }

  try {
    if (source === "claude") await visit(root, 1);
    else if (basename(root) === "sessions") await visit(root, 3);
    else if (basename(root) === "archived_sessions") await visit(root, 0);
    else {
      await visit(join(root, "sessions"), 3);
      await visit(join(root, "archived_sessions"), 0);
    }
  } catch {
    if (!chats.length) return { availability: "unavailable", chats: [], limited: false };
    partial = true;
  }

  chats.sort((a, b) => b.modifiedAt - a.modifiedAt);
  const unique = new Map<string, SourceChat>();
  for (const chat of chats) {
    if (!unique.has(chat.externalId)) unique.set(chat.externalId, chat);
  }
  const page = [...unique.values()].slice(0, maxChats);
  for (let i = 0; i < page.length; i += 8) {
    await Promise.all(page.slice(i, i + 8).map((chat) => describe(chat).catch(() => undefined)));
  }
  return {
    availability: "ready",
    chats: page,
    limited: partial || unique.size > maxChats || seen >= maxEntries,
  };
}

/** Projects visible user and assistant messages, excluding internal events and tool payloads. */
export async function readChat(chat: SourceChat): Promise<Message[]> {
  const projection: Message[] = [];
  const pending: Projected[] = [];
  const claudeAncestors = new Map<string, number>();
  // Every linked Claude record, so a rewound chat can be read along the branch that survived.
  const claudeRecords = new Map<string, { parent: unknown; message: Message | undefined }>();
  let claudeLeaf: string | undefined;
  let claudeRewound = false;
  let claudeUnlinked = false;
  let candidates = 0;
  let textBytes = 0;
  let claudeVisible = 0;
  let unfinished = false;

  function flush() {
    const priorities: Record<MessageRole, number> = { user: 0, assistant: 0 };
    for (const { role, priority } of pending) priorities[role] = Math.max(priorities[role], priority);
    for (const { role, text, priority } of pending) {
      if (priority === priorities[role]) projection.push({ role, text });
    }
    pending.length = 0;
  }

  for await (const line of lines(chat, false)) {
    if (!line.trim()) continue;
    // Only the last record may be cut off: the source tool is still appending to the chat.
    if (unfinished) throw new Error("invalid chat record");
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      unfinished = true;
      continue;
    }
    const record = object(parsed);
    if (!record) throw new Error("invalid chat record");
    const message = projectMessage(chat.source, record);
    if (chat.source === "codex") {
      const data = object(record.payload);
      if (
        record.type === "session_meta" &&
        typeof data?.id === "string" &&
        data.id.toLowerCase() !== chat.externalId
      )
        throw new Error("mismatched Codex thread identity");
      if (record.type === "event_msg") {
        if (data?.type === "task_started" || data?.type === "turn_started") flush();
        if (data?.type === "thread_rolled_back") {
          flush();
          const count = data.num_turns;
          if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0)
            throw new Error("invalid Codex rollback");
          let remaining = count;
          while (remaining > 0 && projection.length) {
            if (projection.pop()?.role === "user") remaining--;
          }
        }
      }
    } else if (typeof record.uuid === "string" && record.isSidechain !== true) {
      const parent = record.logicalParentUuid ?? record.parentUuid;
      const ancestor = typeof parent === "string" ? claudeAncestors.get(parent) : undefined;
      const rewound =
        parent === null ? claudeVisible > 0 : ancestor !== undefined && ancestor < claudeVisible;
      if (message?.role === "user" && message.text && rewound) claudeRewound = true;
      claudeAncestors.set(record.uuid, claudeVisible + (message?.text ? 1 : 0));
      claudeRecords.set(record.uuid, {
        parent,
        message: message?.text ? { role: message.role, text: message.text } : undefined,
      });
      claudeLeaf = record.uuid;
    } else if (chat.source === "claude" && message?.text) claudeUnlinked = true;
    if (!message) continue;
    if (chat.source === "claude" && message.text) claudeVisible++;
    textBytes += Buffer.byteLength(message.text);
    if (textBytes > maxTextBytes || ++candidates > maxMessages) throw new ChatTooLargeError();
    pending.push(message);
  }
  if (unfinished) throw new ChatUnreadableError("in-progress");
  flush();
  const messages = claudeRewound
    ? survivingClaudeBranch(claudeRecords, claudeLeaf, claudeUnlinked)
    : projection.filter(({ text }) => text);
  if (!messages.length) throw new Error("empty chat");
  return messages;
}

/**
 * Claude Code appends a rewound conversation as a new branch whose first record points back to the
 * message it was rewound to. The chat shown on resume is the chain from the last record to its root.
 */
function survivingClaudeBranch(
  records: ReadonlyMap<string, { parent: unknown; message: Message | undefined }>,
  leaf: string | undefined,
  unlinked: boolean,
): Message[] {
  // A visible message outside the chain, or a chain with a missing or repeated link, has no
  // single surviving branch to import.
  if (unlinked || !leaf) throw new ChatUnreadableError("rewound");
  const branch: Message[] = [];
  const visited = new Set<string>();
  let id: unknown = leaf;
  while (typeof id === "string") {
    const record = records.get(id);
    if (!record || visited.has(id)) throw new ChatUnreadableError("rewound");
    visited.add(id);
    if (record.message) branch.push(record.message);
    id = record.parent;
  }
  if (id !== null && id !== undefined) throw new ChatUnreadableError("rewound");
  return branch.reverse();
}
