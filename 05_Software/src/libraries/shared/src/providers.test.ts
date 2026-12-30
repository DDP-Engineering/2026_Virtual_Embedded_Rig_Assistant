import { expect, it } from "vitest";
import {
  acceptsImages,
  customConfigSchema,
  newConnectionOutputTokens,
  proposedContextWindow,
  proposedImageModels,
} from "./providers.js";

it("detects image input from a model's declared modalities", () => {
  expect(acceptsImages({ input: ["text", "image"] })).toBe(true);
  expect(acceptsImages({ input: ["image"] })).toBe(true);
  expect(acceptsImages({ input: ["text"] })).toBe(false);
  expect(acceptsImages({ input: [] })).toBe(false);
});

it("accepts a custom response timeout of 10 to 3600 whole seconds", () => {
  const config = { name: "Local", baseUrl: "http://127.0.0.1:1234/v1", model: "m" };
  for (const seconds of [10, 3600])
    expect(
      customConfigSchema.parse({ ...config, responseTimeoutSeconds: seconds }).responseTimeoutSeconds,
    ).toBe(seconds);
  expect(customConfigSchema.parse(config).responseTimeoutSeconds).toBeUndefined();
  for (const seconds of [9, 3601, 12.5])
    expect(customConfigSchema.safeParse({ ...config, responseTimeoutSeconds: seconds }).success).toBe(false);
});

it("offers a new self-configured connection 16,384 output tokens, at most a quarter of its context", () => {
  expect(newConnectionOutputTokens(1_048_576)).toBe(16384);
  expect(newConnectionOutputTokens(32768)).toBe(8192);
  expect(newConnectionOutputTokens(8192)).toBe(2048);
  expect(newConnectionOutputTokens(2)).toBe(1);
});

it("proposes the loaded context of a discovered model, else its maximum capped at 32,768", () => {
  expect(proposedContextWindow({ maxContextWindow: 1_048_576 })).toBe(32768);
  expect(proposedContextWindow({ maxContextWindow: 8192 })).toBe(8192);
  expect(proposedContextWindow({})).toBe(32768);
  expect(proposedContextWindow({ maxContextWindow: 262144, loadedContextWindow: 65536 })).toBe(65536);
  expect(proposedContextWindow({ maxContextWindow: 262144, loadedContextWindow: 4096 })).toBe(4096);
});

it("turns on images for models newly reported as accepting them and keeps every other choice", () => {
  const sees = { id: "sees", supportsImages: true };
  const reads = { id: "reads", supportsImages: false };
  const silent = { id: "silent" };
  const models = [sees, reads, silent];
  expect(proposedImageModels(models, undefined, [])).toEqual(["sees"]);
  expect(proposedImageModels(models, undefined, ["silent", "reads", "sees"])).toEqual([
    "silent",
    "reads",
    "sees",
  ]);
  // Known as accepting images and off: the user turned it off.
  expect(proposedImageModels(models, [sees], [])).toEqual([]);
  // Saved before LM Studio reported it, or reported otherwise then.
  expect(proposedImageModels(models, [{ id: "sees" }], [])).toEqual(["sees"]);
  expect(proposedImageModels(models, [{ id: "sees", supportsImages: false }], [])).toEqual(["sees"]);
});

it("accepts an Ollama connection without model profiles and refuses an LM Studio one", () => {
  const config = { name: "Local", baseUrl: "http://localhost:11434/v1", model: "qwen3" };
  expect(customConfigSchema.parse({ ...config, protocol: "ollama" }).protocol).toBe("ollama");
  expect(customConfigSchema.safeParse({ ...config, protocol: "lmstudio" }).success).toBe(false);
});
