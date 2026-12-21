import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { api } from "../api/index.js";

export const activeCapturesKey = ["diagnostics.capture.active"] as const;
export const captureStatusKey = (workbenchId: string) => ["diagnostics.capture.status", workbenchId] as const;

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
