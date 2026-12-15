// REQ-UX-c28dde55 REQ-UX-795a7f61 REQ-UX-775eb693 REQ-UX-9f16abf2 REQ-UX-2d9cdf43 REQ-UX-fdd495b8
// REQ-UX-541a5bee REQ-UX-4d1b3324 REQ-UX-ed65cbbc REQ-UX-d455531b
// REQ-UX-25c814e1 REQ-UX-3a3d67c1 REQ-UX-ef3e2304 REQ-UX-b5edf930
import { useQueries, useQuery } from "@tanstack/react-query";
import {
  type DocsTreeEntry,
  type DocumentRecord,
  type FileOpenMode,
  type GitStatusEntry,
  rasterExtension,
  veraError,
  WORKBENCH_IMAGE_DRAG,
} from "@vera/shared";
import { Ban, ChevronDown, ChevronRight, CircleCheck, CircleX, Clock, ScanText } from "lucide-react";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../api/index.js";
import { ErrorMessage } from "../error-message.js";
import { useFileActions } from "./file-actions.js";
import { gitMenu } from "./git-diff-menu.js";
import { GitBadges } from "./git-status.js";
import { byTreeName, type FileTreeEntry, gitFolders, gitTree } from "./git-tree.js";
import { TreeMenu, type TreeMenuItem } from "./tree-menu.js";
import { TreeProperties } from "./tree-properties.js";
import { useDocumentViewer } from "./viewer-context.js";

type Summary = { count: number; problems: boolean };
const statusIcons = {
  indexed: CircleCheck,
  pending: Clock,
  failed: CircleX,
  unsupported: Ban,
  needs_ocr: ScanText,
} as const;
/** A saved folder that no longer exists or became a link; its expansion is dropped quietly. */
const gone = (error: unknown) => {
  const code = (error as { code?: unknown } | null)?.code;
  return code === "NOT_FOUND" || code === "DENIED";
};
/** Documents in the index beneath each folder, and whether any of them needs attention. */
export function folderSummaries(documents: readonly Pick<DocumentRecord, "path" | "status">[]) {
  const summaries = new Map<string, Summary>();
  for (const doc of documents) {
    const parts = doc.path.split("/");
    for (let n = 1; n < parts.length; n++) {
      const folder = parts.slice(0, n).join("/");
      const summary = summaries.get(folder) ?? { count: 0, problems: false };
      summary.count++;
      if (doc.status === "failed" || doc.status === "needs_ocr" || doc.status === "unsupported")
        summary.problems = true;
      summaries.set(folder, summary);
    }
  }
  return summaries;
}
/** The entries of each folder from a filter's matching file paths; every folder is open. */
function filteredFolders(
  paths: readonly string[],
  labels: Record<string, string> = {},
): Map<string, DocsTreeEntry[]> {
  const folders = new Map<string, Map<string, DocsTreeEntry>>([["", new Map()]]);
  for (const path of paths) {
    const parts = path.split("/");
    for (let n = 1; n <= parts.length; n++) {
      const parent = parts.slice(0, n - 1).join("/");
      const entryPath = parts.slice(0, n).join("/");
      const folder = n < parts.length;
      if (!folders.has(parent)) folders.set(parent, new Map());
      folders.get(parent)?.set(entryPath, {
        name: labels[entryPath]?.split("/").at(-1) ?? (parts[n - 1] as string),
        ...(labels[entryPath] === undefined ? {} : { displayPath: labels[entryPath] }),
        path: entryPath,
        type: folder ? "folder" : "file",
        // Name matches never come from ignored folders.
        ignored: false,
      });
      if (folder && !folders.has(entryPath)) folders.set(entryPath, new Map());
    }
  }
  return new Map([...folders].map(([path, entries]) => [path, [...entries.values()].sort(byTreeName)]));
}
const storageKey = (workbenchId: string) => `vera.docs.tree.${workbenchId}`;
function loadExpanded(workbenchId: string): Set<string> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(storageKey(workbenchId)) ?? "[]");
    return new Set(Array.isArray(parsed) ? parsed.filter((value) => typeof value === "string") : []);
  } catch {
    return new Set();
  }
}
export interface TreeExpansion {
  expanded: ReadonlySet<string>;
  save: (next: Set<string>) => void;
}
/** The expanded folders of a workbench's Docs tree, remembered per workbench in localStorage. */
export function useTreeExpansion(workbenchId: string): TreeExpansion {
  const [expanded, setExpanded] = useState<Set<string>>(() => loadExpanded(workbenchId));
  const save = (next: Set<string>) => {
    setExpanded(next);
    try {
      if (next.size) localStorage.setItem(storageKey(workbenchId), JSON.stringify([...next]));
      else localStorage.removeItem(storageKey(workbenchId));
    } catch {}
  };
  return { expanded, save };
}
type Row = FileTreeEntry & { level: number; parent: string; expanded: boolean };
const canActOnDisk = (entry: FileTreeEntry) => !entry.gitVirtual && !entry.unverified;

