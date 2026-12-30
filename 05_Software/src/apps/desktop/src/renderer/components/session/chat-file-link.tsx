import {
  absoluteChatFilePath,
  cadModelExtensions,
  chatHtmlReport,
  hasExtension,
  opensExternally,
  viewerExtensionKind,
} from "@vera/shared";
import { type ReactNode, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../api/index.js";
import { useDocumentViewer } from "../documents/viewer-context.js";
import { FileLinkMenu } from "./file-link-menu.js";

export function WorkbenchFileLink({
  path,
  workbenchId,
  sessionId,
  children,
}: {
  path: string;
  workbenchId?: string | undefined;
  sessionId?: string | undefined;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const [failed, setFailed] = useState<"file" | "program">();
  const [opening, setOpening] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number }>();
  const [used, setUsed] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const pending = useRef(false);
  const html = !!sessionId && !!workbenchId && chatHtmlReport(path);
  const menuEnabled = workbenchId && !absoluteChatFilePath(path);
  const external = opensExternally(path);
  const openDocument = useDocumentViewer();
  const extension = /\.[^./]+$/.exec(path)?.[0]?.toLowerCase() ?? "";
  const viewer =
    openDocument && !html && !absoluteChatFilePath(path) && viewerExtensionKind(extension) !== "unknown"
      ? openDocument
      : undefined;
  const label = failed
    ? failed === "program"
      ? t("chat.fileLinkNoProgram", { path })
      : t("chat.fileLinkFailed", { path })
    : html
      ? t("chat.fileLinkBrowserNamed", { path })
      : viewer
        ? t("chat.fileLinkViewer", { path })
        : external
          ? sessionId && workbenchId && hasExtension(path, cadModelExtensions)
            ? t("documents.openModelNamed", { path })
            : t("documents.openExternalNamed", { path })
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
          setFailed(undefined);
          try {
            if (sessionId && workbenchId)
              await api.invoke("session.localFile.open", { sessionId, workbenchId, path });
            else await api.invoke(external ? "app.openPath" : "app.revealPath", { path });
          } catch (error) {
            const key = (error as { messageKey?: string } | undefined)?.messageKey;
            setFailed(key === "documents.noProgram" ? "program" : "file");
          } finally {
            pending.current = false;
            setOpening(false);
          }
        }}
        onContextMenu={(event) => {
          if (!menuEnabled) return;
          event.preventDefault();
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
