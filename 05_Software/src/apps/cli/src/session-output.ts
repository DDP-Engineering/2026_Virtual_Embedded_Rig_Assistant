import type { SessionEvent } from "@vera/shared";

/** Session events print as recorded; an error whose message key holds a stored secret names its code instead. */
export function sessionOutput(event: SessionEvent, protect: (s: string) => string): SessionEvent {
  if (event.type === "error" && protect(event.messageKey) !== event.messageKey)
    return { ...event, messageKey: `errors.${event.code}` };
  return event;
}
