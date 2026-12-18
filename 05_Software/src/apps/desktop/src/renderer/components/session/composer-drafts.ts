/**
 * Typed text per session, for the life of the window: the composer unmounts when the user opens another
 * session, Settings, Help or Plugins, and a long prompt must still be there on the way back.
 */
export type Draft = { text: string; revision: number };
export const drafts = new Map<string, Draft>();
/** Dispatches an event named by the draft key whenever that session's draft changes outside its composer. */
export const draftUpdates = new EventTarget();

export const draftKeyOf = (workbenchId: string, sessionId: string) => `${workbenchId}/${sessionId}`;

/**
 * Stop withdraws the messages still waiting for delivery. Their text goes back into the composer, so
 * nothing the user typed is lost; a draft the user has started since is left alone.
 */
export function restoreWithdrawnText(workbenchId: string, sessionId: string, text: string): void {
  const key = draftKeyOf(workbenchId, sessionId);
  const current = drafts.get(key);
  if (!text.trim() || current?.text) return;
  drafts.set(key, { text, revision: (current?.revision ?? 0) + 1 });
  draftUpdates.dispatchEvent(new Event(key));
}
