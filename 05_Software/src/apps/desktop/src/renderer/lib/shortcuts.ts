import {
  commandBindings,
  type ShortcutCommand,
  type ShortcutOverrides,
  shortcutCommands,
} from "@vera/shared";
import { createContext } from "react";
export const ShortcutContext = createContext<ShortcutOverrides | undefined>(undefined);

export function globalShortcutBlocked(event: KeyboardEvent, allowModifiers = false): boolean {
  return (
    event.defaultPrevented ||
    event.repeat ||
    event.isComposing ||
    event.getModifierState("AltGraph") ||
    (!allowModifiers && (event.altKey || event.shiftKey)) ||
    !!document.querySelector("dialog[open]") ||
    (event.target instanceof Element && !!event.target.closest("[data-shortcut-capture]"))
  );
}
export function bindingFromEvent(event: KeyboardEvent): string | undefined {
  if (
    (!event.ctrlKey && !event.metaKey) ||
    (event.ctrlKey && event.metaKey) ||
    event.isComposing ||
    event.getModifierState("AltGraph")
  )
    return;
  let key = event.key;
  const shifted: Record<string, string> = {
    "!": "1",
    "@": "2",
    "#": "3",
    $: "4",
    "%": "5",
    "^": "6",
    "&": "7",
    "*": "8",
    "(": "9",
    ")": "0",
    "<": ",",
    "?": "/",
  };
  if (!event.code && event.shiftKey) key = shifted[key] ?? key;
  if (/^Digit[0-9]$/.test(event.code)) key = event.code.slice(-1);
  else if (event.code === "Comma") key = ",";
  else if (event.code === "Slash") key = "/";
  if (!/^[a-z0-9,/]$/i.test(key)) return;
  return `Mod+${event.altKey ? "Alt+" : ""}${event.shiftKey ? "Shift+" : ""}${key.toUpperCase()}`;
}
export function shortcutCommand(
  event: KeyboardEvent,
  bindings?: ShortcutOverrides,
): ShortcutCommand | undefined {
  if (globalShortcutBlocked(event, true)) return;
  const binding = bindingFromEvent(event);
  return binding
    ? shortcutCommands.find((command) => commandBindings(command, bindings).includes(binding))
    : undefined;
}
export function displayBinding(binding: string): string {
  return binding.replace("Mod", "Ctrl");
}
export function reorderOffset(event: {
  key: string;
  altKey: boolean;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  nativeEvent: KeyboardEvent;
}): -1 | 1 | undefined {
  if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing)
    return;
  return event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : undefined;
}
