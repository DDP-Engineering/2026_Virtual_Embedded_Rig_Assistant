import { nextStepSchema, nextStepsLimit } from "@vera/shared";

const start = "<vera-next-steps>";
const end = "</vera-next-steps>";

export const nextStepsInstruction =
  `At the end of your final reply, if there are useful follow-ups, append a separate block on a new line in this exact form: ${start}["Run the missing tests","Verify the result on Linux"]${end}. ` +
  "Use one to three short, distinct requests the user could send next, in the user's language. Base them on the actual turn, such as unfinished work or checks you could not run. Omit the block if there are no useful follow-ups. Finish the normal reply before the block. Never add it before a tool call or use it to imply that follow-up work already happened.";

/** Hold a possible delimiter across chunks and omit the auxiliary block from live chat text. */
export function nextStepsStream(): (delta: string) => string {
  let tail = "";
  let sealed = false;
  return (delta) => {
    if (sealed) return "";
    const text = tail + delta;
    const at = text.indexOf(start);
    if (at >= 0) {
      sealed = true;
      return text.slice(0, at);
    }
    let length = Math.min(text.length, start.length - 1);
    while (length > 0 && !start.startsWith(text.slice(-length))) length--;
    tail = length ? text.slice(-length) : "";
    return text.slice(0, text.length - length);
  };
}

/** Separate the final chat text from a bounded, validated list of suggestions. */
export function readNextSteps(reply: string): { text: string; nextSteps?: string[] } {
  const at = reply.indexOf(start);
  if (at < 0) return { text: reply };
  const text = reply.slice(0, at).trimEnd();
  const suffix = reply.slice(at + start.length).trimEnd();
  if (!text || suffix.length > 8192 || !suffix.endsWith(end)) return { text };
  try {
    const payload: unknown = JSON.parse(suffix.slice(0, -end.length));
    if (!Array.isArray(payload)) return { text };
    const steps = new Set<string>();
    for (const candidate of payload) {
      const step = nextStepSchema.safeParse(candidate);
      if (step.success) steps.add(step.data);
      if (steps.size === nextStepsLimit) break;
    }
    return steps.size ? { text, nextSteps: [...steps] } : { text };
  } catch {
    return { text };
  }
}
