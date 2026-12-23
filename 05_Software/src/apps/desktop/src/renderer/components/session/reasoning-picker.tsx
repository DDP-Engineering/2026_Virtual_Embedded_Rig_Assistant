import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { SessionState } from "@vera/shared";
import { Brain } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { api } from "../../api/index.js";
import { ErrorMessage } from "../error-message.js";

export function useReasoningNames(): Record<string, string> {
  const { t } = useTranslation();
  return {
    off: t("discovery.off"),
    on: t("discovery.on"),
    low: t("discovery.low"),
    medium: t("discovery.medium"),
    high: t("discovery.high"),
    xhigh: t("discovery.xhigh"),
    none: t("chat.reasoningNone"),
    minimal: t("chat.reasoningMinimal"),
    max: t("chat.reasoningMax"),
    ultra: t("chat.reasoningUltra"),
  };
}

export function ReasoningPicker({
  sessionId,
  state,
  disabled,
  draftModel,
  draftReasoning,
  stageReasoning,
  catalogVersion,
  noticeHost,
}: {
  sessionId: string;
  state: Pick<SessionState, "modelRef" | "reasoning">;
  disabled: boolean;
  draftModel?: string | null | undefined;
  draftReasoning?: string | null | undefined;
  stageReasoning?: ((reasoning: string | null) => void) | undefined;
  catalogVersion: number;
  noticeHost: HTMLDivElement | null;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<unknown>();
  const workbench = useQuery({
    queryKey: ["workbench.active"],
    queryFn: () => api.invoke("workbench.config.get", {}),
  });
  const settings = useQuery({ queryKey: ["app.settings"], queryFn: () => api.getSettings() });
  const selectedModel = draftModel === undefined ? state.modelRef : draftModel;
  const configured =
    selectedModel ?? workbench.data?.config.agent.model ?? settings.data?.settings.defaultModel;
  const key = ["session.reasoning", sessionId, configured, settings.dataUpdatedAt, catalogVersion];
  const metadata = useQuery({
    queryKey: key,
    enabled: !!configured && !saving,
    queryFn: () =>
      api.invoke("session.reasoning.get", {
        sessionId,
        ...(draftModel !== undefined && { modelRef: draftModel }),
      }),
  });
  const { refetch } = metadata;
  const observed = useRef(state.reasoning);
  useEffect(() => {
    if (observed.current === state.reasoning) return;
    observed.current = state.reasoning;
    if (configured) void refetch();
  }, [state.reasoning, configured, refetch]);
  const names = useReasoningNames();
  const error = metadata.error ?? failure;
  const notice =
    error != null && noticeHost ? createPortal(<ErrorMessage error={error} />, noticeHost) : null;
  const details = metadata.data;
  const unavailableDraft =
    draftReasoning && !details?.options.includes(draftReasoning) ? draftReasoning : undefined;
  if (!details || (!details.options.length && !unavailableDraft)) return notice;
  return (
    <>
      <label className="composer-reasoning" title={t("chat.reasoningLevel")}>
        <Brain aria-hidden="true" />
        <span className="sr-only">{t("chat.reasoningLevel")}</span>
        <select
          data-reasoning-picker
          value={(draftReasoning === undefined ? details.selected : draftReasoning) ?? ""}
          disabled={disabled || saving || metadata.isError}
          onChange={(event) => {
            const reasoning = event.currentTarget.value || null;
            if (stageReasoning) {
              stageReasoning(reasoning);
              return;
            }
            const modelRef = details.modelRef;
            setSaving(true);
            setFailure(undefined);
            void (async () => {
              try {
                await client.cancelQueries({ queryKey: key, exact: true });
                const value = await api.invoke("session.reasoning.set", { sessionId, modelRef, reasoning });
                client.setQueryData(key, value);
              } catch (error) {
                setFailure(error);
              } finally {
                setSaving(false);
              }
            })();
          }}
        >
          <option value="">{t("chat.reasoningDefault")}</option>
          {unavailableDraft && (
            <option value={unavailableDraft} disabled>
              {names[unavailableDraft] ?? unavailableDraft}
            </option>
          )}
          {details.options.map((value) => (
            <option key={value} value={value}>
              {names[value] ?? value}
            </option>
          ))}
        </select>
      </label>
      {notice}
    </>
  );
}
