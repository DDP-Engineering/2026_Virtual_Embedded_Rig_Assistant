import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../api/index.js";
import { useConfirmation } from "./confirmation-dialog.js";
import { ErrorMessage } from "./error-message.js";
import { useSettingsDraft } from "./settings-page-header.js";

const policyKey = ["app.settings.delegatedFullAccess"];

export function useDelegatedAccessDraft() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const { confirm, confirmation } = useConfirmation();
  const policy = useQuery({
    queryKey: policyKey,
    queryFn: () => api.invoke("app.settings.delegatedFullAccess.get", {}),
  });
  const { draft, dirty, set, reset } = useSettingsDraft({ enabled: policy.data?.enabled === true });
  const [error, setError] = useState<unknown>();
  return {
    dirty,
    confirm: () =>
      !dirty ||
      !draft.enabled ||
      confirm({
        title: t("settings.delegatedFullAccess"),
        message: t("settings.delegatedFullAccessWarning"),
        accept: t("settings.enableDelegatedFullAccess"),
      }),
    reset() {
      reset();
      setError(undefined);
    },
    async save() {
      if (!dirty) return;
      setError(undefined);
      try {
        const confirmed = await api.invoke(
          "app.settings.delegatedFullAccess.set",
          draft.enabled ? { enabled: true, acknowledged: true } : { enabled: false },
        );
        await client.cancelQueries({ queryKey: policyKey });
        client.setQueryData(policyKey, confirmed);
      } catch (failure) {
        setError(failure);
      }
    },
    field: (disabled: boolean) => (
      <div className="data-settings-group">
        <label className="flex items-center gap-2">
          <input
            id="delegated-full-access"
            type="checkbox"
            role="switch"
            checked={draft.enabled}
            aria-checked={draft.enabled}
            disabled={disabled || !policy.data}
            onChange={(event) => set({ enabled: event.currentTarget.checked })}
          />
          {t("settings.delegatedFullAccess")}
        </label>
        {policy.isError && (
          <>
            <ErrorMessage error={policy.error} />
            <button type="button" onClick={() => void policy.refetch()}>
              {t("settings.retry")}
            </button>
          </>
        )}
        {error !== undefined && <ErrorMessage error={error} />}
        {confirmation}
      </div>
    ),
  };
}
