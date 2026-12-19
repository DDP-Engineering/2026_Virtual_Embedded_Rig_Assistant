import { absoluteChatFilePath, chatHtmlReport, opensExternally, viewerExtensionKind } from "@vera/shared";
import { type ReactNode, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../api/index.js";
import { useDocumentViewer } from "../documents/viewer-context.js";
import { FileLinkMenu } from "./file-link-menu.js";

/**
 * Opens a workbench file a message links to: in VERA's viewer when it can show the file, else the way the Files
 * tree does: a document in its default application, any other file (a mesh, a CAD model) shown selected in the
 * system's file manager.
 */
export function WorkbenchFileLink({
  path,
  workbenchId,
  sessionId,
  children,
}: {
  path: string;
  /** With the workbench, a right click offers the Files tree's actions on the file. */
  workbenchId?: string | undefined;
  sessionId?: string | undefined;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const [failed, setFailed] = useState(false);
  const [opening, setOpening] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number }>();
  const [used, setUsed] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const pending = useRef(false);
  const html = !!sessionId && !!workbenchId && chatHtmlReport(path);
  const menuEnabled = workbenchId && !absoluteChatFilePath(path);
  const external = opensExternally(path);
  // A workbench file VERA's viewer shows opens there, like the citation chip beside it (F2).
  const openDocument = useDocumentViewer();
  const extension = /\.[^./]+$/.exec(path)?.[0]?.toLowerCase() ?? "";
  const viewer =
    openDocument && !html && !absoluteChatFilePath(path) && viewerExtensionKind(extension) !== "unknown"
      ? openDocument
      : undefined;
  const label = failed
    ? t("chat.fileLinkFailed", { path })
    : html
      ? t("chat.fileLinkBrowserNamed", { path })
      : viewer
        ? t("chat.fileLinkViewer", { path })
        : external
          ? t("documents.openExternalNamed", { path })
          : t("chat.fileLinkReveal", { path });
  return (
    <>
      <button
        ref={button}
        type="button"
        className="markdown-link"
        data-workbench-file={path}
        data-failed={failed ? "" : undefined}
        title={label}
        aria-label={label}
        aria-busy={opening || undefined}
        aria-haspopup={html ? "dialog" : menuEnabled ? "menu" : undefined}
        onClick={async () => {
          if (viewer) return viewer({ path });
          if (pending.current) return;
          pending.current = true;
          setOpening(true);
          setFailed(false);
          try {
            if (sessionId && workbenchId)
              await api.invoke("session.localFile.open", { sessionId, workbenchId, path });
            else await api.invoke(external ? "app.openPath" : "app.revealPath", { path });
          } catch {
            setFailed(true);
          } finally {
            pending.current = false;
            setOpening(false);
          }
        }}
        onContextMenu={(event) => {
          if (!menuEnabled) return;
          event.preventDefault();
          // The context-menu key and Shift+F10 report no pointer: open below the link then.
          const box = event.currentTarget.getBoundingClientRect();
          setMenu(
            event.clientX || event.clientY
              ? { x: event.clientX, y: event.clientY }
              : { x: box.left, y: box.bottom },
          );
          setUsed(true);
        }}
      >
        {children}
        {html && <> · {t("chat.fileLinkBrowser")}</>}
      </button>
      {menuEnabled && workbenchId && used && (
        <FileLinkMenu
          workbenchId={workbenchId}
          path={path}
          at={menu}
          close={() => setMenu(undefined)}
          restore={() => button.current?.focus()}
        />
      )}
    </>
  );
}
