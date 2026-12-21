import { lstat, readFile, realpath } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { createIgnoreRules } from "./ignore.js";

export interface GuardedPath {
  absolute: string;
  relative: string;
  key: string;
}

export interface PathRootBinding {
  readonly lexical: string;
  readonly canonical: string;
}

const sessionAttachmentLocation = (relative: string) =>
  relative === ".vera" || /^\.vera\/attachments(?:\/ses_[0-9A-HJKMNP-TV-Z]{26}(?:\/[^/]+)?)?$/.test(relative);

export const runLogLocation = (relative: string) => /^\.vera\/runs\/[A-Za-z0-9_-]+\.log$/.test(relative);
export const downloadLocation = (relative: string) =>
  /^\.vera\/downloads\/[A-Za-z0-9_-]+\/[^/]+$/.test(relative);

const pathIdentity = (path: string) => (process.platform === "win32" ? path.toLowerCase() : path);

async function canonicalPath(path: string) {
  let ancestor = path;
  const tail: string[] = [];
  for (;;) {
    try {
      await lstat(ancestor);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      const parent = dirname(ancestor);
      if (parent === ancestor) throw error;
      tail.unshift(relative(parent, ancestor));
      ancestor = parent;
    }
  }
  return { canonical: join(await realpath(ancestor), ...tail), exists: tail.length === 0 };
}

export class ApplicationDataAccessError extends Error {
  constructor() {
    super("Agent access to VERA application data is refused in every permission mode.");
  }
}

export class IgnoredPathError extends Error {
  constructor() {
    super("Path is ignored by the workbench.");
  }
}

export const windowsNameAlias = (part: string) =>
  /[ .]$/.test(part) || /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])\s*(\.|$)/i.test(part);

