import { expect, it } from "vitest";
import { parseChatGptCatalog } from "./chatgpt-catalog.js";

const entry = {
  slug: "gpt-a",
  display_name: "GPT A",
  visibility: "list",
  context_window: 128_000,
};
const ids = (models: unknown[]) => [...parseChatGptCatalog({ models }, () => undefined).keys()];

it("leaves out an entry it cannot read and keeps the others", () => {
  expect(
    ids([
      { ...entry, slug: "hidden", visibility: "hide", context_window: null },
      entry,
      { ...entry, slug: "no-window", context_window: undefined },
      "not a model",
      { ...entry, slug: "gpt-b" },
    ]),
  ).toEqual(["gpt-a", "gpt-b"]);
});

it("reports a list without any readable entry, and accepts an empty one", () => {
  expect(() => ids([{ ...entry, context_window: null }])).toThrow(/context_window/);
  expect(() => parseChatGptCatalog({ data: [entry] }, () => undefined)).toThrow();
  expect(ids([])).toEqual([]);
});
