// REQ-FUNC-7cd31fe3
import { type HelpLanguage, helpLanguageSchema } from "./help.js";
import { pluginIdSchema } from "./plugins.js";
export interface LineRef {
  path: string;
  start: number;
  end: number;
}
function valid(value: LineRef): boolean {
  return (
    !!value.path &&
    !/[\0\r\n\u2028\u2029\\]/.test(value.path) &&
    !/^(?:[A-Z]:|artifact:|capture:|help:)/i.test(value.path) &&
    !value.path.startsWith("/") &&
    !value.path.split("/").some((segment) => segment === ".." || segment === "." || !segment) &&
    Number.isSafeInteger(value.start) &&
    Number.isSafeInteger(value.end) &&
    value.start >= 1 &&
    value.end >= value.start
  );
}
export function formatLineRef(value: LineRef): string {
  if (!valid(value)) throw Error("Invalid line reference.");
  return `${value.path}#L${value.start}-L${value.end}`;
}
export function parseLineRef(text: string): LineRef | undefined {
  const match = /^(.*)#L([1-9]\d*)-L([1-9]\d*)$/.exec(text);
  if (!match || match[0] !== text) return undefined;
  const value = { path: match[1] ?? "", start: Number(match[2]), end: Number(match[3]) };
  return valid(value) ? value : undefined;
}
/**
 * The canonical form of a reference as a model writes it in a reply: one cited line, `file.c#L17`, is the
 * range `file.c#L17-L17`. Tools issue only ranges, so a model shortens a one-line range by itself.
 */
export function canonicalCitationRef(text: string): string {
  const match = /^(.*)#L([1-9]\d*)$/.exec(text);
  return match ? `${match[1]}#L${match[2]}-L${match[2]}` : text;
}

/** Portable ordinary file name for the application-managed artifact namespace. */
export function validArtifactName(name: string): boolean {
  return (
    /^[A-Za-z0-9._-]{1,100}$/.exec(name)?.[0] === name &&
    name !== "." &&
    name !== ".." &&
    !name.endsWith(".") &&
    !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)
  );
}
const plainLetters: Record<string, string> = {
  ß: "ss",
  æ: "ae",
  Æ: "AE",
  œ: "oe",
  Œ: "OE",
  ø: "o",
  Ø: "O",
  ł: "l",
  Ł: "L",
  đ: "d",
  Đ: "D",
};
/**
 * The portable name an artifact is saved under when the name asked for only needs its accents removed
 * and its spaces, punctuation or folder separators replaced. A refused name costs the model the whole
 * content again, so only a name that is not a file name at all returns nothing: an empty one, a device
 * name, a traversal or a drive, and one with no letter or digit left.
 */
/**
 * Text in the characters an artifact name is made of: accents removed, anything else a hyphen. A whole
 * name and a part of one typed to find it go through the same rule, so what was saved can be found.
 */
export function portableArtifactText(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .replace(/[ßæÆœŒøØłŁđĐ]/g, (letter) => plainLetters[letter] ?? letter)
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/-{2,}/g, "-");
}
export function portableArtifactName(name: string): string | undefined {
  if (validArtifactName(name)) return name;
  if (name.includes(":") || /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(name)) return undefined;
  let text = portableArtifactText(name)
    .replace(/-+\./g, ".")
    .replace(/\.-+/g, ".")
    .replace(/^-+/, "")
    .replace(/[-.]+$/, "");
  if (text.startsWith(".") && !name.startsWith(".")) return undefined;
  if (text.length > 100) {
    const dot = text.lastIndexOf(".");
    const extension = dot > 0 && text.length - dot <= 16 ? text.slice(dot) : "";
    text = `${text.slice(0, 100 - extension.length).replace(/[-.]+$/, "")}${extension}`;
  }
  return validArtifactName(text) ? text : undefined;
}
export function formatArtifactRef(name: string): string {
  if (!validArtifactName(name)) throw Error("Invalid artifact name.");
  return `artifact:${name}`;
}
export function parseArtifactRef(text: string): { name: string } | undefined {
  const name = text.startsWith("artifact:") ? text.slice(9) : "";
  return validArtifactName(name) ? { name } : undefined;
}

export type Reference =
  | { kind: "page"; path: string; page: number }
  | { kind: "page-range"; path: string; start: number; end: number }
  | { kind: "heading"; path: string; slug: string }
  | ({ kind: "lines" } & LineRef)
  | { kind: "artifact"; name: string }
  | { kind: "capture"; identity: string; frame: number }
  | { kind: "help"; page: string; language?: HelpLanguage }
  | { kind: "help"; plugin: string; language?: HelpLanguage };
