const phrase = "Check the serial output before continuing.";
const keyDelayMs = 35;

/** Nearest-rank percentiles, in milliseconds. */
export function summarizeTyping(values) {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length || sorted.some((n) => !Number.isFinite(n) || n < 0))
    throw Error("invalid typing measurements");
  const rank = (p) => sorted[Math.ceil(sorted.length * p) - 1];
  return { median: rank(0.5), p95: rank(0.95), max: rank(1) };
}

/** Exercise a real textarea via Chromium keyboard events, never via fill for the measured text. */
export async function measureTyping(page) {
  const field = page.locator("#chat-message:not(:disabled)");
  await field.fill("");
  await field.focus();
  const probe = await field.evaluateHandle((node) => {
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    const samples = [];
    const foreground = () => document.hasFocus() && document.visibilityState === "visible";
    let focusLost = !foreground();
    const trackFocus = () => {
      if (!foreground()) focusLost = true;
    };
    window.addEventListener("blur", trackFocus, { signal: controller.signal });
    document.addEventListener("visibilitychange", trackFocus, { signal: controller.signal });
    let key;
    node.addEventListener(
      "keydown",
      (event) => {
        key =
          event.isTrusted && event.key.length === 1
            ? { timestamp: event.timeStamp, delay: Math.max(0, performance.now() - event.timeStamp) }
            : undefined;
      },
      options,
    );
    node.addEventListener(
      "input",
      (event) => {
        if (!key || !event.isTrusted) return;
        const { timestamp, delay } = key;
        key = undefined;
        const value = node.value;
        samples.push(
          new Promise((resolve) => {
            requestAnimationFrame(() =>
              requestAnimationFrame(() =>
                resolve({
                  value,
                  dispatchToHandlerMs: delay,
                  dispatchToFrameMs: Math.max(0, performance.now() - timestamp),
                }),
              ),
            );
          }),
        );
      },
      options,
    );
    return { controller, samples, foreground: () => !focusLost && foreground() };
  });
  try {
    if (!(await probe.evaluate((probe) => probe.foreground()))) throw Error("typing-window-not-focused");
    await field.pressSequentially(phrase, { delay: keyDelayMs });
    const samples = await probe.evaluate(async ({ samples, foreground }) => {
      const measurements = await Promise.all(samples);
      if (!foreground()) throw Error("typing-window-lost-focus");
      return measurements;
    });
    if (
      samples.length !== phrase.length ||
      samples.some(({ value }, i) => value !== phrase.slice(0, i + 1)) ||
      !(await field.evaluate((node, text) => node.value === text && node === document.activeElement, phrase))
    )
      throw Error("typing-draft-or-focus-lost");
    const keys = samples.map(({ value: _value, ...key }) => key);
    return {
      keyDelayMs,
      keys,
      dispatchToHandlerMs: summarizeTyping(keys.map((key) => key.dispatchToHandlerMs)),
      dispatchToFrameMs: summarizeTyping(keys.map((key) => key.dispatchToFrameMs)),
    };
  } finally {
    await probe.evaluate(({ controller }) => controller.abort()).catch(() => {});
    await probe.dispose();
    await field.fill("");
  }
}
