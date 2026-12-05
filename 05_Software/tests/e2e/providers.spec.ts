import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron, type ElectronApplication, expect, test } from "@playwright/test";
import { eventEnvelopeSchema, type VeraBridge } from "@vera/shared";
import { installNetworkGuard, outboundAttempts } from "./network-guard.js";

const desktop = join(dirname(fileURLToPath(import.meta.url)), "../../src/apps/desktop");
const executable = join(
  desktop,
  "../../../node_modules/electron/dist",
  process.platform === "win32" ? "electron.exe" : "electron",
);
const environment = { ...process.env };
delete environment.ELECTRON_RUN_AS_NODE;
const key = "fak-WP08-MIDDLE-PRIVATE-ONLY-9Zx4";
async function launch(data: string) {
  const app = await _electron.launch({
    executablePath: executable,
    chromiumSandbox: true,
    args: [desktop, `--user-data-dir=${data}`],
    env: { ...environment, VERA_TEST: "1" },
  });
  await installNetworkGuard(app);
  await app.firstWindow();
  await app.evaluate(({ ipcMain, webContents }) => {
    const internal = ipcMain as unknown as { _invokeHandlers: Map<string, (...args: unknown[]) => unknown> };
    const handler = internal._invokeHandlers.get("vera:invoke");
    if (!handler) throw new Error("Missing IPC handler");
    const captured: unknown[] = [];
    Object.assign(globalThis, { veraProviderResponses: captured });
    const events: unknown[] = [];
    Object.assign(globalThis, { veraProviderEvents: events });
    for (const contents of webContents.getAllWebContents()) {
      const send = contents.send.bind(contents);
      contents.send = (channel, ...args) => {
        if (channel === "vera:event") events.push(args[0]);
        send(channel, ...args);
      };
    }
    ipcMain.removeHandler("vera:invoke");
    ipcMain.handle("vera:invoke", async (...args: unknown[]) => {
      const result = await handler(...args);
      captured.push(result);
      return result;
    });
  });
  return app;
}
async function audit(app: ElectronApplication) {
  const page = await app.firstWindow();
  const visible = await page.evaluate(() => ({
    text: document.body.innerText,
    html: document.body.outerHTML,
    inputs: [...document.querySelectorAll("input")].map((i) => i.value),
  }));
  const responses = await app.evaluate(() => Reflect.get(globalThis, "veraProviderResponses"));
  const events = (await app.evaluate(() => Reflect.get(globalThis, "veraProviderEvents"))) as unknown[];
  for (const event of events) expect(eventEnvelopeSchema.safeParse(event).success).toBe(true);
  // Inspect the actual React provider's QueryClient without adding a production debug bridge.
  const caches = await page.evaluate(() => {
    const root = document.getElementById("root");
    if (!root) throw new Error("Missing React root");
    const slot = Object.keys(root).find((name) => name.startsWith("__reactContainer$"));
    if (!slot) throw new Error("Missing React container");
    type Fiber = {
      stateNode?: { current?: Fiber };
      child?: Fiber;
      sibling?: Fiber;
      memoizedProps?: {
        client?: {
          getQueryCache(): { getAll(): { queryKey: unknown; state: unknown }[] };
          getMutationCache(): { getAll(): { state: unknown }[] };
        };
      };
    };
    const container = Reflect.get(root, slot) as Fiber;
    const pending = [container.stateNode?.current ?? container];
    while (pending.length) {
      const node = pending.pop();
      if (!node) continue;
      const client = node.memoizedProps?.client;
      if (client?.getQueryCache && client.getMutationCache)
        return JSON.stringify({
          queries: client
            .getQueryCache()
            .getAll()
            .map(({ queryKey, state }) => ({ queryKey, state })),
          mutations: client
            .getMutationCache()
            .getAll()
            .map(({ state }) => state),
        });
      if (node.child) pending.push(node.child);
      if (node.sibling) pending.push(node.sibling);
    }
    throw new Error("Missing actual QueryClient provider");
  });
  for (const payload of [
    JSON.stringify(visible),
    JSON.stringify(responses),
    JSON.stringify(events),
    caches,
  ]) {
    expect(payload).not.toContain(key);
    expect(payload).not.toContain("WP08-MIDDLE-PRIVATE-ONLY");
    const withoutHints = payload.replaceAll("fak…9Zx4", "");
    expect(withoutHints).not.toContain("9Zx4");
  }
  expect(await outboundAttempts(app)).toEqual([]);
}
test("provider UI saves masked keys and exposes only bounded hints in every IPC response", async () => {
  const data = await mkdtemp(join(tmpdir(), "vera-providers-"));
  let app: ElectronApplication | undefined;
  try {
    app = await launch(data);
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.locator('[data-section="providers"]').click();
    const section = page.locator('[data-settings-section="providers"]');
    const dialog = section.locator("[data-provider-dialog]");
    await section.locator('[data-action="add-provider"]').click();
    await dialog.locator("[data-provider-preset]").selectOption("openai");
    const input = dialog.getByLabel("OpenAI API key", { exact: true });
    await expect(input).toHaveAttribute("type", "password");
    await input.fill(key);
    await dialog
      .locator('[data-provider-editor="openai"]')
      .getByRole("button", { name: "Save", exact: true })
      .click();
    const status = await page.evaluate(() =>
      (window as unknown as { vera: VeraBridge }).vera.invoke("providers.list", {}),
    );
    if (!status.secureStorage)
      await section.getByRole("button", { name: "Use only for this run", exact: true }).click();
    await expect(input).toHaveCount(0);
    await expect(dialog).toHaveCount(0);
    await expect(section.locator('[data-provider="openai"] [data-provider-hint]')).toHaveText("fak…9Zx4");
    await audit(app);
    await page.reload();
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.locator('[data-section="providers"]').click();
    await expect(section.locator('[data-provider="openai"] [data-provider-hint]')).toHaveText("fak…9Zx4");
    await audit(app);
    await app.close();
    app = await launch(data);
    const restart = await app.firstWindow();
    await restart.getByRole("button", { name: "Settings", exact: true }).click();
    await restart.locator('[data-section="providers"]').click();
    if (status.secureStorage) {
      await expect(restart.locator('[data-provider="openai"] [data-provider-hint]')).toHaveText("fak…9Zx4");
      expect(existsSync(join(data, "credentials.json"))).toBe(true);
      expect(readFileSync(join(data, "credentials.json"), "utf8")).not.toContain(key);
    } else {
      await expect(restart.locator('[data-provider="openai"] [data-provider-hint]')).toHaveCount(0);
      expect(existsSync(join(data, "credentials.json"))).toBe(false);
    }
    await audit(app);
    const beforeEvents = await app.evaluate(
      () => (Reflect.get(globalThis, "veraProviderEvents") as unknown[]).length,
    );
    const shortResult = await restart.evaluate(async () => {
      const bridge = (window as unknown as { vera: VeraBridge }).vera;
      let result = await bridge.invoke("providers.save", {
        provider: "openai",
        apiKey: "type",
        model: "event-regression",
      });
      if (result.status === "consent-required")
        result = await bridge.invoke("providers.save", {
          provider: "openai",
          apiKey: "type",
          model: "event-regression",
          storageConsent: false,
        });
      return result;
    });
    expect(shortResult).toEqual({ status: "saved" });
    const running = app;
    await expect
      .poll(() => running.evaluate(() => (Reflect.get(globalThis, "veraProviderEvents") as unknown[]).length))
      .toBeGreaterThan(beforeEvents);
    await restart
      .locator('[data-provider="openai"]')
      .getByRole("button", { name: "Edit OpenAI API", exact: true })
      .click();
    await expect(
      restart.locator("[data-provider-dialog]").getByLabel("OpenAI model (optional)", { exact: true }),
    ).toHaveValue("event-regression");
    await expect(restart.locator('[data-provider="openai"] [data-provider-hint]')).toHaveCount(0);
    await audit(app);
  } finally {
    await app?.close();
    await rm(data, { recursive: true, force: true });
  }
});
test("custom model image capability survives restart and can be cleared", async () => {
  test.slow();
  const data = await mkdtemp(join(tmpdir(), "vera-image-models-"));
  let app: ElectronApplication | undefined;
  async function openProviders(instance: ElectronApplication) {
    const page = await instance.firstWindow();
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.locator('[data-section="providers"]').click();
    return page.locator('[data-settings-section="providers"]');
  }
  try {
    app = await launch(data);
    const section = await openProviders(app);
    const dialog = section.locator("[data-provider-dialog]");
    await section.getByRole("button", { name: "Add provider", exact: true }).click();
    await dialog.locator("[data-provider-preset]").selectOption("ollama");
    await dialog.getByLabel("Model", { exact: true }).fill("org/vision");
    const acceptsImages = dialog.getByRole("switch", { name: "Accepts images", exact: true });
    await expect(acceptsImages).toBeVisible();
    await expect(acceptsImages).not.toBeChecked();
    await acceptsImages.check();
    await dialog.locator('[data-provider-action="save-custom"]').click();
    await expect(section.locator("[data-provider-editor]")).toHaveCount(0);
    expect(
      JSON.parse(readFileSync(join(data, "settings.json"), "utf8")).providers.custom[0].imageModels,
    ).toEqual(["org/vision"]);
    await app.close();
    app = await launch(data);
    const reopened = await openProviders(app);
    const reopenedDialog = reopened.locator("[data-provider-dialog]");
    const edit = reopened.getByRole("button", { name: "Edit Ollama", exact: true });
    const savedSwitch = reopenedDialog.getByRole("switch", { name: "Accepts images", exact: true });
    const model = reopenedDialog.getByLabel("Model", { exact: true });
    await edit.click();
    await expect(savedSwitch).toBeChecked();
    await model.fill("org/text");
    await expect(savedSwitch).not.toBeChecked();
    await model.fill("org/vision");
    await expect(savedSwitch).toBeChecked();
    await savedSwitch.uncheck();
    await reopenedDialog.locator('[data-provider-action="save-custom"]').click();
    await expect(reopened.locator("[data-provider-editor]")).toHaveCount(0);
    await edit.click();
    await expect(savedSwitch).not.toBeChecked();
    expect(
      JSON.parse(readFileSync(join(data, "settings.json"), "utf8")).providers.custom[0].imageModels,
    ).toEqual([]);
  } finally {
    await app?.close();
    await rm(data, { recursive: true, force: true });
  }
});

