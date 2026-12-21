import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { api } from "../api/index.js";

const key = ["session.activity"] as const;
export const unreadActivityKey = ["session.activity.unread"] as const;

export function useSessionActivity() {
  const client = useQueryClient();
  const query = useQuery({ queryKey: key, queryFn: () => api.invoke("session.activity", {}) });
  useEffect(
    () =>
      api.subscribe("app", (event) => {
        if (event.type !== "session.activity") return;
        for (const queryKey of [key, unreadActivityKey]) {
          const filter = { queryKey, exact: true };
          void client.cancelQueries(filter).then(() => client.invalidateQueries(filter));
        }
        void client.invalidateQueries({ queryKey: ["session.list"] });
      }),
    [client],
  );
  return query;
}
