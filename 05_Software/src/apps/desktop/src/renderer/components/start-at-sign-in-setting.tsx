import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../api/index.js";
import { ErrorMessage } from "./error-message.js";
import { useSettingsDraft } from "./settings-page-header.js";

const stateKey = ["app.settings.startAtSignIn"];

export function useStartAtSignInDraft() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const state = useQuery({
    queryKey: stateKey,
    queryFn: () => api.invoke("app.settings.startAtSignIn.get", {}),
    // The user can also change it in the settings of the system.
    staleTime: 0,
    networkMode: "always",
  });
  const { draft, dirty, set, reset } = useSettingsDraft({ enabled: state.data?.enabled === true });
  const [error, setError] = useState<unknown>();
  return {
    dirty,
    set: (enabled: boolean) => set({ enabled }),
    read: () => void state.refetch(),
    reset() {
      reset();
      setError(undefined);
    },
    async save() {
      if (!dirty) return;
      setError(undefined);
      try {
        const confirmed = await api.invoke("app.settings.startAtSignIn.set", { enabled: draft.enabled });
        await client.cancelQueries({ queryKey: stateKey });
        client.setQueryData(stateKey, confirmed);
      } catch (failure) {
        setError(failure);
      }
    },
    field: (disabled: boolean, change: (enabled: boolean) => void) => (
      <>
        {state.data?.available && (
          <label>
            {t("privacy.startAtSignIn")}
            <input
              id="start-at-sign-in"
              type="checkbox"
              role="switch"
              checked={draft.enabled}
              aria-checked={draft.enabled}
              disabled={disabled}
              onChange={(event) => change(event.currentTarget.checked)}
            />
          </label>
        )}
        {state.isError && (
          <>
            <ErrorMessage error={state.error} />
            <button type="button" onClick={() => void state.refetch()}>
              {t("settings.retry")}
            </button>
          </>
        )}
        {error !== undefined && <ErrorMessage error={error} />}
      </>
    ),
  };
}
