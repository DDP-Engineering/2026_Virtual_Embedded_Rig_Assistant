import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { sessionTitle } from "@vera/core";
import { sessionExportSchema, veraError, veraErrorSchema } from "@vera/shared";
import { exportDestination } from "./artifacts.js";
import { local } from "./terminal-export.js";

const maxBytes = 8 * 1024 * 1024;

/** Check the selected file on both reads, including the opened identity. No links, devices or profile files. */
async function readSource(path: string, root: string, profile: string) {
  if (!local(path) || !path.toLowerCase().endsWith(".json")) throw veraError("DENIED");
  const target = exportDestination(root, path);
  const within = relative(await realpath(profile), target);
  if (
    !local(target) ||
    relative(resolve(path), target) ||
    target.split(sep).some((part) => part.toLowerCase() === ".vera") ||
    (!isAbsolute(within) && within !== ".." && !within.startsWith(".." + sep))
  )
    throw veraError("DENIED");
  const stat = await lstat(target);
  if (!stat.isFile() || stat.nlink !== 1) throw veraError("DENIED");
  if (stat.size > maxBytes || !stat.size) throw veraError("INVALID");
  const handle = await open(target, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
  try {
    const current = await handle.stat();
    if (
      stat.dev !== current.dev ||
      stat.ino !== current.ino ||
      stat.size !== current.size ||
      !current.isFile()
    )
      throw veraError("CONFLICT");
    const bytes = Buffer.alloc(stat.size + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset !== stat.size) throw veraError("CONFLICT");
    return bytes.subarray(0, offset);
  } finally {
    await handle.close();
  }
}

/** Only delivered chat text is eligible. Attachment paths, operations and settings never leave the parser. */
export async function readTranscript(
  path: string,
  root: string,
  profile: string,
  scrub: (text: string) => string,
  expected?: string,
) {
  try {
    if (scrub(path) !== path) throw veraError("DENIED");
    const bytes = await readSource(path, root, profile);
    const digest = createHash("sha256").update(bytes).digest("hex");
    if (expected !== undefined && expected !== digest) throw veraError("CONFLICT");
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!Array.isArray(value?.events) || value.events.length > 20000) throw veraError("INVALID");
    const source = sessionExportSchema.parse(value);
    const messages: { role: "user" | "assistant"; text: string }[] = [];
    const queued = new Map<string, string>();
    const add = (role: "user" | "assistant", text: string) => {
      if (text.trim()) messages.push({ role, text: scrub(text) });
    };
    for (const { event } of source.events) {
      switch (event.type) {
        case "message.user":
          add("user", event.text);
          break;
        case "message.done":
          add("assistant", event.text);
          break;
        case "message.queued":
          queued.set(event.messageId, event.text);
          break;
        case "message.withdrawn":
        case "message.delivered":
          for (const id of event.messageIds) {
            if (event.type === "message.delivered") add("user", queued.get(id) ?? "");
            queued.delete(id);
          }
          break;
      }
    }
    if (!messages.length) throw veraError("INVALID");
    return { digest, title: sessionTitle(scrub(source.session.title)), messages };
  } catch (error) {
    throw veraErrorSchema.safeParse(error).data ?? veraError("INVALID");
  }
}
