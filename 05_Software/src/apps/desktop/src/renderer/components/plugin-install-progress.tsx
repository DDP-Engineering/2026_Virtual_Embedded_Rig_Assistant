import { useMutation } from "@tanstack/react-query";
import type { AppEvent, Request } from "@vera/shared";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../api/index.js";
import { ErrorMessage } from "./error-message.js";

type Progress = Extract<AppEvent, { type: "plugins.provision.progress" }>;

/** The current stage of a running dependency install, with cancellation for that plugin and scope. */
export function PluginInstallProgress({ id, workbenchId }: Request<"plugins.cancelProvision">) {
  const { t } = useTranslation();
  const [progress, setProgress] = useState<Progress>();
  useEffect(
    () =>
      api.subscribe("app", (event) => {
        if (
          event.type === "plugins.provision.progress" &&
          event.id === id &&
          event.workbenchId === workbenchId
        )
          setProgress(event);
      }),
    [id, workbenchId],
  );
  const cancel = useMutation({
    mutationFn: () => api.invoke("plugins.cancelProvision", { id, ...(workbenchId && { workbenchId }) }),
  });
  const stage = {
    queued: t("plugins.installQueued"),
    checking: t("plugins.checking"),
    installing: t("plugins.installingPrograms"),
    verifying: t("plugins.installVerifying"),
  }[progress?.stage ?? "queued"];
  return (
    <div className="workbench-actions">
      <span role="status">{progress?.program ? `${stage} · ${progress.program}` : stage}</span>
      <button type="button" disabled={cancel.isPending || cancel.isSuccess} onClick={() => cancel.mutate()}>
        {t("plugins.cancelInstall")}
      </button>
      {cancel.isError && <ErrorMessage error={cancel.error} />}
    </div>
  );
}
