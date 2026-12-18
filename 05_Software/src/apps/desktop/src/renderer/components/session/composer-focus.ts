/**
 * Puts focus in the message box after a card's decision, when focus is still on that card or was lost
 * with a control the decision removed. Focus the user moved elsewhere meanwhile stays where it is.
 */
export function returnFocusToComposer(card: Element | null | undefined): void {
  const active = document.activeElement;
  if (active && active !== document.body && !card?.contains(active)) return;
  document.querySelector<HTMLTextAreaElement>("#chat-message:not(:disabled)")?.focus();
}
