import { type AdvancedKey, type AdvancedValueOf, resolveAdvanced, type StoredAdvanced } from "@vera/shared";
import { useSyncExternalStore } from "react";

let current: StoredAdvanced;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export function setAppAdvanced(next: StoredAdvanced): void {
  if (JSON.stringify(next) === JSON.stringify(current)) return;
  current = next;
  for (const listener of listeners) listener();
}

export function appAdvancedValue<K extends AdvancedKey>(key: K): AdvancedValueOf<K> {
  return resolveAdvanced(key, { app: current }).value;
}

export function useAppAdvanced<K extends AdvancedKey>(key: K): AdvancedValueOf<K> {
  const stored = useSyncExternalStore(subscribe, () => current);
  return resolveAdvanced(key, { app: stored }).value;
}
