export const contextWindow = 65536;
export const maxOutputTokens = 16384;

export const rules = Object.freeze({
  old: "Before editing a file, say in one sentence what you will change. Edits may need the user's approval.",
  current:
    "Before editing, inspect relevant files and project instructions, say what you will change in one sentence, and get approval when required. After the last edit, run the smallest check that verifies the requested outcome. For documentation, review the diff and check references. If your edit breaks a check, fix it and rerun it. Report what you verified and explain what remains unverified.",
});

/** Changes only the editing rule in an outgoing VERA Chat Completions request. */
export function preparePrompt(body, variant) {
  if (!Object.hasOwn(rules, variant)) throw Error("Unknown editing-rule variant");
  const budget = body.max_completion_tokens ?? body.max_tokens;
  if (budget !== maxOutputTokens) throw Error("Expected the configured 16384-token output budget");
  const system = body.messages?.filter((message) => message.role === "system");
  if (system?.length !== 1 || typeof system[0].content !== "string")
    throw Error("Expected one text system message from VERA");
  const text = system[0].content;
  if (text.split(rules.current).length !== 2 || text.includes(rules.old))
    throw Error("Expected exactly one current editing rule");
  if (variant === "old") system[0].content = text.replace(rules.current, () => rules.old);
}
