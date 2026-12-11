import { resolve } from "node:path";
import { expect, it } from "vitest";
import { profileOptions } from "./profile-terminal.js";

it("uses the Desktop model by default and preserves full custom references and an isolated profile", () => {
  expect(profileOptions(["--workbench", "."])).toMatchObject({
    open: { folder: resolve("."), subscription: false },
  });
  expect(
    profileOptions(["--workbench", ".", "--data", "profile", "--model", "custom:local/vendor/model"]),
  ).toMatchObject({
    data: resolve("profile"),
    open: { model: "custom:local/vendor/model" },
  });
  expect(
    profileOptions(["--workbench", ".", "--provider", "chatgpt", "--model", "example"])?.open,
  ).toMatchObject({ model: "chatgpt/example", subscription: true });
});
it("keeps explicit standalone input and rejects unknown, ambiguous or incomplete profile options", () => {
  for (const options of [
    ["--provider", "custom"],
    ["--provider", "replay"],
    ["--key-env", "NAMED_KEY"],
  ])
    expect(profileOptions(["--workbench", ".", ...options])).toBeUndefined();
  for (const options of [
    ["--workbench", ".", "--workbench", "other"],
    ["--workbench", ".", "--approve", "all"],
    ["--provider", "chatgpt"],
  ])
    expect(() => profileOptions(options)).toThrow();
});
