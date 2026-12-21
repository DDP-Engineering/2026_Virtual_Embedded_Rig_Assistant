import ignore, { type Ignore } from "ignore";

export const permanentIgnoreDirectories = [".vera", ".git", "node_modules"] as const;

export function createGitignoreRules(read: (folder: string) => string | undefined) {
  const levels = new Map<string, Ignore | null>();
  const level = (folder: string) => {
    let rules = levels.get(folder);
    if (rules === undefined) {
      const text = read(folder);
      rules = text === undefined ? null : ignore().add(text);
      levels.set(folder, rules);
    }
    return rules;
  };
  const decided = new Map<string, boolean>();
  return (path: string): boolean => {
    let result = decided.get(path);
    if (result !== undefined) return result;
    result = false;
    const parts = path.replace(/\/$/, "").split("/");
    for (let n = parts.length - 1; n >= 0; n--) {
      const rules = level(parts.slice(0, n).join("/"));
      if (!rules) continue;
      const { ignored, unignored } = rules.test(n ? path.split("/").slice(n).join("/") : path);
      if (ignored || unignored) {
        result = ignored;
        break;
      }
    }
    decided.set(path, result);
    return result;
  };
}

export function createIgnoreRules(text = "", gitignored?: (path: string) => boolean) {
  const rules = ignore().add(text);
  return (path: string): boolean => {
    if (!path || path.startsWith("/") || path.includes("\\") || path.split("/").includes("..")) return true;
    const parts = path.replace(/\/$/, "").split("/");
    if (
      parts.some((segment) =>
        (permanentIgnoreDirectories as readonly string[]).includes(segment.toLowerCase()),
      )
    )
      return true;
    if (!gitignored) return rules.ignores(path);
    let git: typeof gitignored | undefined = gitignored;
    for (let n = 1; n <= parts.length; n++) {
      const step = n < parts.length ? `${parts.slice(0, n).join("/")}/` : path;
      const own = rules.test(step);
      if (own.ignored) return true;
      if (git?.(step)) {
        if (!own.unignored) return true;
        git = undefined;
      }
    }
    return false;
  };
}
