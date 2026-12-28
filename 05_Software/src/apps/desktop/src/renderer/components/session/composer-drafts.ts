export type Draft = { text: string; revision: number };
export const drafts = new Map<string, Draft>();
export const draftUpdates = new EventTarget();

export const draftKeyOf = (workbenchId: string, sessionId: string) => `${workbenchId}/${sessionId}`;

/** Puts a text into the message box of a session, before what the user has written there since. */
export function restoreDraft(workbenchId: string, sessionId: string, text: string): void {
  const key = draftKeyOf(workbenchId, sessionId);
  const current = drafts.get(key);
  const written = current?.text ?? "";
  if (!text.trim() || written.includes(text)) return;
  drafts.set(key, {
    text: written.trim() ? `${text}\n\n${written}` : text,
    revision: (current?.revision ?? 0) + 1,
  });
  draftUpdates.dispatchEvent(new Event(key));
}
