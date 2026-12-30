import type { OpenAiRateLimitGroup, OpenAiRateLimitsSnapshot } from "@vera/shared";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../api/index.js";
import { dateLocale } from "../../lib/date-locale.js";

export function OpenAiRateLimits({ modelRef }: { modelRef: string }) {
  const { t, i18n } = useTranslation();
  const [snapshot, setSnapshot] = useState<OpenAiRateLimitsSnapshot | null>(null);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let generation = 0;
    function read() {
      const current = ++generation;
      void api.invoke("providers.openaiRateLimits", { modelRef }).then(
        (result) => {
          if (generation === current) setSnapshot(result);
        },
        () => {
          if (generation === current) setSnapshot(null);
        },
      );
    }
    const unsubscribe = api.subscribe("app", (event) => {
      if (event.type !== "provider.openaiRateLimits.changed") return;
      if (event.modelRef === undefined) setSnapshot(null);
      else if (event.modelRef !== modelRef) return;
      read();
    });
    read();
    return () => {
      generation++;
      unsubscribe();
    };
  }, [modelRef]);
  useEffect(() => {
    if (!snapshot) return;
    const resetTimes = [
      snapshot.requests?.resetsAt,
      snapshot.tokens?.resetsAt,
      snapshot.projectTokens?.resetsAt,
    ];
    let timer: ReturnType<typeof setTimeout> | undefined;
    function schedule() {
      const current = Date.now();
      setNow(current);
      const next = Math.min(...resetTimes.filter((at): at is number => at !== undefined && at > current));
      if (next !== Infinity) timer = setTimeout(schedule, Math.min(next - current, 2_147_483_647));
    }
    schedule();
    return () => clearTimeout(timer);
  }, [snapshot]);
  if (!snapshot) return <p>{t("chat.providerLimitsUnavailable")}</p>;

  const language = i18n.resolvedLanguage ?? i18n.language;
  const date = new Intl.DateTimeFormat(dateLocale(language), { dateStyle: "medium", timeStyle: "medium" });
  const number = new Intl.NumberFormat(language);
  const group = (title: string, value: OpenAiRateLimitGroup | undefined) =>
    value && (
      <div className="usage-group">
        <h5>{title}</h5>
        {value.resetsAt !== undefined && value.resetsAt <= now && <p>{t("chat.openaiRateStale")}</p>}
        <dl>
          {value.limit !== undefined && row(t("chat.openaiRateLimit"), number.format(value.limit))}
          {value.remaining !== undefined &&
            row(t("chat.openaiRateRemaining"), number.format(value.remaining))}
          {value.resetsAt !== undefined && row(t("chat.openaiRateReset"), date.format(value.resetsAt))}
        </dl>
      </div>
    );
  return (
    <>
      <h4>{t("chat.openaiRateSnapshot")}</h4>
      <dl>
        {row(t("chat.openaiRateModel"), modelRef.slice("openai/".length))}
        {row(t("chat.openaiRateObserved"), date.format(snapshot.observedAt))}
      </dl>
      <div className="usage-groups">
        {group(t("chat.openaiRateRequests"), snapshot.requests)}
        {group(t("chat.openaiRateTokens"), snapshot.tokens)}
        {group(t("chat.openaiRateProjectTokens"), snapshot.projectTokens)}
      </div>
    </>
  );
}

function row(label: string, value: string) {
  return (
    <div className="usage-row">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
