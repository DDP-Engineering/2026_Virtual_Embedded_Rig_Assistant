import type { Settings } from "@vera/shared";
import { useSyncExternalStore } from "react";

export type AppearancePreview = Partial<
  Pick<Settings, "language" | "theme" | "textScale" | "chatFontSize" | "codeFontSize">
>;

let current: AppearancePreview | undefined;
const listeners = new Set<() => void>();

export function setAppearancePreview(next: AppearancePreview | undefined): void {
  const value = next && Object.keys(next).length ? next : undefined;
  if (JSON.stringify(value) === JSON.stringify(current)) return;
  current = value;
  for (const listener of listeners) listener();
}

export function useAppearancePreview(): AppearancePreview | undefined {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );
}