// REQ-UX-2ccfac13
test("custom connections offer a 300 s response timeout and save the entered value", async () => {
  test.slow();
  const data = await mkdtemp(join(tmpdir(), "vera-response-timeout-"));
  let app: ElectronApplication | undefined;
  try {
    app = await launch(data);
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.locator('[data-section="providers"]').click();
    const section = page.locator('[data-settings-section="providers"]');
    const dialog = section.locator("[data-provider-dialog]");
    await section.getByRole("button", { name: "Add provider", exact: true }).click();
    await dialog.locator("[data-provider-preset]").selectOption("ollama");
    await dialog.getByLabel("Model", { exact: true }).fill("org/slow");
    const timeout = dialog.getByLabel("Response timeout (s)", { exact: true });
    await expect(timeout).toHaveValue("300");
    await timeout.fill("600");
    await dialog.locator('[data-provider-action="save-custom"]').click();
    await expect(section.locator("[data-provider-editor]")).toHaveCount(0);
    expect(
      JSON.parse(readFileSync(join(data, "settings.json"), "utf8")).providers.custom[0]
        .responseTimeoutSeconds,
    ).toBe(600);
    await section.getByRole("button", { name: "Edit Ollama", exact: true }).click();
    await expect(timeout).toHaveValue("600");
  } finally {
    await app?.close();
    await rm(data, { recursive: true, force: true });
  }
});

