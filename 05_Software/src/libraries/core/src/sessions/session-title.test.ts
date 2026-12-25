import { expect, it } from "vitest";
import { branchTitle, sessionTitle } from "./session-title.js";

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

it("numbers a branch title from 2, within 60 characters", () => {
  const taken = new Set(["Reset circuit (2)", "Reset circuit (4)"]);
  expect(branchTitle("Reset circuit", false, new Set())).toBe("Reset circuit (2)");
  expect(branchTitle("Reset circuit", false, taken)).toBe("Reset circuit (3)");
  expect(branchTitle("Reset circuit (2)", true, taken)).toBe("Reset circuit (3)");
  expect(branchTitle("Board (7)", false, taken)).toBe("Board (7) (2)");
  expect(branchTitle("", false, taken)).toBe("");
  const long = "Bring up the UART console on the STM32 board and check it";
  const title = branchTitle(long, false, new Set());
  expect(title).toBe("Bring up the UART console on the STM32 board and check… (2)");
  expect(title.length).toBeLessThanOrEqual(60);
  expect(branchTitle(title, true, new Set([title]))).toBe(title.replace("(2)", "(3)"));
});
