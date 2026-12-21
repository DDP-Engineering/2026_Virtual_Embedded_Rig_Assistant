import { it } from "vitest";

export function reportSkip(missing: unknown, suite: string, reason: string): void {
  if (missing) it.skip(`skips ${suite}: ${reason}`, () => {});
}
