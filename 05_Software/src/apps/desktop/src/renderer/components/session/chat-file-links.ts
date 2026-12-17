import { chatHtmlReport, normalizeChatFilePath, opensExternally } from "@vera/shared";

type Node = {
  type: string;
  value?: string;
  url?: string;
  identifier?: string;
  children?: Node[];
  data?: { hName: string; hProperties: Record<string, string> };
};

function linkedPath(url: string): string | undefined {
  const fileUrl = /^file:\/\/\/(?![\\/])/i.test(url);
  if (!fileUrl && /^file:/i.test(url)) return undefined;
  try {
    let path = decodeURIComponent((fileUrl ? url.slice(7) : url).split(/[?#]/)[0] ?? "");
    if (fileUrl && /^\/[a-z]:[\\/]/i.test(path)) path = path.slice(1);
    return normalizeChatFilePath(path);
  } catch {
    return undefined;
  }
}

const fileSuffix = /\.[\p{L}\p{N}]{1,16}$/u;
const prosePath =
  /(?<![\p{L}\p{N}_:/\\.-])(?:(?:[A-Za-z]:[\\/]|\/(?!\/)|\.[\\/]|[\p{L}\p{N}_.-]+[\\/])[^\s<>"'()[\]{}|\x60]+|[\p{L}\p{N}_.-]+\.[\p{L}\p{N}_.-]+(?![\p{L}\p{N}_.\\/-]))/gu;

function fileNode(path: string, children: Node[]): Node {
  return { type: "chatFile", data: { hName: "vera-chat-file", hProperties: { dataPath: path } }, children };
}

function proseLinks(text: string): Node[] {
  const pieces: Node[] = [];
  let end = 0;
  for (const match of text.matchAll(prosePath)) {
    const literal = match[0].replace(/[.,;:!?]+$/, "");
    const path = fileSuffix.test(literal) ? normalizeChatFilePath(literal) : undefined;
    if (!path || (!path.includes("/") && !opensExternally(path) && !chatHtmlReport(path))) continue;
    if (end < match.index) pieces.push({ type: "text", value: text.slice(end, match.index) });
    pieces.push(fileNode(path, [{ type: "text", value: literal }]));
    end = match.index + literal.length;
  }
  if (end < text.length) pieces.push({ type: "text", value: text.slice(end) });
  return pieces;
}

/** Replaces local Markdown destinations and file tokens without navigating to a file URL. */
export function remarkChatFileLinks() {
  return (tree: Node) => {
    const definitions = new Map<string, string>();
    for (const node of tree.children ?? []) {
      if (node.type === "definition" && node.identifier && node.url && !definitions.has(node.identifier))
        definitions.set(node.identifier, node.url);
    }
    const walk = (node: Node) => {
      if (!node.children) return;
      node.children = node.children.flatMap((child): Node[] => {
        if (child.type === "link" || child.type === "linkReference") {
          const href = child.url ?? definitions.get(child.identifier ?? "");
          const path = href && linkedPath(href);
          return path ? [fileNode(path, child.children ?? [])] : [child];
        }
        if (child.type === "inlineCode") {
          const value = child.value ?? "";
          const path = fileSuffix.test(value) && normalizeChatFilePath(value);
          return path ? [fileNode(path, [child])] : [child];
        }
        if (child.type === "text" && child.value) return proseLinks(child.value);
        walk(child);
        return [child];
      });
    };
    walk(tree);
  };
}
