// REQ-UX-cc81d242, REQ-UX-e16d9d83, REQ-FUNC-66feb27c, REQ-FUNC-97540c87
import {
  type Response as ChannelResponse,
  type ContextCategory,
  contextCategories,
  type SessionState,
} from "@vera/shared";
import { Check, Copy, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../api/index.js";
import { ErrorMessage } from "../error-message.js";

type PromptCategory = Extract<
  ContextCategory,
  "system" | "workbench" | "environment" | "skills" | "programs" | "tools"
>;
type ContextPrompt = NonNullable<ChannelResponse<"session.context.prompt">>;
const promptCategories = new Set<ContextCategory>([
  "system",
  "workbench",
  "environment",
  "skills",
  "programs",
  "tools",
]);
/** The builder's block kinds of each category; the Machine block counts as Environment (REQ-FUNC-90aa3568). */
const sectionKinds: Partial<Record<PromptCategory, readonly string[]>> = {
  workbench: ["workbench"],
  environment: ["environment", "machine"],
  skills: ["skills"],
  programs: ["programs"],
};

/** The text of one prompt category, cut from the request's own prompt by the builder's offsets. */
export function promptCategoryText(prompt: ContextPrompt, category: PromptCategory): string {
  if (category === "tools")
    return prompt.tools
      .map((tool) => `${tool.name}\n${tool.description}\n${JSON.stringify(tool.parameters, null, 2)}`)
      .join("\n\n");
  const sections = prompt.sections ?? [];
  const kinds = sectionKinds[category];
  if (kinds)
    return sections
      .filter((section) => kinds.includes(section.kind))
      .map((section) => prompt.system.slice(section.start, section.end))
      .join("\n\n");
  // System rules: everything outside the workbench, environment, skills and program blocks, in order.
  const other = sections
    .filter((section) => Object.values(sectionKinds).some((kinds) => kinds.includes(section.kind)))
    .sort((a, b) => a.start - b.start);
  const parts: string[] = [];
  let at = 0;
  for (const section of other) {
    parts.push(prompt.system.slice(at, section.start));
    at = section.end;
  }
  parts.push(prompt.system.slice(at));
  return parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join("\n\n");
}

const isPromptCategory = (category: ContextCategory): category is PromptCategory =>
  promptCategories.has(category);

function defineTranslationKeys<const T extends readonly string[]>(keys: T): T {
  return keys;
}
const categoryKeys = defineTranslationKeys([
  "chat.breakdown.category.system",
  "chat.breakdown.category.workbench",
  "chat.breakdown.category.environment",
  "chat.breakdown.category.skills",
  "chat.breakdown.category.programs",
  "chat.breakdown.category.tools",
  "chat.breakdown.category.user",
  "chat.breakdown.category.assistant",
  "chat.breakdown.category.thinking",
  "chat.breakdown.category.files",
  "chat.breakdown.category.search",
  "chat.breakdown.category.web",
  "chat.breakdown.category.shell",
  "chat.breakdown.category.otherTools",
  "chat.breakdown.category.checkpoint",
  "chat.breakdown.category.images",
]);
const categoryIndex = {
  system: 0,
  workbench: 1,
  environment: 2,
  skills: 3,
  programs: 4,
  tools: 5,
  user: 6,
  assistant: 7,
  thinking: 8,
  files: 9,
  search: 10,
  web: 11,
  shell: 12,
  otherTools: 13,
  checkpoint: 14,
  images: 15,
} as const satisfies Record<ContextCategory, number>;

/** Breakdown view of the context dialog: what the latest chat request was made of, by category. */
export function ContextBreakdown({
  state,
  sessionId,
}: {
  state: SessionState;
  sessionId?: string | undefined;
}) {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage ?? i18n.language;
  const number = useMemo(() => new Intl.NumberFormat(language), [language]);
  const percent = useMemo(
    () => new Intl.NumberFormat(language, { style: "percent", maximumFractionDigits: 1 }),
    [language],
  );
  const [open, setOpen] = useState<PromptCategory>();
  const breakdown = state.usage.breakdown;
  const entries = contextCategories.flatMap((category) => {
    const tokens = breakdown?.[category] ?? 0;
    return tokens > 0 ? [{ category, tokens }] : [];
  });
  if (entries.length === 0)
    return (
      <p className="context-breakdown-empty" data-breakdown-empty>
        {t("chat.breakdown.empty")}
      </p>
    );
  const total = entries.reduce((n, entry) => n + entry.tokens, 0);
  const label = (category: ContextCategory) => t(categoryKeys[categoryIndex[category]]);
  return (
    <div className="context-breakdown" data-breakdown>
      <p className="context-breakdown-note">{t("chat.breakdown.estimate")}</p>
      <div className="context-breakdown-bar" role="img" aria-label={t("chat.breakdown.barLabel")}>
        {entries.map(({ category, tokens }) => (
          <span
            key={category}
            data-category={category}
            style={{ flexGrow: tokens }}
            title={`${label(category)}: ${percent.format(tokens / total)}`}
          />
        ))}
      </div>
      <ul className="context-breakdown-list">
        {entries.map(({ category, tokens }) => (
          <li key={category} data-category={category}>
            <span className="context-breakdown-swatch" data-category={category} aria-hidden="true" />
            {isPromptCategory(category) && sessionId ? (
              <button
                type="button"
                className="context-breakdown-name"
                data-action="show-prompt-text"
                aria-expanded={open === category}
                onClick={() => setOpen(open === category ? undefined : category)}
              >
                {label(category)}
              </button>
            ) : (
              <span className="context-breakdown-name">{label(category)}</span>
            )}
            <span className="context-breakdown-tokens">{number.format(tokens)}</span>
            <span className="context-breakdown-percent">{percent.format(tokens / total)}</span>
          </li>
        ))}
      </ul>
      {open && sessionId && (
        <PromptTextViewer
          key={open}
          sessionId={sessionId}
          request={breakdown}
          category={open}
          title={label(open)}
          close={() => setOpen(undefined)}
        />
      )}
    </div>
  );
}

const COPIED_FEEDBACK_MS = 2000;

function PromptTextViewer({
  sessionId,
  request,
  category,
  title,
  close,
}: {
  sessionId: string;
  /** The breakdown of the latest request; a new one means a new request whose text replaces this one. */
  request: unknown;
  category: PromptCategory;
  title: string;
  close: () => void;
}) {
  const { t } = useTranslation();
  const heading = useId();
  const [result, setResult] = useState<{ prompt: ContextPrompt | null } | { error: unknown }>();
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<unknown>();
  const copiedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new request's breakdown reads that request's text.
  useEffect(() => {
    let live = true;
    // Read when the viewer opens and again for each new request while it stays open.
    api
      .invoke("session.context.prompt", { sessionId })
      .then((prompt) => live && setResult({ prompt }))
      .catch((error: unknown) => live && setResult({ error }));
    return () => {
      live = false;
      clearTimeout(copiedTimer.current);
    };
  }, [sessionId, request]);
  const text =
    result && "prompt" in result && result.prompt ? promptCategoryText(result.prompt, category) : undefined;
  return (
    <section className="prompt-text-viewer" aria-labelledby={heading} data-prompt-text={category}>
      <header>
        <h4 id={heading}>{title}</h4>
        {text !== undefined && (
          <button
            type="button"
            data-action="copy-prompt-text"
            onClick={() => {
              setCopyError(undefined);
              void api
                .invoke("app.clipboard.write", { text })
                .then(() => {
                  setCopied(true);
                  clearTimeout(copiedTimer.current);
                  copiedTimer.current = setTimeout(() => setCopied(false), COPIED_FEEDBACK_MS);
                })
                .catch(setCopyError);
            }}
          >
            {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            {t("chat.breakdown.copy")}
          </button>
        )}
        <button type="button" aria-label={t("panel.close")} onClick={close}>
          <X aria-hidden="true" />
        </button>
      </header>
      {copied && (
        <span className="sr-only" role="status">
          {t("chat.breakdown.copied")}
        </span>
      )}
      {result === undefined ? (
        <p role="status">{t("chat.breakdown.textLoading")}</p>
      ) : "error" in result ? (
        <ErrorMessage error={result.error} />
      ) : text === undefined ? (
        <p data-prompt-text-unavailable>{t("chat.breakdown.textUnavailable")}</p>
      ) : (
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the text scrolls, so the keyboard must reach it.
        <pre tabIndex={0}>{text}</pre>
      )}
      {copyError != null && <ErrorMessage error={copyError} />}
    </section>
  );
}
