import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  type DocumentGuard,
  type DocumentScanKind,
  type DocumentVolume,
  documentFolderPattern,
  documentPatternFolder,
  type WorkbenchConfig,
  workbenchDocsSchema,
} from "@vera/shared";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../api/index.js";
import { useBytes } from "../lib/bytes.js";
import { VolumeWarning } from "./documents/volume-warning.js";
import { ErrorMessage } from "./error-message.js";
import { Pager, usePaged } from "./pager.js";

type Docs = WorkbenchConfig["docs"];
const clean = (values: readonly string[]) => values.map((s) => s.trim()).filter(Boolean);
const kindOrder: DocumentScanKind[] = ["pdf", "office", "markdown", "html", "text"];
// The folder's contents can change between visits, so scans and previews are never served from cache.
const fresh = { staleTime: 0, gcTime: 0, refetchOnMount: "always" } as const;

/** The value after it has stopped changing for `delay` milliseconds. */
function useSettled<T>(value: T, delay: number): T {
  const [settled, setSettled] = useState(value);
  const key = JSON.stringify(value);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the serialized key stands for the value.
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [key, delay]);
  return settled;
}

/**
 * A size in MB; empty means the fixed limits. "," is a decimal mark only as in "2,5", so "1,000"
 * is refused rather than read as 1.
 */
const parseFileMB = (text: string) => {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  const value = /^\d+,\d{1,2}$/.test(trimmed) ? trimmed.replace(",", ".") : trimmed;
  return /^(\d+(\.\d*)?|\.\d+)$/.test(value) ? Number(value) : Number.NaN;
};
const parseCount = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text.trim()) : Number.NaN);

/**
 * A limit typed as text, so text that is not a number stays visible and is refused. The draft gets
 * the number, undefined when empty, or NaN, which the workbench schema refuses.
 */
function LimitField({
  field,
  label,
  invalid,
  value,
  parse,
  decimal,
  disabled,
  change,
}: {
  field: "max-file-mb" | "max-files";
  label: string;
  /** The alert shown while the value is refused, or undefined while it is valid. */
  invalid: string | undefined;
  value: number | undefined;
  parse: (text: string) => number | undefined;
  decimal: boolean;
  disabled: boolean;
  change: (value: number | undefined) => void;
}) {
  const [text, setText] = useState(value === undefined ? "" : String(value));
  // A draft changed elsewhere is shown as it is; typed text is kept while it still means the value.
  const shown = Object.is(parse(text), value)
    ? text
    : value === undefined || Number.isNaN(value)
      ? ""
      : String(value);
  return (
    <>
      <label {...{ [`data-docs-${field}`]: "" }}>
        {label}
        <input
          type="text"
          inputMode={decimal ? "decimal" : "numeric"}
          disabled={disabled}
          value={shown}
          aria-invalid={invalid !== undefined}
          onChange={(e) => {
            setText(e.currentTarget.value);
            change(parse(e.currentTarget.value));
          }}
        />
      </label>
      {invalid !== undefined && <p role="alert">{invalid}</p>}
    </>
  );
}

/**
 * The count guard as the preview sees it: indexing this selection will stop before it starts. A
 * warning only; Create and Save stay available, and the Docs tab then offers Index anyway.
 */
