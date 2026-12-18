import { existsSync } from "node:fs";
import { beforeAll, expect, it } from "vitest";

let scrub: typeof import("./scrub.js").scrub;
beforeAll(async () => {
  expect(existsSync(new URL("./scrub.ts", import.meta.url)), "known-secret scrubber exists").toBe(true);
  ({ scrub } = await import("./scrub.js"));
});
it("scrubs embedded errors, overlapping keys and JSON escaped secrets without treating regex", () => {
  const key = 'fake-WP08[secret]"\\private';
  expect(scrub(`error ${key} ${JSON.stringify(key).slice(1, -1)} fake-WP08`, ["", "fake-WP08", key])).toBe(
    "error [REDACTED] [REDACTED] [REDACTED]",
  );
  expect(scrub("ordinary failure", [key])).toBe("ordinary failure");
});
it("builds the token list of a secret set once and again only after a secret is added", () => {
  let builds = 0;
  class Counted extends Set<string> {
    override [Symbol.iterator]() {
      builds++;
      return super[Symbol.iterator]();
    }
  }
  const secrets = new Counted(["fake-first-private"]);
  expect(scrub("a fake-first-private", secrets)).toBe("a [REDACTED]");
  expect(scrub("b fake-first-private fake-second-private", secrets)).toBe("b [REDACTED] fake-second-private");
  expect(builds).toBe(1);
  secrets.add("fake-second-private");
  expect(scrub("c fake-first-private fake-second-private", secrets)).toBe("c [REDACTED] [REDACTED]");
  expect(builds).toBe(2);
});

it("masks the end of a secret a cut text starts with, from four characters", async () => {
  const { scrubCutStart } = await import("./scrub.js");
  const secrets = ["mqtt-password-one", "other-long-secret"];
  expect(scrubCutStart("ssword-one rest", secrets)).toBe("[REDACTED] rest");
  expect(scrubCutStart("-one rest", secrets)).toBe("[REDACTED] rest");
  // Three characters reveal almost nothing and often begin ordinary text.
  expect(scrubCutStart("one rest", secrets)).toBe("one rest");
  expect(scrubCutStart("plain text", secrets)).toBe("plain text");
  // A whole secret at the start is left to scrub.
  expect(scrubCutStart("mqtt-password-one", secrets)).toBe("mqtt-password-one");
});
