import { z } from "zod";
import { pluginIdSchema } from "./plugins.js";

export const helpLanguages = ["en", "ro", "de", "fr"] as const;
export const helpLanguageSchema = z.enum(helpLanguages);
export type HelpLanguage = z.infer<typeof helpLanguageSchema>;
export const helpPageNameSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/);
export const HELP_PAGE_BYTES = 256 * 1024;
export const helpListRequestSchema = z.strictObject({ language: helpLanguageSchema });
export const helpPageSummarySchema = z.strictObject({
  page: helpPageNameSchema,
  title: z.string().min(1).max(256),
  language: helpLanguageSchema,
  plugin: pluginIdSchema.optional(),
});
export const helpReadRequestSchema = z.union([
  z.strictObject({ page: helpPageNameSchema, language: helpLanguageSchema }),
  z.strictObject({ plugin: pluginIdSchema, language: helpLanguageSchema }),
]);
export const helpPageSchema = helpPageSummarySchema.extend({ content: z.string().max(HELP_PAGE_BYTES) });
export type HelpPageSummary = z.infer<typeof helpPageSummarySchema>;
export type HelpPage = z.infer<typeof helpPageSchema>;

export function helpTitle(content: string, fallback: string): string {
  const heading = /^#[ \t]+(.+?)[ \t#]*$/m.exec(content)?.[1]?.trim();
  return (heading || fallback).slice(0, 256);
}

export function helpLinks(content: string): string[] {
  return [...content.matchAll(/\]\(([a-z0-9][a-z0-9-]{0,63})\.md(?:#[^)\s]*)?\)/g)].map(
    (match) => match[1] ?? "",
  );
}

export function orderHelpPages(names: Iterable<string>, index: string): string[] {
  const present = new Set(names);
  return [...new Set(["index", ...helpLinks(index), ...[...present].sort()])].filter((name) =>
    present.has(name),
  );
}
