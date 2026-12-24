import { providerOffline } from "@vera/shared";
import { expect, it } from "vitest";
import { mapProviderError } from "./errors.js";

it("names the address of a provider it cannot reach, or none while the address is unknown", () => {
  const refused = Error("connect ECONNREFUSED 127.0.0.1:1234");
  expect(mapProviderError(refused, "http://127.0.0.1:1234/v1")).toEqual({
    code: "OFFLINE",
    messageKey: "errors.OFFLINE",
    params: { endpoint: "http://127.0.0.1:1234/v1" },
  });
  expect(mapProviderError(refused, "")).toEqual(providerOffline);
});
