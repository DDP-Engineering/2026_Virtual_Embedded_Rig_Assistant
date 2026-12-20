import { useQuery } from "@tanstack/react-query";
import { isMiniMaxPlan, modelReferenceSchema, type SessionState } from "@vera/shared";
import { X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../api/index.js";
import { ErrorMessage } from "../error-message.js";
import { ContextBreakdown } from "./context-breakdown.js";
import { MiniMaxQuota } from "./minimax-quota.js";
import { OpenAiRateLimits } from "./openai-rate-limits.js";
import { UsageMeter } from "./usage-meter.js";

/** The context indicator opens independent context, recorded token and provider sections. */
export function SessionInspector({
  state,
  sessionId,
  defaultModelRef,
  close,
}: {
  state: SessionState;
  /** Lets the Breakdown view read the latest request's prompt text. */
  sessionId?: string | undefined;
  defaultModelRef?: string | null | undefined;
  close: () => void;
}) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const tabs = useId();
  const [view, setView] = useState<"summary" | "breakdown">("summary");
  useEffect(() => {
    const origin = document.activeElement as HTMLElement | null;
    const element = dialog.current;
    element?.showModal();
    return () => {
      element?.close();
      if (origin?.isConnected) origin.focus();
    };
  }, []);
  const modelRef = modelReferenceSchema.safeParse(state.modelRef ?? defaultModelRef).data;
  const provider = modelRef?.split("/", 1)[0];
  return (
    <dialog
      ref={dialog}
      className="pinned-dialog session-inspector"
      aria-labelledby={title}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <header>
        <h2 id={title}>{t("chat.usageAndLimits")}</h2>
        <button type="button" aria-label={t("panel.close")} onClick={close}>
          <X aria-hidden="true" />
        </button>
      </header>
      <div className="session-inspector-body">
        <section>
          <div className="usage-inline context-view-heading">
            <h3>{t("chat.modelContext")}</h3>
            <div className="context-view-tabs" role="tablist" aria-label={t("chat.modelContext")}>
              {(["summary", "breakdown"] as const).map((name) => (
                <button
                  key={name}
                  type="button"
                  role="tab"
                  id={`${tabs}-${name}`}
                  aria-selected={view === name}
                  aria-controls={`${tabs}-panel`}
                  onClick={() => setView(name)}
                >
                  {name === "summary" ? t("chat.breakdown.summaryTab") : t("chat.breakdown.breakdownTab")}
                </button>
              ))}
            </div>
          </div>
          <div role="tabpanel" id={`${tabs}-panel`} aria-labelledby={`${tabs}-${view}`}>
            {view === "summary" ? (
              <UsageMeter state={state} />
            ) : (
              <ContextBreakdown state={state} sessionId={sessionId} />
            )}
          </div>
        </section>
        <SessionUsage turns={state.turns} compaction={state.recordedCompactionUsage} />
        <ProviderLimits key={provider} provider={provider} modelRef={modelRef} />
      </div>
      <footer>
        <button type="button" data-action="close-inspector" onClick={close}>
          {t("panel.close")}
        </button>
      </footer>
    </dialog>
  );
}

type Turn = SessionState["turns"][number];
type Counts = NonNullable<Turn["recordedUsage"]>;

function SessionUsage({
  turns,
  compaction,
}: {
  turns: SessionState["turns"];
  compaction: Counts | undefined;
}) {
  const { t, i18n } = useTranslation();
  const number = new Intl.NumberFormat(i18n.resolvedLanguage ?? i18n.language);
  const total = useMemo(() => {
    let counts = compaction ? { ...compaction } : undefined;
    for (const turn of turns) {
      const usage = turn.recordedUsage;
      if (!usage) continue;
      counts ??= { inputTokens: 0, outputTokens: 0 };
      counts.inputTokens += usage.inputTokens;
      counts.outputTokens += usage.outputTokens;
    }
    return counts;
  }, [turns, compaction]);
  const rows = (counts: Counts) => (
    <dl>
      <div className="usage-row">
        <dt>{t("chat.usageInputTokens")}</dt>
        <dd>{number.format(counts.inputTokens)}</dd>
      </div>
      <div className="usage-row">
        <dt>{t("chat.usageOutputTokens")}</dt>
        <dd>{number.format(counts.outputTokens)}</dd>
      </div>
    </dl>
  );
  const latest = turns.at(-1)?.recordedUsage;
  return (
    <section>
      <h3>{t("chat.sessionUsage")}</h3>
      <div className="usage-groups">
        <div className="usage-group">
          <h4>{t("chat.recordedUsage")}</h4>
          {total ? rows(total) : <p>{t("chat.recordedUsageUnavailable")}</p>}
        </div>
        <div className="usage-group">
          <h4>{t("chat.latestTurnUsage")}</h4>
          {latest ? rows(latest) : <p>{t("chat.turnUsageUnavailable")}</p>}
        </div>
      </div>
    </section>
  );
}

function ProviderLimits({
  provider,
  modelRef,
}: {
  provider: string | undefined;
  modelRef: string | undefined;
}) {
  const { t } = useTranslation();
  const [failure, setFailure] = useState<unknown>();
  const custom = provider?.startsWith("custom:") === true;
  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: ["providers.list"],
    queryFn: () => api.invoke("providers.list", {}),
    enabled: custom,
  });
  useEffect(() => {
    if (!custom) return;
    return api.subscribe("app", (event) => {
      if (event.type === "settings.changed") void refetch();
    });
  }, [custom, refetch]);
  const connection = data?.custom.find(({ id }) => id === provider);
  const name =
    provider === "chatgpt"
      ? t("chatgpt.title")
      : provider === "openai"
        ? t("chat.openaiApiKey")
        : (connection?.name ?? provider ?? t("chat.noActiveConnection"));
  return (
    <section>
      <div className="usage-inline provider-limits-heading">
        <h3>
          {t("chat.providerLimits")} · {name}
        </h3>
        {provider === "chatgpt" && (
          <button
            type="button"
            onClick={() => {
              setFailure(undefined);
              void api
                .invoke("app.openExternal", { url: "https://chatgpt.com/settings/usage", confirmed: true })
                .catch(setFailure);
            }}
          >
            {t("chat.viewChatgptUsage")}
          </button>
        )}
      </div>
      {provider === "chatgpt" ? null : provider === "openai" && modelRef ? (
        <OpenAiRateLimits key={modelRef} modelRef={modelRef} />
      ) : custom && !data && isFetching ? (
        <p role="status">{t("chat.providerLimitsLoading")}</p>
      ) : custom && !data && isError ? (
        <>
          <p role="status">{t("chat.providerLimitsLookupFailed")}</p>
          <button type="button" onClick={() => void refetch()}>
            {t("chat.miniMaxRetry")}
          </button>
        </>
      ) : connection && isMiniMaxPlan(connection.preset) ? (
        <MiniMaxQuota id={connection.id} />
      ) : (
        <p>{t("chat.providerLimitsUnavailable")}</p>
      )}
      {failure != null && <ErrorMessage error={failure} />}
    </section>
  );
}
