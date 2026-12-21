import { createContext, type ReactNode, useContext, useMemo } from "react";
import { useSessionEvents } from "./use-session-events.js";

type SessionEvents = ReturnType<typeof useSessionEvents>;
const SessionViewContext = createContext<
  { id: string | undefined; workbenchId: string | undefined; value: SessionEvents } | undefined
>(undefined);
function unchanged() {}

export function SessionViewProvider({
  id,
  workbenchId,
  changed,
  children,
}: {
  id: string | undefined;
  workbenchId: string | undefined;
  changed: () => void;
  children?: ReactNode;
}) {
  const { view, error, retry, projection } = useSessionEvents(id, changed, workbenchId);
  const shared = useMemo(
    () => ({ id, workbenchId, value: { view, error, retry, projection } }),
    [id, workbenchId, view, error, retry, projection],
  );
  return <SessionViewContext.Provider value={shared}>{children}</SessionViewContext.Provider>;
}

export function useSessionView(
  id: string | undefined,
  changed: () => void = unchanged,
  workbenchId?: string,
): SessionEvents {
  const shared = useContext(SessionViewContext);
  const reuse =
    shared !== undefined &&
    shared.id === id &&
    (workbenchId === undefined || shared.workbenchId === workbenchId);
  const own = useSessionEvents(reuse ? undefined : id, changed, workbenchId);
  return reuse ? shared.value : own;
}
