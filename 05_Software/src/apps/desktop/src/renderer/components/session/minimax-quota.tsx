import type { MiniMaxQuotaResult, ProviderList } from "@vera/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../api/index.js";

type ConnectionId = ProviderList["custom"][number]["id"];
type QuotaWindow = Extract<MiniMaxQuotaResult, { status: "loaded" }>["fiveHour"];

/** A dialog-local observation; never retain values across a request or credential change. */
export function MiniMaxQuota({ id }: { id: ConnectionId }) {
  const { t, i18n } = useTranslation();
  const [quota, setQuota] = useState<MiniMaxQuotaResult>();
  const generation = useRef(0);
  const load = useCallback(() => {
    const current = ++generation.current;
    setQuota(undefined);
    void api.invoke("providers.minimaxQuota", { id, observationId: crypto.randomUUID() }).then(
      (result) => {
        if (current === generation.current) setQuota(result);
      },
      () => {
        if (current === generation.current) setQuota({ status: "failed" });
      },
    );
  }, [id]);
  useEffect(() => {
    const unsubscribe = api.subscribe("app", (event) => {
      if (event.type === "provider.quota.changed" && event.id === id) load();
    });
    load();
    return () => {
      generation.current++;
      unsubscribe();
    };
  }, [id, load]);

  const language = i18n.resolvedLanguage ?? i18n.language;
  const percent = new Intl.NumberFormat(language, { style: "percent", maximumFractionDigits: 6 });
  const date = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" });
  function windowRow(label: string, window: QuotaWindow) {
    if (!("usedPercent" in window)) {
      return (
        <div className="usage-row">
          <dt>{label}</dt>
          <dd>
            {window.status === "unlimited" ? t("chat.miniMaxNoLimit") : t("chat.miniMaxValueUnavailable")}
          </dd>
        </div>
      );
    }
    return (
      <div className="usage-row">
        <dt>{label}</dt>
        <dd>
          {window.status === "exhausted" && <div>{t("chat.miniMaxExhausted")}</div>}
          <div>
            {window.usedPercent === null
              ? t("chat.miniMaxUsedUnavailable")
              : t("chat.miniMaxUsed", { percent: percent.format(window.usedPercent / 100) })}
          </div>
          <div>
            {window.resetsAt === null
              ? t("chat.miniMaxResetUnavailable")
              : t("chat.miniMaxReset", { time: date.format(window.resetsAt) })}
          </div>
        </dd>
      </div>
    );
  }
  return (
    <>
      <div role="status">
        {!quota && <p>{t("chat.miniMaxLoading")}</p>}
        {quota?.status === "failed" && <p>{t("chat.miniMaxFailed")}</p>}
        {quota?.status === "loaded" && (
          <dl>
            {windowRow(t("chat.miniMaxFiveHour"), quota.fiveHour)}
            {windowRow(t("chat.miniMaxWeekly"), quota.weekly)}
          </dl>
        )}
      </div>
      {quota?.status === "failed" && (
        <button type="button" onClick={load}>
          {t("chat.miniMaxRetry")}
        </button>
      )}
    </>
  );
}
