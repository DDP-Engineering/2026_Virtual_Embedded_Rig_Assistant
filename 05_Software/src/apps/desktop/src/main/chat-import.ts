// REQ-UX-b429f75e REQ-FUNC-d574903d REQ-FUNC-f2e13325 REQ-DATA-9d9c02ca REQ-REL-4565527c REQ-SEC-52ab6119
import { createHash, randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { sessionTitle } from "@vera/core";
import {
  type ChatImportCatalog,
  type ChatImportRequest,
  type ChatImportResult,
  type ChatImportSource,
  type Settings,
  veraError,
} from "@vera/shared";
import {
  ChatTooLargeError,
  ChatUnreadableError,
  discoverChats,
  readChat,
  type SourceChat,
} from "./chat-import-source.js";

type Destination = Pick<Settings["recentWorkbenches"][number], "id" | "name" | "folder">;
type WriteChat = (
  key: string,
  title: string,
  messages: Awaited<ReturnType<typeof readChat>>,
) => Promise<boolean>;
const sources = ["claude", "codex"] as const;
const digest = (...parts: string[]) => createHash("sha256").update(JSON.stringify(parts)).digest("hex");
const destinationKey = ({ id, folder }: Destination) => digest(id, folder);

/** Local history roots follow the source tools' profile environment variables. */
export function chatImportRoots(home = homedir(), env = process.env): Record<ChatImportSource, string> {
  const root = (override: string | undefined, defaultName: string) =>
    override && isAbsolute(override) ? override : join(home, defaultName);
  return {
    claude: join(root(env.CLAUDE_CONFIG_DIR, ".claude"), "projects"),
    codex: root(env.CODEX_HOME, ".codex"),
  };
}

/** Owns the current discovery handles and writes confirmed batches through the chosen workbench. */
export class ChatImports {
  private files = new Map<string, SourceChat>();
  private generation = 0;
  private readonly overrides: Partial<Record<ChatImportSource, string>> = {};

  constructor(
    private readonly host: {
      roots: Record<ChatImportSource, string>;
      recent: () => readonly Destination[];
      scrub: (text: string) => string;
      withWorkbench: <T>(destination: Destination, task: (write: WriteChat) => Promise<T>) => Promise<T>;
    },
  ) {}

  async list(override?: { source: ChatImportSource; folder: string }): Promise<ChatImportCatalog> {
    const generation = ++this.generation;
    if (override) this.overrides[override.source] = override.folder;
    const discovered = await Promise.all(
      sources.map(async (source) => ({
        source,
        ...(await discoverChats(source, this.overrides[source] ?? this.host.roots[source])),
      })),
    );
    if (this.generation !== generation) throw veraError("CONFLICT");
    this.files = new Map(discovered.flatMap(({ chats }) => chats.map((chat) => [randomUUID(), chat])));
    const scrub = this.host.scrub;
    return {
      sources: discovered.map(({ source, availability, limited }) => ({ source, availability, limited })),
      chats: [...this.files]
        .map(([id, chat]) => ({
          id,
          source: chat.source,
          title: scrub(chat.title).slice(0, 250),
          project: scrub(chat.project).slice(0, 4096),
          modifiedAt: chat.modifiedAt,
          size: chat.size,
        }))
        .sort((a, b) => b.modifiedAt - a.modifiedAt),
      destinations: this.host.recent().map((entry) => ({
        key: destinationKey(entry),
        name: scrub(entry.name),
        folder: scrub(entry.folder),
      })),
    };
  }

  async import(request: ChatImportRequest): Promise<ChatImportResult> {
    const destination = this.host.recent().find((entry) => destinationKey(entry) === request.destination);
    if (!destination) throw veraError("NOT_FOUND");
    const selected = [...new Set(request.ids)].map((id) => ({ id, chat: this.files.get(id) }));
    return this.host.withWorkbench(destination, async (write) => {
      const results: ChatImportResult = [];
      for (const { id, chat } of selected) {
        if (!chat) {
          results.push({ id, status: "failed" });
          continue;
        }
        try {
          const messages = await readChat(chat);
          const prompt = sessionTitle(messages.find(({ role }) => role === "user")?.text ?? "");
          const title = chat.source === "claude" ? chat.title || prompt : prompt;
          const imported = await write(digest(chat.source, chat.externalId), title, messages);
          results.push({ id, status: imported ? "imported" : "duplicate" });
        } catch (error) {
          results.push(
            error instanceof ChatTooLargeError
              ? { id, status: "failed", reason: "too-large" }
              : error instanceof ChatUnreadableError
                ? { id, status: "failed", reason: error.reason }
                : { id, status: "failed" },
          );
        }
      }
      return results;
    });
  }
}
