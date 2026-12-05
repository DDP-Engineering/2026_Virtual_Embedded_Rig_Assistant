import { createContext } from "react";

/** Workbench-scoped terminal reveal requests, shared by chat and the terminal panel. */
export const TerminalNavigation = createContext<
  | {
      workbenchId: string;
      available: boolean;
      active?: string | undefined;
      remember?(id: string | undefined): void;
      target?: { id: string; fresh?: boolean } | undefined;
      reveal(id: string, fresh?: boolean): void;
    }
  | undefined
>(undefined);
