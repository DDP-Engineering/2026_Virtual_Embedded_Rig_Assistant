import type { SessionEvent } from "@vera/shared";
import { previewCopy, turnFailureText } from "./terminal-copy.js";

/** Writes control characters of the model or a tool out instead of sending them to the terminal. */
const visible = (text: string) =>
  text.replace(/\r(?!\n)|[^\P{Cc}\t\n\r]/gu, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

const short = (text: string) => (text.length > 200 ? `${text.slice(0, 199)}…` : text);

/** Prints the events of a run as text for a person: the answer as it arrives and one line per tool and decision. */
export function prettyEvents(
  sessionId: string,
  write: (text: string) => void,
): (event: SessionEvent) => void {
  // Tools can run in parallel, so a result names its tool.
  const tools = new Map<string, string>();
  let streaming: string | undefined;
  let failure: Extract<SessionEvent, { type: "error" }> | undefined;
  write(`Session ${sessionId}\n`);
  const endLine = () => {
    if (streaming !== undefined) write("\n");
    streaming = undefined;
  };
  const line = (text: string) => {
    endLine();
    write(`${visible(text)}\n`);
  };
  return (event) => {
    switch (event.type) {
      case "message.delta":
        if (streaming !== event.messageId) endLine();
        streaming = event.messageId;
        write(visible(event.text));
        break;
      case "message.done":
        if (streaming !== event.messageId && event.text) line(event.text);
        else endLine();
        break;
      case "tool.started":
        tools.set(event.callId, event.name);
        line(`> ${event.name} ${short(JSON.stringify(event.args))}`);
        break;
      case "tool.done":
        // A result can be a whole file as JSON; the answer says what matters of it.
        line(
          `  ${tools.get(event.callId) ?? "tool"} ${event.ok ? "ok" : `failed: ${short(event.summary.split(/\r?\n/, 1)[0] ?? "")}`}`,
        );
        break;
      case "approval.decided":
        line(`  ${event.decision} by ${event.by}`);
        break;
      case "error":
        failure = event;
        break;
      case "turn.done":
        if (event.stopReason === "end") endLine();
        else if (event.stopReason === "aborted") line(previewCopy.en.cancelled);
        else if (event.stopReason === "limit" && !failure) line(previewCopy.en.limit);
        else line(turnFailureText("en", failure));
        break;
    }
  };
}