function assertWindowsName(part: string): void {
  if (/[<>"|?*]/.test(part))
    throw Error(`The name "${part}" contains characters Windows does not allow in file names: < > : " | ? *`);
}

export function validateRelativePath(path: string): string {
  const slash = path.replaceAll("\\", "/");
  const windows = process.platform === "win32";
  if (
    !path ||
    slash.startsWith("/") ||
    isAbsolute(path) ||
    /^[A-Za-z]:/.test(slash) ||
    (windows ? /[\0:]/ : /\0/).test(path)
  )
    throw Error("Use a workbench-relative path.");
  for (const part of slash.split("/")) {
    if (part === "." || part === "..") continue;
    if (windows && windowsNameAlias(part))
      throw Error("Device names and ambiguous Windows paths are unavailable.");
  }
  return slash;
}

export class PathGuard {
  private constructor(
    readonly root: string,
    private readonly ignored: (path: string) => boolean,
    readonly scope: "workbench" | "filesystem" = "workbench",
    private readonly authorize?: () => void,
    private readonly excludedRoots: readonly string[] = [],
    readonly additionalRoots: readonly PathRootBinding[] = [],
    private readonly allowSessionAttachments = false,
    private readonly refuseLinks = false,
    private readonly allowRunLogs = false,
  ) {}

  static async create(
    root: string,
    policyRoot = root,
    scope: "workbench" | "filesystem" = "workbench",
    authorize?: () => void,
    excludedRoots: readonly string[] = [],
    additionalRoots: readonly (string | PathRootBinding)[] = [],
    options: { allowSessionAttachments?: boolean; refuseLinks?: boolean; allowRunLogs?: boolean } = {},
  ): Promise<PathGuard> {
    if (!isAbsolute(root)) throw Error("Workbench root must be absolute.");
    const canonical = await realpath(root);
    if (!(await lstat(canonical)).isDirectory()) throw Error("Workbench root must be a directory.");
    const excluded = [pathIdentity(join(canonical, ".vera", "captures"))];
    for (const root of excludedRoots) {
      if (!isAbsolute(root)) throw Error("Application data root must be absolute.");
      excluded.push(pathIdentity(resolve(root)), pathIdentity((await canonicalPath(root)).canonical));
    }
    if (scope === "filesystem") return new PathGuard(canonical, () => false, scope, authorize, excluded);
    let text = "";
    const metadata = join(await realpath(policyRoot), ".vera");
    const ignorePath = join(metadata, ".veraignore");
    try {
      const directory = await lstat(metadata);
      if (!directory.isDirectory() || directory.isSymbolicLink())
        throw Error("Redirected VERA metadata is unavailable.");
      const info = await lstat(ignorePath);
      if (!info.isFile() || info.isSymbolicLink())
        throw Error("Redirected .vera/.veraignore is unavailable.");
      if (pathIdentity(await realpath(ignorePath)) !== pathIdentity(ignorePath))
        throw Error("Redirected .vera/.veraignore is unavailable.");
      text = await readFile(ignorePath, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    const additional: PathRootBinding[] = [];
    for (const binding of additionalRoots) {
      const path = typeof binding === "string" ? binding : binding.lexical;
      if (!isAbsolute(path)) throw Error("Additional folder must be absolute.");
      try {
        const target = await realpath(path);
        if (typeof binding !== "string" && pathIdentity(target) !== pathIdentity(binding.canonical))
          throw Error("Additional folder changed since authorization. Retry.");
        if (!(await lstat(target)).isDirectory()) continue;
        additional.push({ lexical: resolve(path), canonical: target });
      } catch (error) {
        if (!["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
      }
    }
    authorize?.();
    return new PathGuard(
      canonical,
      createIgnoreRules(text),
      scope,
      authorize,
      excluded,
      additional,
      options.allowSessionAttachments,
      options.refuseLinks,
      options.allowRunLogs,
    );
  }

  private contains(root: string, path: string): boolean {
    const rel = relative(pathIdentity(root), pathIdentity(path));
    return rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
  }

  private confined(path: string): string {
    const rel = relative(pathIdentity(this.root), pathIdentity(path));
    if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
      if (
        this.scope === "filesystem" ||
        this.additionalRoots.some((root) => this.contains(root.canonical, path))
      )
        return path.split(sep).join("/");
      throw Error("Path leaves the workbench.");
    }
    return relative(this.root, path).split(sep).join("/");
  }

  private exclude(path: string): void {
    for (const root of this.excludedRoots) {
      const rel = relative(root, pathIdentity(path));
      if (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
        throw new ApplicationDataAccessError();
    }
  }

  async assertNotExcluded(path: string): Promise<void> {
    if (!this.excludedRoots.length) return;
    const lexical = resolve(this.root, path);
    this.exclude(lexical);
    this.exclude((await canonicalPath(lexical)).canonical);
  }

  private allowed(path: string): void {
    if (this.allowSessionAttachments && sessionAttachmentLocation(path)) return;
    if (this.allowRunLogs && (runLogLocation(path) || downloadLocation(path))) return;
    if (path && (this.ignored(path) || this.ignored(`${path}/`))) throw new IgnoredPathError();
  }

  assertAuthorized(): void {
    this.authorize?.();
  }

  async resolve(quoted: string): Promise<GuardedPath> {
    this.authorize?.();
    const given =
      process.platform === "win32" && quoted.length > 2 && quoted.startsWith('"') && quoted.endsWith('"')
        ? quoted.slice(1, -1)
        : quoted;
    const path =
      this.scope !== "filesystem" &&
      !this.additionalRoots.length &&
      isAbsolute(given) &&
      this.contains(this.root, resolve(given))
        ? relative(this.root, resolve(given)).split(sep).join("/") || "."
        : given;
    if (this.scope === "filesystem" || this.additionalRoots.length) {
      if (!path || /[\0\r\n]/.test(path)) throw Error("Use an ordinary filesystem path.");
      if (process.platform === "win32") {
        const slash = path.replaceAll("\\", "/");
        if (
          /^\/\/[?.]\//.test(slash) ||
          /^[A-Za-z]:(?:$|[^/])/.test(slash) ||
          slash.replace(/^[A-Za-z]:\//, "").includes(":")
        )
          throw Error(
            "Use an ordinary absolute or relative filesystem path, without device or stream syntax.",
          );
        for (const segment of slash.replace(/^[A-Za-z]:\//, "").split("/")) {
          if (segment === "." || segment === "..") continue;
          if (windowsNameAlias(segment))
            throw Error("Device names and ambiguous Windows paths are unavailable.");
        }
      }
    }
    const lexical = resolve(
      this.root,
      this.scope === "filesystem" || (this.additionalRoots.length && isAbsolute(path))
        ? path
        : validateRelativePath(path),
    );
    if (process.platform === "win32")
      for (const segment of path.replaceAll("\\", "/").split("/")) assertWindowsName(segment);
    const binding =
      this.scope === "filesystem"
        ? undefined
        : [{ lexical: this.root, canonical: this.root }, ...this.additionalRoots]
            .filter(
              (root) =>
                (isAbsolute(path) || root.canonical === this.root) &&
                (this.contains(root.lexical, lexical) || this.contains(root.canonical, lexical)),
            )
            .sort(
              (a, b) =>
                Math.max(b.lexical.length, b.canonical.length) -
                Math.max(a.lexical.length, a.canonical.length),
            )[0];
    if (this.scope !== "filesystem" && (!binding || (!isAbsolute(path) && binding.canonical !== this.root)))
      throw Error("Path leaves the workbench and additional folders.");
    this.exclude(lexical);
    if (this.contains(this.root, lexical)) this.allowed(relative(this.root, lexical).split(sep).join("/"));
    if (binding)
      this.allowed(
        relative(this.contains(binding.lexical, lexical) ? binding.lexical : binding.canonical, lexical)
          .split(sep)
          .join("/"),
      );
    else this.allowed(this.confined(lexical));
    const { canonical, exists } = await canonicalPath(lexical);
    if (this.refuseLinks && pathIdentity(lexical) !== pathIdentity(canonical))
      throw Error("Use a path without symbolic links or junctions.");
    if (
      this.allowSessionAttachments &&
      pathIdentity(lexical) !== pathIdentity(canonical) &&
      [lexical, canonical].some((target) =>
        sessionAttachmentLocation(relative(this.root, target).split(sep).join("/")),
      )
    )
      throw Error("Managed image attachment paths may not be redirected.");
    if (
      this.allowRunLogs &&
      pathIdentity(lexical) !== pathIdentity(canonical) &&
      [lexical, canonical].some((target) => runLogLocation(relative(this.root, target).split(sep).join("/")))
    )
      throw Error("Managed program log paths may not be redirected.");
    this.authorize?.();
    if ((this.scope === "filesystem" || this.additionalRoots.length) && exists) {
      const info = await lstat(canonical);
      if (!info.isFile() && !info.isDirectory())
        throw Error("Choose an ordinary file or directory, not a device or special file.");
    }
    this.exclude(canonical);
    if (this.contains(this.root, canonical))
      this.allowed(relative(this.root, canonical).split(sep).join("/"));
    if (binding && !this.contains(binding.canonical, canonical))
      throw Error("Path leaves its granted folder.");
    const rel = this.confined(canonical);
    this.allowed(binding ? relative(binding.canonical, canonical).split(sep).join("/") : rel);
    this.assertAuthorized();
    return {
      absolute: canonical,
      relative: rel || ".",
      key: pathIdentity(canonical),
    };
  }
}
