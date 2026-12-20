// REQ-FUNC-f250eee7, REQ-FUNC-fb24a0e4
import { expect, it } from "vitest";
import { MemoryCredentials } from "./host-ports.js";
import { cliProgramCredentials, pluginCredentialsFromEnvironment } from "./plugin-credentials-env.js";

it("holds the MQTT password with its username and refuses a username-only reference", async () => {
  const store = new MemoryCredentials();
  const password = 'bench-password-1"\\canary';
  const refs = await pluginCredentialsFromEnvironment(
    {
      VERA_MQTT_PASSWORD_BENCH_1: password,
      VERA_MQTT_USERNAME_BENCH_1: "pi",
      VERA_MQTT_USERNAME_ONLY: "no-password-user",
      VERA_MQTT_PASSWORD_LAB: "lab-password",
    },
    store,
  );
  expect(refs).toEqual(["mqtt:bench-1", "mqtt:lab"]);
  const port = cliProgramCredentials(store);
  expect(await port.read("mqtt", "bench-1")).toEqual({
    username: "pi",
    password,
  });
  expect(await port.read("mqtt", "lab")).toEqual({ password: "lab-password" });
  expect(await port.has("mqtt", "only")).toBe(false);
});

it("refuses a password with a control character", async () => {
  const store = new MemoryCredentials();
  await expect(
    pluginCredentialsFromEnvironment({ VERA_MQTT_PASSWORD_X: "a\nb" }, store),
  ).rejects.toMatchObject({
    code: "INVALID",
  });
});

it("holds Wokwi tokens from the environment in memory under wokwi:<ref>", async () => {
  const store = new MemoryCredentials();
  const ids = await pluginCredentialsFromEnvironment(
    {
      VERA_WOKWI_TOKEN_BENCH_1: "wokwi-token-1",
      VERA_WOKWI_TOKEN_EMPTY: "",
      VERA_MQTT_PASSWORD_BENCH_1: "pw",
    },
    store,
  );
  expect(ids).toEqual(["mqtt:bench-1", "wokwi:bench-1"]);
  const port = cliProgramCredentials(store);
  expect(await port.read("wokwi", "bench-1")).toEqual({ password: "wokwi-token-1" });
  expect(await port.has("wokwi", "empty")).toBe(false);
  expect(await port.read("mqtt", "bench-1")).toEqual({ password: "pw" });
  await expect(
    pluginCredentialsFromEnvironment({ VERA_WOKWI_TOKEN_X: "a\u0007b" }, new MemoryCredentials()),
  ).rejects.toMatchObject({ code: "INVALID" });
});

it("holds a CODESYS device user from the environment only with its username (REQ-SEC-0787c32a)", async () => {
  const store = new MemoryCredentials();
  const ids = await pluginCredentialsFromEnvironment(
    { VERA_CODESYS_PASSWORD_LAB: "device-pw", VERA_CODESYS_USERNAME_LAB: "operator" },
    store,
  );
  expect(ids).toEqual(["codesys:lab"]);
  expect(await cliProgramCredentials(store).read("codesys", "lab")).toEqual({
    username: "operator",
    password: "device-pw",
  });
  await expect(
    pluginCredentialsFromEnvironment({ VERA_CODESYS_PASSWORD_X: "pw" }, new MemoryCredentials()),
  ).rejects.toMatchObject({ code: "INVALID" });
});
