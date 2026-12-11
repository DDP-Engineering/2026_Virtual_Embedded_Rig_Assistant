import { PassThrough } from "node:stream";
import { expect, it } from "vitest";
import { parseSessionOptions } from "./args.js";
import { readHiddenRedirect } from "./terminal-chatgpt.js";

it("offers browser authentication only in chat and keeps API credentials out of the subscription", () => {
  const args = ["--workbench", ".", "--provider", "chatgpt"];
  expect(parseSessionOptions(args, "chat").provider).toBe("chatgpt");
  expect(() => parseSessionOptions(args, "run")).toThrow();
  for (const flag of ["--key-file", "--key-env", "--base-url", "--script"])
    expect(() => parseSessionOptions([...args, flag, "X"], "chat")).toThrow();
  expect(parseSessionOptions([...args, "--model", "chosen"], "chat").model).toBe("chosen");
});

it("consumes a hidden pasted callback and discards trailing input from the same paste", async () => {
  const input = new PassThrough();
  const callback = "http://localhost:1455/auth/callback?code=private";
  const pending = readHiddenRedirect(input, new AbortController().signal);
  input.write(`\x1b[200~${callback}\x1b[201~\rnext\r`);
  await expect(pending).resolves.toBe(callback);
  expect(input.listenerCount("data")).toBe(0);
});

it("releases the hidden input listener on overflow and on browser callback completion", async () => {
  const input = new PassThrough();
  const signal = new AbortController();
  const overflow = readHiddenRedirect(input, signal.signal);
  input.write("x".repeat(17_000));
  await expect(overflow).rejects.toBeDefined();
  expect(input.listenerCount("data")).toBe(0);
  const pending = readHiddenRedirect(input, signal.signal);
  signal.abort();
  await expect(pending).rejects.toBeDefined();
  expect(input.listenerCount("data")).toBe(0);
});
