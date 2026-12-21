import { expect, it } from "vitest";
import { sessionTitle } from "./service.js";

it("ends a long first message at a word with an ellipsis, within 60 characters", () => {
  const short = "What does board.txt say?";
  expect(sessionTitle(short)).toBe(short);
  expect(sessionTitle("x".repeat(60))).toBe("x".repeat(60));
  const long = "What does board.txt say, and which files are in the logs folder of this workbench?";
  const title = sessionTitle(long);
  expect(title).toBe("What does board.txt say, and which files are in the logs…");
  expect(title.length).toBeLessThanOrEqual(60);
  expect(sessionTitle(`see ${"a".repeat(80)}`)).toBe(`see ${"a".repeat(55)}…`);
  expect(sessionTitle(`${"b".repeat(58)}😀 tail`)).toBe(`${"b".repeat(58)}…`);
});
