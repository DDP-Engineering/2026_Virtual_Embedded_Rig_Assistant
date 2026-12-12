import type { SessionEvent, SessionState, TerminalReady } from "@vera/shared";

/** Keep the recent conversation below the local transport limit, even with heavily escaped text. */
export function terminalHistory(
  items: SessionState["items"],
  project: (event: SessionEvent) => SessionEvent,
  scrub: (text: string) => string,
): TerminalReady["history"] {
  const history: NonNullable<TerminalReady["history"]> = [];
  let remaining = 512 * 1024;
  for (let i = items.length - 1; i >= 0 && remaining > 0 && history.length < 500; i--) {
    const item = items[i];
    if (!item || (item.kind !== "user" && item.kind !== "assistant") || !item.text) continue;
    if (item.kind === "user" && item.pending) continue;
    const event = project(
      item.kind === "user"
        ? { type: "message.user", messageId: item.id, text: item.text }
        : { type: "message.done", messageId: item.id, text: item.text, citations: [] },
    );
    if (event.type !== "message.user" && event.type !== "message.done") continue;
    const text = scrub(event.text);
    history.push({ role: item.kind, text: text.length > remaining ? "…" + text.slice(-remaining) : text });
    remaining -= text.length;
  }
  return history.reverse();
}
