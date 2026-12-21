import { createContext, useContext } from "react";
import type { useImageDrafts } from "../../hooks/image-drafts.js";

export interface Attachments extends Partial<ReturnType<typeof useImageDrafts>> {
  attachImage?: ((path: string) => void) | undefined;
  list(sessionId: string): readonly string[];
  remove(sessionId: string, path: string): void;
  clear(sessionId: string, paths: readonly string[]): void;
  attach?: ((path: string) => void) | undefined;
  full: boolean;
}
export const AttachmentsContext = createContext<Attachments | undefined>(undefined);
export const useAttachments = () => useContext(AttachmentsContext);
