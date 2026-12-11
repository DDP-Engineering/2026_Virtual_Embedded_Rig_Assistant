import { PassThrough } from "node:stream";
import { expect, it, vi } from "vitest";
import { parseSessionOptions } from "./args.js";
import { authorizeTerminal, readHiddenRedirect, subscriptionModel } from "./terminal-chatgpt.js";

it("offers browser authentication only in chat and keeps API credentials out of the subscription", () => {
  const args = ["--workbench", ".", "--provider", "chatgpt"];
  expect(parseSessionOptions(args, "chat").provider).toBe("chatgpt");
  expect(() => parseSessionOptions(args, "run")).toThrow();
  for (const flag of ["--key-file", "--key-env", "--base-url", "--script"])
    expect(() => parseSessionOptions([...args, flag, "X"], "chat")).toThrow();
  expect(parseSessionOptions([...args, "--model", "chosen"], "chat").model).toBe("chosen");
});

it("selects only a model listed for the signed-in account", () => {
  const catalog = [
    { id: "first", reference: "chatgpt/first" },
    { id: "second", reference: "chatgpt/second" },
  ];
  expect(subscriptionModel(catalog, "")).toBe("chatgpt/first");
  expect(subscriptionModel(catalog, "second")).toBe("chatgpt/second");
  expect(() => subscriptionModel(catalog, "missing")).toThrow();
  expect(() => subscriptionModel([], "")).toThrow();
});

it("opens the provider URL and releases the pending manual callback on cancellation", async () => {
  const ctrl = new AbortController();
  const open = vi.fn(async () => {});
  const authUrl = "https://auth.openai.com/api/accounts/authorize?state=synthetic";
  await expect(
    authorizeTerminal(
      ctrl.signal,
      open,
      async (interaction) => {
        interaction.notify({ type: "auth_url", url: authUrl });
        const pending = interaction.prompt({ type: "manual_code", message: "", signal: interaction.signal });
        ctrl.abort();
        await pending;
      },
      (signal) => readHiddenRedirect(new PassThrough(), signal),
    ),
  ).rejects.toBeDefined();
  expect(open).toHaveBeenCalledWith(authUrl);
});

it("refuses other browser destinations and stops login when the system browser fails", async () => {
  const open = vi.fn(async () => {
    throw Error("synthetic private detail");
  });
  for (const url of ["https://example.test/authorize", "https://auth.openai.com/api/accounts/authorize"]) {
    await expect(
      authorizeTerminal(
        new AbortController().signal,
        open,
        async (interaction) => {
          interaction.notify({ type: "auth_url", url });
          await interaction.prompt({ type: "manual_code", message: "", signal: interaction.signal });
        },
        (signal) => readHiddenRedirect(new PassThrough(), signal),
      ),
    ).rejects.toBeDefined();
  }
  expect(open).toHaveBeenCalledTimes(1);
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
