import { createContext, type ReactNode, useContext } from "react";
import { createPortal } from "react-dom";

export const ViewerToolbarTarget = createContext<HTMLElement | null>(null);

export function ViewerToolbar({ children }: { children: ReactNode }) {
  const target = useContext(ViewerToolbarTarget);
  return target ? createPortal(children, target) : children;
}