const helpName = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** Help references name a page or a plugin, and optionally the language served. */
function parseHelpRef(text: string): Reference | undefined {
  const [target, code, ...rest] = text.slice(5).split("#lang=");
  if (!target || rest.length) return undefined;
  const language = code === undefined ? undefined : helpLanguageSchema.safeParse(code).data;
  if (code !== undefined && !language) return undefined;
  const localized = language ? { language } : {};
  if (target.startsWith("plugin/")) {
    const plugin = target.slice(7);
    return pluginIdSchema.safeParse(plugin).success ? { kind: "help", plugin, ...localized } : undefined;
  }
  return helpName.test(target) ? { kind: "help", page: target, ...localized } : undefined;
}

/** Pure syntax only; source/provenance/session bounds belong to core. */
export function parseRef(text: string): Reference | undefined {
  if (/[\r\n\u2028\u2029]/.test(text)) return undefined;
  if (text.startsWith("help:")) return parseHelpRef(text);
  if (text.startsWith("capture:")) {
    const [, identity, number] = /^capture:([a-f0-9]{64})#f=([1-9]\d{0,9})$/.exec(text) ?? [];
    const frame = Number(number);
    return identity && frame <= 4_294_967_295 ? { kind: "capture", identity, frame } : undefined;
  }
  const artifact = parseArtifactRef(text);
  if (artifact) return { kind: "artifact", ...artifact };
  const lines = parseLineRef(text);
  if (lines) return { kind: "lines", ...lines };
  const page = /^(.*)#p=([1-9]\d*)(?:-([1-9]\d*))?$/.exec(text);
  if (page) {
    const value = { path: page[1] ?? "", start: Number(page[2]), end: Number(page[3] ?? page[2]) };
    if (!valid(value)) return undefined;
    return page[3] ? { kind: "page-range", ...value } : { kind: "page", path: value.path, page: value.start };
  }
  // An empty slug names the untitled text before a document's first heading.
  const heading = /^(.*)#h=([\p{L}\p{N}_-]*)$/u.exec(text);
  if (heading && valid({ path: heading[1] ?? "", start: 1, end: 1 }))
    return { kind: "heading", path: heading[1] ?? "", slug: heading[2] ?? "" };
  return undefined;
}

export function formatRef(value: Reference): string {
  let ref: string;
  switch (value.kind) {
    case "artifact":
      return formatArtifactRef(value.name);
    case "capture":
      ref = `capture:${value.identity}#f=${value.frame}`;
      break;
    case "help":
      ref = "plugin" in value ? `help:plugin/${value.plugin}` : `help:${value.page}`;
      if (value.language) ref += `#lang=${value.language}`;
      break;
    case "lines":
      return formatLineRef(value);
    case "page":
      if (!valid({ path: value.path, start: value.page, end: value.page })) throw Error("Invalid reference.");
      ref = `${value.path}#p=${value.page}`;
      break;
    case "page-range":
      if (!valid(value)) throw Error("Invalid reference.");
      ref = `${value.path}#p=${value.start}-${value.end}`;
      break;
    case "heading":
      if (
        !valid({ path: value.path, start: 1, end: 1 }) ||
        /^[\p{L}\p{N}_-]*$/u.exec(value.slug)?.[0] !== value.slug
      )
        throw Error("Invalid reference.");
      ref = `${value.path}#h=${value.slug}`;
      break;
  }
  if (!parseRef(ref)) throw Error("Invalid reference.");
  return ref;
}

/** Compact chip label; retain the full reference in tooltip/accessibility. */
export function referenceLabel(ref: string): string {
  const value = parseRef(ref);
  if (!value) return ref;
  if (value.kind === "artifact") return value.name;
  if (value.kind === "capture") return String(value.frame);
  if (value.kind === "help") return "plugin" in value ? value.plugin : value.page;
  const file = value.path.split("/").at(-1) ?? value.path;
  switch (value.kind) {
    case "page":
      return `${file} p${value.page}`;
    case "page-range":
      return `${file} p${value.start}–${value.end}`;
    case "heading":
      return `${file} #${value.slug || "start"}`;
    case "lines":
      return `${file} L${value.start}${value.end === value.start ? "" : `–${value.end}`}`;
  }
}