/**
 * The workbench folder as a tree in Docs (TASK-66b7d4aa): folders load their entries when
 * expanded, documents show their index status, other files open as text. A flat ARIA tree with
 * aria-level and one roving tab stop; keys move through the rendered rows in order. A row's
 * context menu offers Open, Attach as context, Open in, Show in Explorer, Copy and Properties. Entries VERA ignores are listed
 * fainter (TASK-b34f2cc7); a non-empty `query` shows only the files whose names match.
 */
export function DocsTree({
  workbenchId,
  documents,
  describe,
  query,
  expansion,
  fileOpenMode,
  gitEntries,
  gitLease,
  gitChangesOnly = false,
}: {
  workbenchId: string;
  documents: readonly DocumentRecord[];
  /** The localized status (and reason) of an indexed document. */
  describe: (doc: DocumentRecord) => string;
  /** The Docs search box's debounced text; empty shows the browsing tree. */
  query: string;
  expansion: TreeExpansion;
  fileOpenMode: FileOpenMode;
  gitEntries?: GitStatusEntry[] | undefined;
  gitLease?: number | undefined;
  gitChangesOnly?: boolean;
}) {
  const { t } = useTranslation();
  const open = useDocumentViewer();
  const byPath = useMemo(() => new Map(documents.map((doc) => [doc.path, doc])), [documents]);
  const summaries = useMemo(() => folderSummaries(documents), [documents]);
  const { expanded, save } = expansion;
  const git = useMemo(() => gitEntries && gitTree(gitEntries), [gitEntries]);
  const [active, setActive] = useState<string>();
  const [menu, setMenu] = useState<{ row: Row; x: number; y: number; id: string }>();
  const [properties, setProperties] = useState<Row>();
  const tree = useRef<HTMLDivElement>(null);
  const toggle = (path: string, value: boolean) => {
    if (query) return;
    const next = new Set(expanded);
    if (value) next.add(path);
    else for (const folder of next) if (folder === path || folder.startsWith(`${path}/`)) next.delete(folder);
    save(next);
  };
  const paths = ["", ...expanded];
  const listed = useQueries({
    queries: paths.map((path) => ({
      queryKey: ["docs.tree", workbenchId, path],
      enabled: !query,
      refetchOnMount: "always" as const,
      queryFn: async () => {
        const result = await api.invoke("docs.tree", { workbenchId, path });
        if (result.workbenchId !== workbenchId) throw veraError("CONFLICT");
        return result;
      },
    })),
  });
  useEffect(() => {
    const stale = paths.filter(
      (path, i) => path && listed[i]?.isError && gone(listed[i]?.error) && !git?.folders.has(path),
    );
    if (!stale.length) return;
    const next = new Set(expanded);
    for (const path of stale)
      for (const folder of next) if (folder === path || folder.startsWith(`${path}/`)) next.delete(folder);
    save(next);
  });
  const found = useQuery({
    queryKey: ["docs.find", workbenchId, query],
    enabled: !!query,
    // A filter typed again later reads the disk again.
    gcTime: 0,
    queryFn: async () => {
      const result = await api.invoke("docs.find", { workbenchId, query });
      if (result.workbenchId !== workbenchId) throw veraError("CONFLICT");
      return result;
    },
  });
  const listedFolders = useMemo(() => {
    if (query)
      return found.data
        ? filteredFolders(found.data.paths, found.data.labels)
        : new Map<string, DocsTreeEntry[]>();
    return new Map(
      listed.flatMap((result) => (result.data ? [[result.data.path, result.data.entries]] : [])),
    );
  }, [query, found.data, listed]);
  const folders = git ? gitFolders(listedFolders, git, gitChangesOnly, query) : listedFolders;
  const truncated = new Set(listed.flatMap((result) => (result.data?.truncated ? [result.data.path] : [])));
  const rows: Row[] = [];
  const walk = (path: string, level: number) => {
    for (const entry of folders.get(path) ?? []) {
      const open = entry.type === "folder" && (query ? true : expanded.has(entry.path));
      rows.push({ ...entry, level, parent: path, expanded: open });
      if (open) walk(entry.path, level + 1);
    }
  };
  walk("", 1);
  const current = rows.some((row) => row.path === active) ? active : rows[0]?.path;
  const activate = (row: Row, mode = fileOpenMode) => {
    if (row.type === "folder") return toggle(row.path, !row.expanded);
    if (!canActOnDisk(row) || git?.byPath.get(row.path)?.virtual) return;
    const doc = byPath.get(row.path);
    // Ordinary text goes straight to bytes; rendered documents retain their indexed viewer.
    open?.(
      doc && doc.kind !== "text" && (doc.status === "indexed" || doc.status === "needs_ocr")
        ? { path: row.path }
        : row.ignored
          ? { textPath: row.path, ignored: true }
          : { textPath: row.path },
      undefined,
      mode,
    );
  };
  const focusRow = (path: string | undefined) => {
    if (path === undefined) return;
    tree.current?.querySelector<HTMLElement>(`[data-tree-path="${CSS_ESCAPE(path)}"]`)?.focus();
  };
  const gitItems = (row: Row, tracked?: string) => {
    const entry = git?.byPath.get(row.path);
    return row.type === "file" || entry?.virtual ? gitMenu(entry, gitLease, tracked, open, t) : [];
  };
  const canOpenMenu = (row: Row) => canActOnDisk(row) || gitItems(row).length > 0;
  const openMenu = (row: Row, x: number, y: number) => {
    // A keyboard-opened menu may be followed by the browser's own contextmenu event on the row.
    if (menu?.row.path === row.path || !canOpenMenu(row)) return;
    setActive(row.path);
    setMenu({ row, x, y, id: crypto.randomUUID() });
  };
  // Linux registers applications per file type; read them when a file's menu opens (TASK-c49f03d5).
  const menuRow = menu && rows.find(({ path }) => path === menu.row.path);
  const historyPath =
    gitLease !== undefined &&
    open &&
    menuRow &&
    (menuRow.type === "file" || git?.byPath.get(menuRow.path)?.virtual)
      ? menuRow.path
      : undefined;
  const eligibility = useQuery({
    queryKey: ["git.historyEligibility", workbenchId, gitLease, historyPath, menu?.id],
    enabled: historyPath !== undefined,
    gcTime: 0,
    retry: false,
    queryFn: async () => {
      if (gitLease === undefined || historyPath === undefined) return false;
      const selection = { workbenchId, indexLease: gitLease, path: historyPath };
      const answer = await api.invoke("git.historyEligibility", selection);
      return (
        answer.workbenchId === selection.workbenchId &&
        answer.indexLease === selection.indexLease &&
        answer.path === selection.path &&
        answer.eligibility === "tracked"
      );
    },
  });
  const actions = useFileActions(
    workbenchId,
    menuRow?.type === "file" && canActOnDisk(menuRow) ? menuRow.path : undefined,
  );
  const alternateOpenMode = fileOpenMode === "preview" ? "separate" : "preview";
  const ordinaryItems = (row: Row): TreeMenuItem[] => [
    {
      action: "open",
      label: t("documents.open"),
      run: () => (row.type === "folder" ? toggle(row.path, true) : activate(row)),
    },
    ...(row.type === "file"
      ? [
          {
            action: `open-${alternateOpenMode}`,
            label:
              alternateOpenMode === "preview"
                ? t("documents.openAsPreview")
                : t("documents.openInSeparateTab"),
            run: () => activate(row, alternateOpenMode),
          },
          {
            action: "open-hex",
            label: t("documents.hexShow"),
            run: () =>
              open?.(
                { textPath: row.path, hex: true, ...(row.ignored ? { ignored: true } : {}) },
                undefined,
                fileOpenMode,
              ),
          },
        ]
      : []),
    ...actions.items(row, () => setProperties(row)),
  ];
  const onKey = (event: KeyboardEvent<HTMLDivElement>, row: Row, index: number) => {
    const move = (target: number) => {
      event.preventDefault();
      focusRow(rows[Math.max(0, Math.min(rows.length - 1, target))]?.path);
    };
    if (event.key === "ArrowDown") move(index + 1);
    else if (event.key === "ArrowUp") move(index - 1);
    else if (event.key === "Home") move(0);
    else if (event.key === "End") move(rows.length - 1);
    else if (event.key === "ArrowRight" && row.type === "folder") {
      event.preventDefault();
      if (!row.expanded) toggle(row.path, true);
      else if (rows[index + 1]?.parent === row.path) focusRow(rows[index + 1]?.path);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      if (row.type === "folder" && row.expanded && !query) toggle(row.path, false);
      else if (row.parent) focusRow(row.parent);
    } else if (event.key === "Enter") {
      event.preventDefault();
      activate(row);
    } else if ((event.key === "F10" && event.shiftKey) || event.key === "ContextMenu") {
      event.preventDefault();
      const rect = event.currentTarget.getBoundingClientRect();
      openMenu(row, rect.left + 24, rect.bottom);
    }
  };
  const failure = query
    ? gitChangesOnly
      ? undefined
      : found.error
    : listed.find((result, i) => result.isError && !(paths[i] && gone(result.error)))?.error;
  return (
    <section className="docs-tree" aria-label={t("documents.tree")}>
      {failure != null && <ErrorMessage error={failure} />}
      {actions.error !== undefined && <ErrorMessage error={actions.error} />}
      {actions.notice && (
        <p role="status" data-tree-notice>
          {actions.notice}
        </p>
      )}
      {query && (gitChangesOnly || found.data) && !rows.length && (
        <p role="status">{t("documents.noMatches")}</p>
      )}
      {query && !gitChangesOnly && found.data?.truncated && (
        <p role="status" data-tree-more>
          {t("documents.moreMatches")}
        </p>
      )}
      {!query && truncated.has("") && (
        <p role="status" className="tree-truncated" data-tree-truncated>
          {t("documents.treeTruncated")}
        </p>
      )}
      <div ref={tree} role="tree" aria-label={t("documents.tree")} data-docs-tree>
        {rows.map((row, index) => {
          const gitEntry = git?.byPath.get(row.path);
          const gitCount = row.type === "folder" ? git?.counts.get(row.path) : undefined;
          const doc = row.type === "file" ? byPath.get(row.path) : undefined;
          const summary = row.type === "folder" ? summaries.get(row.path) : undefined;
          const status = doc ? describe(doc) : undefined;
          const StatusIcon = doc ? statusIcons[doc.status] : undefined;
          const draggable =
            row.type === "file" && canActOnDisk(row) && !row.ignored && !!rasterExtension(row.path);
          return (
            <div
              key={row.path}
              role="treeitem"
              className="tree-row"
              style={{ paddingInlineStart: `${(row.level - 1) * 1.1 + 0.3}rem` }}
              aria-level={row.level}
              aria-expanded={row.type === "folder" ? row.expanded : undefined}
              aria-selected={row.path === current}
              tabIndex={row.path === current ? 0 : -1}
              data-tree-path={row.path}
              data-tree-type={row.type}
              data-git-virtual={row.gitVirtual || undefined}
              data-document={doc ? row.path : undefined}
              data-status={doc?.status}
              data-indexed={row.type === "file" ? String(!!doc) : undefined}
              data-ignored={row.ignored ? "true" : undefined}
              draggable={draggable || undefined}
              onDragStart={
                draggable
                  ? (event) => {
                      event.dataTransfer.effectAllowed = "copy";
                      event.dataTransfer.setData(WORKBENCH_IMAGE_DRAG, `${workbenchId}/${row.path}`);
                    }
                  : undefined
              }
              onFocus={() => setActive(row.path)}
              onClick={() => {
                setActive(row.path);
                activate(row);
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                openMenu(row, event.clientX, event.clientY);
              }}
              onKeyDown={(event) => onKey(event, row, index)}
            >
              {row.type === "folder" ? (
                row.expanded ? (
                  <ChevronDown aria-hidden="true" />
                ) : (
                  <ChevronRight aria-hidden="true" />
                )
              ) : (
                <span className="tree-file-mark" aria-hidden="true" />
              )}
              <span className="tree-name">{row.name}</span>
              {(gitEntry || gitCount !== undefined) && <GitBadges entry={gitEntry} count={gitCount} />}
              {summary && (
                <span
                  className="tree-count"
                  data-folder-count
                  title={t("documents.folderCount", { count: summary.count })}
                >
                  {summary.count}
                </span>
              )}
              {summary?.problems && (
                <span
                  className="tree-problems"
                  data-folder-problems
                  role="img"
                  aria-label={t("documents.folderProblems")}
                >
                  !
                </span>
              )}
              {status !== undefined && StatusIcon && (
                <span className="tree-status" data-doc-status title={status}>
                  <StatusIcon aria-hidden="true" />
                  <span className="sr-only">{status}</span>
                </span>
              )}
              {row.ignored ? (
                <span className="sr-only">{t("documents.ignored")}</span>
              ) : (
                row.type === "file" &&
                !row.gitVirtual &&
                !doc && <span className="sr-only">{t("documents.notIndexed")}</span>
              )}
              {row.type === "folder" && row.expanded && truncated.has(row.path) && (
                <span className="tree-truncated" data-tree-truncated>
                  {t("documents.treeTruncated")}
                </span>
              )}
            </div>
          );
        })}
      </div>
      {menu && menuRow && canOpenMenu(menuRow) && (
        <TreeMenu
          key={menu.id}
          label={t("documents.rowActions", { name: menuRow.name })}
          x={menu.x}
          y={menu.y}
          items={[
            ...(canActOnDisk(menuRow) ? ordinaryItems(menuRow) : []),
            ...gitItems(menuRow, eligibility.data ? historyPath : undefined),
          ]}
          close={(restore) => {
            setMenu(undefined);
            if (restore) focusRow(menu.row.path);
          }}
        />
      )}
      {properties && (
        <TreeProperties
          workbenchId={workbenchId}
          path={properties.path}
          type={properties.type}
          ignored={properties.ignored}
          doc={properties.type === "file" ? byPath.get(properties.path) : undefined}
          count={summaries.get(properties.path)?.count ?? 0}
          describe={describe}
          close={() => setProperties(undefined)}
        />
      )}
    </section>
  );
}
/** Attribute value escaping without CSS.escape (absent in jsdom): quotes and backslashes only. */
function CSS_ESCAPE(value: string): string {
  return value.replace(/["\\]/g, "\\$&");
}
