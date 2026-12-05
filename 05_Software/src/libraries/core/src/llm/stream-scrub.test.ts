import { expect, it } from "vitest";
import { createStreamScrubber } from "./stream-scrub.js";

it("streams a short unrelated reply through both masking layers without waiting to flush", () => {
  const secret = `fixture-${"Z".repeat(1016)}`;
  const scrub = (text: string) => text.replaceAll(secret, "[REDACTED]");
  const provider = createStreamScrubber(() => [secret], scrub);
  const session = createStreamScrubber(() => [secret], scrub);
  for (const delta of ["A normal ", "short answer."]) expect(session.push(provider.push(delta))).toBe(delta);
  expect(session.push(provider.flush()) + session.flush()).toBe("");
});

it("emits the safe part and never splits a complete credential that overlaps a pending prefix", () => {
  const shorter = "abc-123";
  const longer = "123-private";
  const scrub = (text: string) => text.replaceAll(shorter, "[REDACTED]").replaceAll(longer, "[REDACTED]");
  const stream = createStreamScrubber(() => [shorter, longer], scrub);
  expect(stream.push("a reply abc-123")).toBe("a reply ");
  expect(stream.push(" done")).toBe("[REDACTED] done");
  expect(stream.flush()).toBe("");
});

it("holds split and JSON-escaped credentials while on and resolves live transitions", () => {
  const secret = 'private-"credential';
  const encoded = JSON.stringify(secret).slice(1, -1);
  let enabled = true;
  const scrub = (text: string) => text.replaceAll(secret, "[REDACTED]").replaceAll(encoded, "[REDACTED]");
  const stream = createStreamScrubber(
    () => [secret],
    scrub,
    () => enabled,
  );
  expect(stream.push(secret.slice(0, 8))).toBe("");
  expect(stream.push(`${secret.slice(8)} suffix`) + stream.flush()).toBe("[REDACTED] suffix");
  expect(stream.push(encoded.slice(0, 10))).toBe("");
  expect(stream.push(encoded.slice(10)) + stream.flush()).toBe("[REDACTED]");
  expect(stream.push(secret.slice(0, 8))).toBe("");
  enabled = false;
  expect(stream.push(secret.slice(8))).toBe(secret);
  expect(stream.push(secret)).toBe(secret);
  enabled = true;
  expect(stream.push(secret) + stream.flush()).toBe("[REDACTED]");
});
