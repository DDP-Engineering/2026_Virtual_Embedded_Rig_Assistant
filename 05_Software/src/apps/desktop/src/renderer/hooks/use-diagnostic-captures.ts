// REQ-FUNC-c3ab7fe5
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { api } from "../api/index.js";

export const activeCapturesKey = ["diagnostics.capture.active"] as const;
export const captureStatusKey = (workbenchId: string) => ["diagnostics.capture.status", workbenchId] as const;

/**
 * The active diagnostic captures of every open workbench, kept current by the `diagnostics.capture` app
 * event, which also refreshes the capture status the workbench editor shows.
 */
export function useDiagnosticCaptures() {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: activeCapturesKey,
    queryFn: () => api.invoke("diagnostics.capture.active", {}),
  });
  useEffect(
    () =>
      api.subscribe("app", (event) => {
        if (event.type !== "diagnostics.capture") return;
        void client.invalidateQueries({ queryKey: activeCapturesKey });
        void client.invalidateQueries({ queryKey: captureStatusKey(event.workbenchId) });
      }),
    [client],
  );
  return query.data?.captures ?? [];
}
