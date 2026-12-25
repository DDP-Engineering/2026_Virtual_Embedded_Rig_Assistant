export type Draft = { text: string; revision: number };
export const drafts = new Map<string, Draft>();
export const draftUpdates = new EventTarget();

export const draftKeyOf = (workbenchId: string, sessionId: string) => `${workbenchId}/${sessionId}`;

/** Puts a text into the message box of a session, unless the user has already written something there. */
export function fillEmptyDraft(workbenchId: string, sessionId: string, text: string): void {
  const key = draftKeyOf(workbenchId, sessionId);
  const current = drafts.get(key);
  if (!text.trim() || current?.text) return;
  drafts.set(key, { text, revision: (current?.revision ?? 0) + 1 });
  draftUpdates.dispatchEvent(new Event(key));
}
