import { memoryNoteInputSchema } from "@vera/shared";
import { expect, it } from "vitest";
import { memorySaveTool } from "./memory.js";

it("offers the model the note limits the save applies, not larger ones", () => {
  const offered = (draft: unknown) => memorySaveTool.params.safeParse({ kind: "create", draft }).success;
  const saved = (draft: unknown) => memoryNoteInputSchema.safeParse(draft).success;
  const longest = { title: "t".repeat(120), body: "b".repeat(4096), tags: ["g".repeat(32)] };
  expect(offered(longest)).toBe(true);
  expect(saved(longest)).toBe(true);
  for (const over of [
    { ...longest, title: "t".repeat(121) },
    { ...longest, body: "b".repeat(4097) },
    { ...longest, tags: ["g".repeat(33)] },
  ]) {
    expect(offered(over)).toBe(false);
    expect(saved(over)).toBe(false);
  }
});