test("custom provider add edit remove and explicit weak storage choices", async () => {
  const data = await mkdtemp(join(tmpdir(), "vera-custom-"));
  let app: ElectronApplication | undefined;
  try {
    app = await launch(data);
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.locator('[data-section="providers"]').click();
    const section = page.locator('[data-settings-section="providers"]');
    const dialog = section.locator("[data-provider-dialog]");
    await section.getByRole("button", { name: "Add provider", exact: true }).click();
    await dialog.locator("[data-provider-preset]").selectOption("ollama");
    await dialog.getByLabel("Endpoint name", { exact: true }).fill("Local fixture");
    await dialog.getByLabel("Base URL", { exact: true }).fill("http://localhost:11434/v1");
    await dialog.getByLabel("Model", { exact: true }).fill("fake-model");
    await dialog
      .locator('[data-provider-editor="custom"]')
      .getByRole("button", { name: "Save", exact: true })
      .click();
    const row = section.locator('[data-provider="custom:local-fixture"]');
    await expect(row).toBeVisible();
    await row.getByRole("button", { name: "Edit Local fixture", exact: true }).click();
    await dialog.getByLabel("Model", { exact: true }).fill("edited-fake-model");
    await dialog.getByLabel("Endpoint API key", { exact: true }).fill(key);
    await dialog
      .locator('[data-provider-editor="custom"]')
      .getByRole("button", { name: "Save", exact: true })
      .click();
    const list = await page.evaluate(() =>
      (window as unknown as { vera: VeraBridge }).vera.invoke("providers.list", {}),
    );
    if (!list.secureStorage)
      await section.getByRole("button", { name: "Store without secure encryption", exact: true }).click();
    await expect(section.locator('[data-provider-editor="custom"]')).toHaveCount(0);
    // The card lists the provider's catalog, not the configured model; the editor shows the saved edit.
    await row.getByRole("button", { name: "Edit Local fixture", exact: true }).click();
    await expect(dialog.getByLabel("Model", { exact: true })).toHaveValue("edited-fake-model");
    await expect(dialog.getByLabel("Endpoint API key", { exact: true })).toHaveValue("");
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await audit(app);
    await row.getByRole("button", { name: "Remove Local fixture", exact: true }).click();
    await page.locator("[data-confirmation-accept]").click();
    await expect(row).toHaveCount(0);
    await audit(app);
    await app.close();
    app = await launch(data);
    expect(
      (
        await (
          await app.firstWindow()
        ).evaluate(() => (window as unknown as { vera: VeraBridge }).vera.invoke("providers.list", {}))
      ).custom,
    ).toEqual([]);
  } finally {
    await app?.close();
    await rm(data, { recursive: true, force: true });
  }
});
