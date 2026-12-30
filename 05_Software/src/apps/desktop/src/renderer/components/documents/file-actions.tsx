import { useQuery } from "@tanstack/react-query";
import {
  cadModelExtensions,
  type DocsOpener,
  type DocsTreeEntry,
  type DocumentRecord,
  hasExtension,
  rasterExtension,
} from "@vera/shared";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../api/index.js";
import { useAttachments } from "../session/attachments.js";
import { canOpenExternally } from "./open-externally.js";
import type { TreeMenuItem } from "./tree-menu.js";

const programNames: Record<Exclude<DocsOpener, "terminal" | "other">, string> = {
  vscode: "VS Code",
  cursor: "Cursor",
  notepadpp: "Notepad++",
};
const opens = (app: DocsOpener, type: DocsTreeEntry["type"]) =>
  app === "terminal" ? type === "folder" : app === "notepadpp" ? type === "file" : true;
const named = (app: DocsOpener): app is Exclude<DocsOpener, "other"> => app !== "other";

function defineTranslationKeys<const T extends readonly string[]>(keys: T): T {
  return keys;
}
const statusKeys = defineTranslationKeys([
  "documents.status.pending",
  "documents.status.indexed",
  "documents.status.failed",
  "documents.status.unsupported",
  "documents.status.needs_ocr",
]);
const statusIndex = { pending: 0, indexed: 1, failed: 2, unsupported: 3, needs_ocr: 4 } as const;
const reasonKeys = defineTranslationKeys([
  "documents.reason.SIZE_LIMIT",
  "documents.reason.TYPE_UNSUPPORTED",
  "documents.reason.BINARY",
  "documents.reason.IO",
  "documents.reason.PROCESSING",
  "documents.reason.NEEDS_OCR",
  "documents.reason.NAME_UNSUPPORTED",
]);
const reasonIndex = {
  SIZE_LIMIT: 0,
  TYPE_UNSUPPORTED: 1,
  BINARY: 2,
  IO: 3,
  PROCESSING: 4,
  NEEDS_OCR: 5,
  NAME_UNSUPPORTED: 6,
} as const;
export function useDescribeDocument() {
  const { t } = useTranslation();
  return (doc: DocumentRecord) =>
    `${t(statusKeys[statusIndex[doc.status]])}${doc.error ? ` · ${t(reasonKeys[reasonIndex[doc.error]])}` : ""}`;
}

export interface FileTarget {
  path: string;
  displayPath?: string | undefined;
  type: DocsTreeEntry["type"];
  ignored: boolean;
}

