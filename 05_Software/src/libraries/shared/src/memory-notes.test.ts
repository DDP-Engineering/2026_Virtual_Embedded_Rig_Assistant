import { describe, expect, it } from "vitest";
import { memoryNoteInputSchema, resolveMemoryEnabled } from "./memory-notes.js";

describe("workbench memory preferences", () => {
  it.each([
    [false, "inherit", false],
    [false, "on", true],
    [false, "off", false],
    [true, "inherit", true],
    [true, "on", true],
    [true, "off", false],
    [undefined, undefined, false],
    [true, undefined, true],
  ] as const)("resolves application %s and workbench %s", (app, workbench, expected) => {
    expect(resolveMemoryEnabled(app, workbench)).toBe(expected);
  });
});

it("normalizes plain text and checks note bounds with Unicode code points and UTF-8 bytes", () => {
  expect(
    memoryNoteInputSchema.parse({
      title: " Cafe\u0301 ",
      body: " \r\nmultiline\r\n\ttext ",
      tags: [" Tag "],
    }),
  ).toEqual({ title: "Café", body: "multiline\n\ttext", tags: ["Tag"] });
  const maximum = { title: "🛠".repeat(120), body: "ă".repeat(2048), tags: Array(8).fill("é".repeat(32)) };
  expect(memoryNoteInputSchema.safeParse(maximum).success).toBe(true);
  for (const change of [
    { title: `${maximum.title}x` },
    { body: `${maximum.body}x` },
    { tags: [...maximum.tags, "extra"] },
    { tags: ["é".repeat(33)] },
    { title: " \t " },
    { body: " \r\n " },
    { title: "line\nbreak" },
    { body: "control \u0000" },
    { body: "surrogate \ud800" },
  ])
    expect(memoryNoteInputSchema.safeParse({ ...maximum, ...change }).success).toBe(false);
});
