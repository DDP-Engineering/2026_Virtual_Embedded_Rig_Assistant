// @vitest-environment jsdom
import { expect, it } from "vitest";
import { withApiPath } from "./custom-provider-editor.js";

it("adds the API path to a server address that has none and leaves a given path alone", () => {
  expect(withApiPath("http://localhost:11434")).toBe("http://localhost:11434/v1");
  expect(withApiPath(" http://localhost:11434/ ")).toBe("http://localhost:11434/v1");
  expect(withApiPath("http://localhost:11434/v1")).toBe("http://localhost:11434/v1");
  expect(withApiPath("https://host/api/openai/v1")).toBe("https://host/api/openai/v1");
});