export function useFileActions(workbenchId: string, menuFor: string | undefined) {
  const { t } = useTranslation();
  const [error, setError] = useState<unknown>();
  const [notice, setNotice] = useState<string>();
  const attachments = useAttachments();
  const info = useQuery({ queryKey: ["app.info"], queryFn: () => api.getAppInfo() });
  const openers = useQuery({
    queryKey: ["docs.openers"],
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async () => (await api.invoke("docs.openers", {})).apps,
  });
  const platform = info.data?.platform;
  const systemApps = useQuery({
    queryKey: ["docs.systemApps", workbenchId, menuFor],
    enabled: platform === "linux" && menuFor !== undefined,
    staleTime: 0,
    gcTime: 0,
    queryFn: async () => (await api.invoke("docs.systemApps", { workbenchId, path: menuFor as string })).apps,
  });
  const freecad = useQuery({
    queryKey: ["docs.freecad", workbenchId],
    enabled: menuFor !== undefined && hasExtension(menuFor, cadModelExtensions),
    staleTime: 0,
    queryFn: async () => (await api.invoke("docs.freecad", { workbenchId })).found,
  });
  const perform = (action: Promise<unknown>, done?: string) => {
    setError(undefined);
    setNotice(undefined);
    void action.then(() => setNotice(done), setError);
  };
  const revealLabel =
    platform === "win32"
      ? t("documents.revealExplorer")
      : platform === "darwin"
        ? t("documents.revealFinder")
        : t("documents.revealFolder");
  const items = (entry: FileTarget, properties: () => void): TreeMenuItem[] => {
    const safeAttachment = !entry.ignored && !/__vera_display_[A-Za-z0-9_-]+\.(?:\/|$)/.test(entry.path);
    const openIn: TreeMenuItem[] = [
      ...(entry.type === "file" && freecad.data && hasExtension(entry.path, cadModelExtensions)
        ? [
            {
              action: "open-in-freecad",
              label: "FreeCAD",
              run: () => perform(api.invoke("docs.openInFreecad", { workbenchId, path: entry.path })),
            },
          ]
        : []),
      ...(entry.type === "file" && !entry.ignored && canOpenExternally(entry.displayPath ?? entry.path)
        ? [
            {
              action: "open-external",
              label: t("documents.defaultApp"),
              name: t("documents.openExternalNamed", { path: entry.displayPath ?? entry.path }),
              run: () => perform(api.invoke("app.openPath", { path: entry.path })),
            },
          ]
        : []),
      ...(openers.data ?? [])
        .filter(named)
        .filter((app) => opens(app, entry.type))
        .map((app) => ({
          action: `open-in-${app}`,
          label: app === "terminal" ? t("documents.terminal") : programNames[app],
          run: () => perform(api.invoke("docs.openWith", { workbenchId, path: entry.path, app })),
        })),
      ...(entry.type === "file" && entry.path === menuFor
        ? (systemApps.data ?? []).map((app) => ({
            action: `system-${app.id}`,
            label: app.name,
            run: () =>
              perform(api.invoke("docs.openSystemApp", { workbenchId, path: entry.path, app: app.id })),
          }))
        : []),
      ...(entry.type === "file" && openers.data?.includes("other")
        ? [
            {
              action: "open-in-other",
              label: t("documents.otherApp"),
              run: () =>
                perform(api.invoke("docs.openWith", { workbenchId, path: entry.path, app: "other" })),
            },
          ]
        : []),
    ];
    const copy = (form: "absolute" | "relative" | "name", label: string): TreeMenuItem => ({
      action: `copy-${form}`,
      label,
      run: () =>
        perform(api.invoke("docs.copyPath", { workbenchId, path: entry.path, form }), t("documents.copied")),
    });
    return [
      ...(attachments
        ? [
            {
              action: "attach",
              label: t("documents.attach"),
              disabled: !safeAttachment || !attachments.attach || attachments.full,
              run: () => attachments.attach?.(entry.path),
            },
            ...(entry.type === "file" && rasterExtension(entry.displayPath ?? entry.path)
              ? [
                  {
                    action: "attach-image",
                    label: t("chat.attachImage"),
                    disabled: !safeAttachment || !attachments.attachImage,
                    run: () => attachments.attachImage?.(entry.path),
                  },
                ]
              : []),
          ]
        : []),
      ...(openIn.length ? [{ action: "open-in", label: t("documents.openIn"), items: openIn }] : []),
      {
        action: "reveal",
        label: revealLabel,
        run: () => perform(api.invoke("docs.reveal", { workbenchId, path: entry.path })),
      },
      {
        action: "copy",
        label: t("documents.copy"),
        items: [
          copy("absolute", t("documents.copyAbsolute")),
          copy("relative", t("documents.copyRelative")),
          copy("name", t("documents.copyName")),
        ],
      },
      { action: "properties", label: t("documents.properties"), run: properties },
    ];
  };
  const downloadItems = (downloadId: string): TreeMenuItem[] => [
    {
      action: "reveal-download",
      label: revealLabel,
      run: () => perform(api.invoke("downloads.reveal", { downloadId })),
    },
  ];
  const clear = useCallback(() => {
    setError(undefined);
    setNotice(undefined);
  }, []);
  return { items, downloadItems, error, notice, clear };
}
