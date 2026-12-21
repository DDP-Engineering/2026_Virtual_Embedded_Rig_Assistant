import { useQuery } from "@tanstack/react-query";
import { type HelpLanguage, type HelpPageSummary, helpLanguageSchema, parseRef } from "@vera/shared";
import { createContext, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../api/index.js";
import { ErrorMessage } from "./error-message.js";
import { Pager, usePaged } from "./pager.js";
import { Markdown } from "./session/markdown.js";

export function helpLanguage(language: string | undefined): HelpLanguage {
  return helpLanguageSchema.catch("en").parse(language);
}

export function pluginHelpKey(id: string): string {
  return `plugin/${id}`;
}

export function helpCitationKey(ref: string): string | undefined {
  const parsed = parseRef(ref);
  if (parsed?.kind !== "help") return undefined;
  const key = "plugin" in parsed ? pluginHelpKey(parsed.plugin) : parsed.page;
  return parsed.language ? `${key}#lang=${parsed.language}` : key;
}

export const HelpContext = createContext<((page: string) => void) | undefined>(undefined);

export function HelpView({ page, open }: { page: string; open: (page: string) => void }) {
  const { t, i18n } = useTranslation();
  const [pageKey = page, citedLanguage] = page.split("#lang=");
  const language = helpLanguage(citedLanguage ?? i18n.resolvedLanguage ?? i18n.language);
  const plugin = pageKey.startsWith("plugin/") ? pageKey.slice("plugin/".length) : undefined;
  const navigate = useCallback(
    (key: string) => open(citedLanguage ? `${key}#lang=${language}` : key),
    [open, citedLanguage, language],
  );
  const list = useQuery({
    queryKey: ["help.list", language],
    queryFn: () => api.invoke("help.list", { language }),
  });
  const content = useQuery({
    queryKey: ["help.read", pageKey, language],
    queryFn: () =>
      api.invoke("help.read", plugin === undefined ? { page: pageKey, language } : { plugin, language }),
  });
  const link = useCallback(
    (href: string) => {
      const target = /^([a-z0-9][a-z0-9-]{0,63})\.md(?:#.*)?$/.exec(href)?.[1];
      return target ? { page: target, open: () => navigate(target) } : undefined;
    },
    [navigate],
  );
  const pages = list.data?.filter((entry) => !entry.plugin) ?? [];
  const plugins = list.data?.filter((entry) => entry.plugin) ?? [];
  const paged = usePaged(plugins);
  const entry = (summary: HelpPageSummary) => {
    const key = summary.plugin ? pluginHelpKey(summary.plugin) : summary.page;
    return (
      <li key={key}>
        <button
          type="button"
          data-help-page={key}
          aria-current={key === pageKey ? "page" : undefined}
          lang={summary.language}
          onClick={() => navigate(key)}
        >
          {summary.title}
        </button>
      </li>
    );
  };
  return (
    <div className="help-view" data-help-view>
      <article className="help-page" data-help-current={pageKey} lang={content.data?.language}>
        {content.isError ? (
          <ErrorMessage error={content.error} />
        ) : (
          content.data && <Markdown text={content.data.content} link={link} />
        )}
      </article>
      <nav className="help-pages" aria-label={t("help.pages")}>
        {list.isError && <ErrorMessage error={list.error} />}
        <ul>{pages.map(entry)}</ul>
        {plugins.length > 0 && (
          <>
            <h3>{t("help.plugins")}</h3>
            <ul data-help-plugins>{paged.rows.map(entry)}</ul>
            <Pager {...paged.pager} />
          </>
        )}
      </nav>
    </div>
  );
}
