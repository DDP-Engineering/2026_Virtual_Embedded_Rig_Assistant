import { lstat, realpath } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { PathGuard } from "@vera/core";
import {
  absoluteChatFilePath,
  chatHtmlReport,
  type HelpLanguage,
  normalizeChatFilePath,
  opensExternally,
  veraError,
  veraErrorSchema,
} from "@vera/shared";

type Scope = { root: string; grants: readonly string[] };

const browserLabels = {
  en: ["Cancel", "Open in browser"],
  ro: ["Anulează", "Deschide în browser"],
  de: ["Abbrechen", "Im Browser öffnen"],
  fr: ["Annuler", "Ouvrir dans le navigateur"],
} as const;

/**
 * Supplies the resolved path for an explicit Open action (REQ-UX-5c3a76db). The user activated the
 * link to open the report, so Enter opens it; Escape and closing the dialog still cancel.
 */
export function chatHtmlConfirmation(language: HelpLanguage, path: string) {
  const [cancel, open] = browserLabels[language];
  return {
    type: "question" as const,
    message: open,
    detail: path,
    buttons: [cancel, open],
    defaultId: 1,
    cancelId: 0,
    noLink: true,
  };
}

/** Opens a chat file using the owning session's live ordinary-path authority. */
export async function openChatFile(
  input: string,
  host: {
    scope: () => Scope;
    protectedRoots: readonly string[];
    authorizePath?: (path: string) => void;
    confirm: (path: string) => Promise<boolean>;
    open: (path: string) => Promise<string>;
    reveal: (path: string) => void;
  },
): Promise<Record<string, never>> {
  const path = normalizeChatFilePath(input);
  if (
    !path ||
    absoluteChatFilePath(path) !== isAbsolute(path) ||
    (process.platform === "win32" && path.startsWith("/"))
  )
    throw veraError("DENIED");
  const { root, grants } = host.scope();
  const grantList = [...grants];
  const authorize = () => {
    const current = host.scope();
    if (
      current.root !== root ||
      current.grants.length !== grantList.length ||
      grantList.some((grant, index) => grant !== current.grants[index])
    )
      throw veraError("CONFLICT");
  };
  // The host can list a drive root as a grant, but share and device roots are outside this action.
  const localRoot = (value: string) => !value.replaceAll("\\", "/").startsWith("//");
  if (!localRoot(root)) throw veraError("DENIED");
  const localGrants = grantList.filter(localRoot).map((grant) => ({ lexical: grant, canonical: grant }));
  const rootKey = (folder: string) => (process.platform === "win32" ? folder.toLowerCase() : folder);
  const savedRoot = rootKey(resolve(root));
  const resolveFile = async () => {
    try {
      if (rootKey(await realpath(root)) !== savedRoot) throw veraError("DENIED");
      const guard = await PathGuard.create(
        root,
        root,
        "workbench",
        authorize,
        host.protectedRoots,
        localGrants,
        { refuseLinks: true },
      );
      if (rootKey(guard.root) !== savedRoot) throw veraError("DENIED");
      const target = await guard.resolve(path);
      if (!localRoot(target.absolute)) throw veraError("DENIED");
      const stat = await lstat(target.absolute);
      if (!stat.isFile() || stat.isSymbolicLink()) throw veraError("DENIED");
      if ((await guard.resolve(path)).key !== target.key) throw veraError("CONFLICT");
      authorize();
      host.authorizePath?.(target.absolute);
      return { ...target, stat };
    } catch (error) {
      const known = veraErrorSchema.safeParse(error);
      if (known.success) throw known.data;
      if (["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? ""))
        throw veraError("NOT_FOUND");
      throw veraError("DENIED");
    }
  };
  const initial = await resolveFile();
  const html = chatHtmlReport(path) && chatHtmlReport(initial.absolute);
  if (html && !(await host.confirm(initial.absolute))) return {};
  const current = await resolveFile();
  if (
    current.key !== initial.key ||
    current.stat.dev !== initial.stat.dev ||
    current.stat.ino !== initial.stat.ino ||
    current.stat.size !== initial.stat.size ||
    current.stat.mtimeMs !== initial.stat.mtimeMs
  )
    throw veraError("CONFLICT");
  authorize();
  if (html || (opensExternally(path) && opensExternally(current.absolute))) {
    if (await host.open(current.absolute)) throw veraError("INTERNAL");
  } else host.reveal(current.absolute);
  return {};
}
