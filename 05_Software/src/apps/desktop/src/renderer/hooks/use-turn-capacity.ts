import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { TurnCapacity } from "@vera/shared";
import { useCallback, useEffect } from "react";
import { api } from "../api/index.js";

const key = ["session.capacity"] as const;

export function useTurnCapacity(): { capacity: TurnCapacity | undefined; refused: (limit: number) => void } {
  const client = useQueryClient();
  const query = useQuery({ queryKey: key, queryFn: () => api.invoke("session.capacity", {}) });
  useEffect(
    () =>
      api.subscribe("app", (event) => {
        if (event.type === "session.capacity")
          client.setQueryData<TurnCapacity>(key, { active: event.active, limit: event.limit });
      }),
    [client],
  );
  const refused = useCallback(
    (limit: number) =>
      client.setQueryData<TurnCapacity>(key, (current) => ({
        active: Math.max(current?.active ?? 0, limit),
        limit,
      })),
    [client],
  );
  return { capacity: query.data, refused };
}
