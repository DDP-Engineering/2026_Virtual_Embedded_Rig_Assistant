export const ATTACHMENT_LIMIT = 20;

export function addAttachment(list: readonly string[], path: string): readonly string[] {
  if (list.includes(path) || list.length >= ATTACHMENT_LIMIT) return list;
  return [...list, path];
}

export function mention(path: string): string {
  return /\s/.test(path) ? `@"${path}"` : `@${path}`;
}

export function withMentions(text: string, paths: readonly string[]): string {
  if (!paths.length) return text;
  const mentions = paths.map(mention).join(" ");
  return text.trim() ? `${text.trimEnd()}\n${mentions}` : mentions;
}
