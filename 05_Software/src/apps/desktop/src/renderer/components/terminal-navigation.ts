import { createContext } from "react";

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
