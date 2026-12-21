export function returnFocusToComposer(card: Element | null | undefined): void {
  const active = document.activeElement;
  if (active && active !== document.body && !card?.contains(active)) return;
  document.querySelector<HTMLTextAreaElement>("#chat-message:not(:disabled)")?.focus();
}