function PreviewGuard({
  guard,
  atLeast,
  number,
}: {
  guard: DocumentGuard;
  atLeast: boolean;
  number: Intl.NumberFormat;
}) {
  const { t } = useTranslation();
  const values = { files: number.format(guard.files), limit: number.format(guard.limit) };
  return (
    <div className="volume-warning" role="status" data-docs-guard>
      <p>{atLeast ? t("documentsSetup.guardAtLeast", values) : t("documentsSetup.guard", values)}</p>
      {guard.folders.length > 0 && (
        <ul aria-label={t("documents.guardFolders")}>
          {guard.folders.map((folder) => (
            <li key={folder.path} data-guard-folder={folder.path}>
              {t("documents.guardFolder", { path: folder.path, files: number.format(folder.files) })}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Documentation folders of a workbench folder: detected checkboxes, Add folder, preview and raw globs. */
export function WorkbenchDocuments({
  folder,
  docs,
  setDocs,
  disabled = false,
  volumeLimit,
}: {
  folder: string;
  docs: Docs;
  setDocs: (docs: Docs) => void;
  disabled?: boolean;
  /** The resolved Document volume warning of the draft; the default when absent (REQ-UX-d64e808a). */
  volumeLimit?: DocumentVolume;
}) {
  const { t, i18n } = useTranslation();
  const bytes = useBytes();
  const [error, setError] = useState<unknown>();
  const kinds: Record<DocumentScanKind, string> = {
    pdf: t("documentsSetup.kindPdf"),
    office: t("documentsSetup.kindOffice"),
    markdown: t("documentsSetup.kindMarkdown"),
    html: t("documentsSetup.kindHtml"),
    text: t("documentsSetup.kindText"),
  };
  const include = clean(docs.include);
  const exclude = clean(docs.exclude);
  const gitignore = docs.gitignore;
  const scan = useQuery({
    queryKey: ["workbench.scanDocs", folder, gitignore],
    queryFn: () => api.invoke("workbench.scanDocs", { folder, gitignore }),
    ...fresh,
  });
  // Typing a pattern or a limit walks the folder once it pauses, not on every keystroke. The preview
  // counts with the limits indexing applies, so it waits while one of them is refused.
  const limits = workbenchDocsSchema.safeParse(docs).success
    ? { ...(docs.maxFileMB === undefined ? {} : { maxFileMB: docs.maxFileMB }), maxFiles: docs.maxFiles }
    : undefined;
  const settled = useSettled({ include, exclude, limits }, 300);
  const preview = useQuery({
    queryKey: ["workbench.previewDocs", folder, settled, gitignore],
    queryFn: () =>
      api.invoke("workbench.previewDocs", {
        folder,
        include: settled.include,
        exclude: settled.exclude,
        gitignore,
        ...(settled.limits as NonNullable<typeof settled.limits>),
      }),
    enabled: settled.limits !== undefined,
    placeholderData: keepPreviousData,
    ...fresh,
  });
  const number = new Intl.NumberFormat(i18n.resolvedLanguage ?? "en");
  const counted = {
    count: number.format(preview.data?.files ?? 0),
    size: bytes(preview.data?.bytes ?? 0),
  };
  const detected = scan.data?.folders ?? [];
  // Literal folder patterns that the scan did not report: added by hand, or listed in the YAML.
  // They stay listed after unchecking so keyboard focus is not lost.
  const [manual, setManual] = useState<string[]>([]);
  const listed = include
    .map(documentPatternFolder)
    .filter((path): path is string => !!path && !detected.some((f) => f.path === path));
  // Until the scan answers, rows would be mislabelled and then remounted, so they wait for it.
  const others = scan.isPending
    ? []
    : [...new Set([...manual, ...listed])]
        .filter((path) => !detected.some((f) => f.path === path))
        // A stable order keeps rows in place when one is unchecked and moves between the sources.
        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  function toggle(path: string, checked: boolean) {
    const pattern = documentFolderPattern(path);
    if (!checked && !detected.some((f) => f.path === path))
      setManual((current) => (current.includes(path) ? current : [...current, path]));
    setDocs({
      ...docs,
      include: checked
        ? [...include.filter((p) => p !== pattern), pattern]
        : include.filter((p) => p !== pattern),
    });
  }
  async function addFolder() {
    setError(undefined);
    try {
      // Documentation folders live inside the workbench, so browsing starts at its root.
      const picked = await api.invoke("app.chooseFolder", { start: folder });
      if (!picked.folder) return;
      const { path } = await api.invoke("workbench.relativeFolder", { root: folder, folder: picked.folder });
      setManual((current) => (current.includes(path) ? current : [...current, path]));
      if (!include.includes(documentFolderPattern(path)))
        setDocs({ ...docs, include: [...include, documentFolderPattern(path)] });
    } catch (failure) {
      setError(failure);
    }
  }
  const summary = (entry: (typeof detected)[number]) =>
    [
      ...kindOrder.filter((k) => entry.kinds[k]).map((k) => `${entry.kinds[k]} ${kinds[k]}`),
      bytes(entry.bytes),
    ].join(" · ");
  // Detected folders, then the ones added by hand, one page at a time.
  const { rows, pager } = usePaged([
    ...detected.map((entry) => ({ path: entry.path, detail: summary(entry) })),
    ...others.map((path) => ({ path, detail: t("documentsSetup.addedByHand") })),
  ]);
  const row = (path: string, detail: string) => (
    <li key={path}>
      <label className="workbench-tool-option" data-docs-folder={path}>
        <input
          type="checkbox"
          disabled={disabled}
          checked={include.includes(documentFolderPattern(path))}
          onChange={(e) => toggle(path, e.currentTarget.checked)}
        />
        <span>
          <strong>{path}/</strong>
          <span className="muted">{detail}</span>
        </span>
      </label>
    </li>
  );
  return (
    <div className="workbench-documents" data-docs>
      {/* Left: actions and what will be indexed; right: the folder selection, visible without scrolling. */}
      <div className="workbench-documents-side">
        <button
          type="button"
          data-action="add-docs-folder"
          disabled={disabled}
          onClick={() => void addFolder()}
        >
          {t("documentsSetup.addFolder")}
        </button>
        <label className="workbench-setting-row" data-docs-gitignore>
          <span>{t("documentsSetup.gitignore")}</span>
          <input
            type="checkbox"
            role="switch"
            aria-checked={gitignore}
            disabled={disabled}
            checked={gitignore}
            onChange={(e) => setDocs({ ...docs, gitignore: e.currentTarget.checked })}
          />
        </label>
        <LimitField
          field="max-file-mb"
          label={t("documentsSetup.maxFileMB")}
          invalid={
            workbenchDocsSchema.shape.maxFileMB.safeParse(docs.maxFileMB).success
              ? undefined
              : t("documentsSetup.maxFileMBInvalid")
          }
          value={docs.maxFileMB}
          parse={parseFileMB}
          decimal
          disabled={disabled}
          change={(maxFileMB) => {
            const { maxFileMB: _previous, ...rest } = docs;
            setDocs(maxFileMB === undefined ? rest : { ...rest, maxFileMB });
          }}
        />
        <LimitField
          field="max-files"
          label={t("documentsSetup.maxFiles")}
          invalid={
            workbenchDocsSchema.shape.maxFiles.safeParse(docs.maxFiles).success
              ? undefined
              : t("documentsSetup.maxFilesInvalid")
          }
          value={docs.maxFiles}
          parse={parseCount}
          decimal={false}
          disabled={disabled}
          change={(maxFiles) => setDocs({ ...docs, maxFiles: maxFiles ?? Number.NaN })}
        />
        {error !== undefined && <ErrorMessage error={error} />}
        {scan.data?.truncated && <p className="muted">{t("documentsSetup.truncated")}</p>}
        {preview.data && (
          <p role="status" className="workbench-documents-preview" data-docs-preview>
            {/* Stopped by its time limit, the count is a lower bound and never stated as exact. */}
            {preview.data.truncated
              ? t("documentsSetup.previewAtLeast", counted)
              : t("documentsSetup.preview", counted)}
            {preview.data.officePending > 0 &&
              ` ${t("documentsSetup.officePending", { count: preview.data.officePending })}`}
          </p>
        )}
        {preview.data?.guard && (
          <PreviewGuard guard={preview.data.guard} atLeast={preview.data.truncated} number={number} />
        )}
        {preview.data && !preview.data.guard && (
          <VolumeWarning volume={preview.data} {...(volumeLimit ? { limit: volumeLimit } : {})} />
        )}
        {preview.isError && <ErrorMessage error={preview.error} />}
        <details className="workbench-documents-advanced" data-docs-advanced>
          <summary>{t("documentsSetup.advanced")}</summary>
          <label>
            {t("projects.include")}
            <textarea
              data-project-include
              disabled={disabled}
              value={docs.include.join("\n")}
              onChange={(e) => setDocs({ ...docs, include: e.target.value.split("\n") })}
            />
          </label>
          <label>
            {t("projects.exclude")}
            <textarea
              disabled={disabled}
              value={docs.exclude.join("\n")}
              onChange={(e) => setDocs({ ...docs, exclude: e.target.value.split("\n") })}
            />
          </label>
        </details>
      </div>
      <div className="workbench-documents-folders">
        {scan.isError && <ErrorMessage error={scan.error} />}
        {scan.isPending && <p role="status">{t("documentsSetup.scanning")}</p>}
        {scan.data && detected.length === 0 && (
          <p className="muted" data-docs-none>
            {t("documentsSetup.noneDetected")}
          </p>
        )}
        <ul className="workbench-documents-list" aria-label={t("projects.documents")}>
          {rows.map((entry) => row(entry.path, entry.detail))}
        </ul>
        <Pager {...pager} />
      </div>
    </div>
  );
}
