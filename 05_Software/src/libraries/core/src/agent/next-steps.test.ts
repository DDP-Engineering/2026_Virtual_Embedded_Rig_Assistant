import { expect, it } from "vitest";
import { nextStepsStream, readNextSteps } from "./next-steps.js";

it("keeps the auxiliary block out of streamed text even when the delimiter is split", () => {
  const filter = nextStepsStream();
  const chunks = ["Checked <x>", "\n<vera-ne", 'xt-steps>["Run tests"]', "</vera-next-steps>"];
  expect(chunks.map(filter).join("")).toBe("Checked <x>\n");
  expect(readNextSteps(chunks.join(""))).toEqual({ text: "Checked <x>", nextSteps: ["Run tests"] });
});

it("filters invalid and duplicate suggestions and retains up to three useful steps", () => {
  const answer = "Done.";
  const suggestions = [
    "First",
    1,
    "First",
    " ",
    "Invalid\ntext",
    "Second",
    "x".repeat(201),
    "Third",
    "Fourth",
  ];
  expect(
    readNextSteps(`${answer}\n<vera-next-steps>${JSON.stringify(suggestions)}</vera-next-steps>`),
  ).toEqual({
    text: answer,
    nextSteps: ["First", "Second", "Third"],
  });
  expect(readNextSteps(`${answer}\n<vera-next-steps>[oops]</vera-next-steps>`)).toEqual({ text: answer });
  expect(readNextSteps(`${answer}\n<vera-next-steps>["Incomplete"`)).toEqual({ text: answer });
  expect(readNextSteps(`${answer}\n<vera-next-steps>${" ".repeat(8193)}[]</vera-next-steps>`)).toEqual({
    text: answer,
  });
  expect(readNextSteps(answer)).toEqual({ text: answer });
});
