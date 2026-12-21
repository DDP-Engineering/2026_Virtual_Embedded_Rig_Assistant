import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../api/index.js";
import type { ToolItem } from "./transcript-projection.js";

const REFRESH_MS = 1000;
const PREVIEW_LINES = 6;
export const LIVE_PROGRAM_TOOLS = new Set(["run_command", "run_program"]);

export function RunningCommand({ workbenchId, item }: { workbenchId: string; item: ToolItem }) {
  const { t } = useTranslation();
  const runs = useQuery({
    queryKey: ["runs", workbenchId],
    queryFn: () => api.invoke("runs.list", { workbenchId }),
    staleTime: 0,
    refetchInterval: REFRESH_MS,
  });
  const run = runs.data?.runs.find((entry) => entry.toolCallId === item.id && entry.state === "running");
  const runId = run?.id;
  const log = useQuery({
    queryKey: ["run-log", workbenchId, runId, "running-card"],
    queryFn: async () => {
      if (!runId) throw new Error("no run");
      return api.invoke("runs.log", { workbenchId, id: runId, preview: true });
    },
    enabled: !!runId,
    staleTime: 0,
    refetchInterval: REFRESH_MS,
  });
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!runId) return;
    const timer = setInterval(() => setNow(Date.now()), REFRESH_MS);
    return () => clearInterval(timer);
  }, [runId]);
  if (!run) return null;
  const seconds = Math.max(0, Math.floor((now - Date.parse(run.startedAt)) / 1000));
  const tail = log.data?.text.replace(/\r\n?/g, "\n").trimEnd().split("\n").slice(-PREVIEW_LINES).join("\n");
  return (
    <div className="running-command" data-running-command={run.id}>
      <p className="muted">{t("toolActivity.runningFor", { seconds })}</p>
      {tail && <pre>{tail}</pre>}
    </div>
  );
}
