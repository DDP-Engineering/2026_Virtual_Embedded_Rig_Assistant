// REQ-FUNC-43ceaadc REQ-FUNC-25534a7b
import { createToolContext, credentialGetTool } from "@vera/core";
import { expect, it } from "vitest";
import { MemoryCredentials } from "./host-ports.js";
import { loginCredentialsFromEnvironment } from "./login-credentials-env.js";

it("holds logins from the environment in memory under login:<ref> for credential_get", async () => {
  const store = new MemoryCredentials();
  const password = 'pi-password-1"\\canary';
  const ids = await loginCredentialsFromEnvironment(
    {
      VERA_LOGIN_PASSWORD_BENCH_PI: password,
      VERA_LOGIN_USERNAME_BENCH_PI: "pi",
      VERA_LOGIN_HOST_BENCH_PI: "192.168.1.40",
      VERA_LOGIN_NOTE_BENCH_PI: "Bench 2",
      VERA_LOGIN_PASSWORD_LAB: "lab-password",
      VERA_LOGIN_USERNAME_LAB: "admin",
      VERA_LOGIN_PASSWORD_EMPTY: "",
      VERA_LOGIN_USERNAME_EMPTY: "ignored",
    },
    store,
  );
  expect(ids).toEqual(["login:bench-pi", "login:lab"]);
  expect(
    await loginCredentialsFromEnvironment(
      {
        "VERA_LOGIN_PASSWORD_bench-pi": "pw",
        VERA_LOGIN_USERNAME_bench_pi: "pi",
        [`VERA_LOGIN_PASSWORD_${"A".repeat(65)}`]: "pw",
        [`VERA_LOGIN_USERNAME_${"A".repeat(65)}`]: "pi",
      },
      store,
    ),
  ).toEqual([]);
  expect(await store.read("login:lab")).toEqual({
    type: "api_key",
    key: "lab-password",
    env: { username: "admin" },
  });
  const ctx = createToolContext(process.cwd());
  ctx.storedCredentials = store;
  expect(await credentialGetTool.execute(ctx, { ref: "bench-pi" }, new AbortController().signal)).toEqual({
    scope: "login",
    ref: "bench-pi",
    username: "pi",
    password,
    host: "192.168.1.40",
    note: "Bench 2",
  });
});

it("refuses a login without user name, with a control character, an invalid reference or over 64 logins", async () => {
  for (const env of [
    { VERA_LOGIN_PASSWORD_PI: "pw" },
    { VERA_LOGIN_PASSWORD_PI: "pw", VERA_LOGIN_USERNAME_PI: "" },
    { VERA_LOGIN_PASSWORD_PI: "pw", VERA_LOGIN_USERNAME_PI: "p\ti" },
    { VERA_LOGIN_PASSWORD_PI: "p\nw", VERA_LOGIN_USERNAME_PI: "pi" },
    { VERA_LOGIN_PASSWORD_PI: "pw", VERA_LOGIN_USERNAME_PI: "pi", VERA_LOGIN_NOTE_PI: "a\u0007b" },
    { VERA_LOGIN_PASSWORD__PI: "pw", VERA_LOGIN_USERNAME__PI: "pi" },
    Object.fromEntries(
      Array.from({ length: 65 }, (_, i) => [
        [`VERA_LOGIN_PASSWORD_PI_${i}`, "pw"],
        [`VERA_LOGIN_USERNAME_PI_${i}`, "pi"],
      ]).flat(),
    ),
  ]) {
    const store = new MemoryCredentials();
    await expect(loginCredentialsFromEnvironment(env, store)).rejects.toMatchObject({ code: "INVALID" });
    expect(await store.list()).toEqual([]);
  }
});
