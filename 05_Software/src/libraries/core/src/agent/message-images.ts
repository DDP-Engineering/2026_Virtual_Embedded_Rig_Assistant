import type { ImageContent, Message, UserMessage } from "@earendil-works/pi-ai";
import { messageImagesSchema } from "@vera/shared";

export type UserImageMessage = UserMessage & { images?: string[] };

export function imagePaths(message: Message): readonly string[] {
  if (message.role !== "user" || !("images" in message)) return [];
  const parsed = messageImagesSchema.safeParse(message.images);
  return parsed.success ? parsed.data : [];
}

export function imageRequestMessage(
  message: UserMessage,
  paths: readonly string[],
  images?: readonly (ImageContent | undefined)[],
): UserMessage {
  const labels = paths.map(
    (path, index) =>
      `Image attachment: ${path}${!images ? " (not shown: this model cannot see images)" : !images[index] ? " (image unavailable)" : ""}`,
  );
  const { timestamp } = message;
  if (!images && typeof message.content === "string") {
    const text = [message.content, ...labels];
    return { role: "user", timestamp, content: text.filter(Boolean).join("\n") };
  }
  const content =
    typeof message.content === "string"
      ? message.content.trim()
        ? [{ type: "text" as const, text: message.content }]
        : []
      : [...message.content];
  for (const [index, label] of labels.entries()) {
    content.push({ type: "text", text: label });
    const image = images?.[index];
    if (image) content.push(image);
  }
  return { role: "user", timestamp, content };
}

/** The stored messages of a session as the runtime receives them. */
export function storedTranscript(rows: readonly { content_json: string }[]): Message[] {
  return rows.map((row) => {
    const message = JSON.parse(row.content_json) as Message;
    if (message.role === "user" && "imagesRejected" in message && message.imagesRejected === true)
      return imageRequestMessage(message, imagePaths(message));
    return message;
  });
}

export function compactedImageNote(path: string): string {
  return `[Image omitted during compaction: ${path}]`;
}
