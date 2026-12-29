import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, request as forwardTo, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron, expect, test } from "@playwright/test";

const port = (server: Server) => (server.address() as AddressInfo).port;

test("provider discovery and model calls of the main process go through Chromium's proxy (REQ-PLAT-6e8e74e1)", async () => {
  test.setTimeout(120000);
  // A model server that only the proxy below leads to: the app is given a host name that resolves nowhere.
  const server = createServer((request, response) => {
    if (request.url === "/api/v1/models")
      return void response.writeHead(200, { "content-type": "application/json" }).end(
        JSON.stringify({
          models: [
            {
              type: "llm",
              key: "qwen/test",
              display_name: "Qwen test",
              max_context_length: 262144,
              loaded_instances: [{ config: { context_length: 65536 } }],
              capabilities: { trained_for_tool_use: true },
            },
          ],
        }),
      );
    if (request.url === "/v1/models")
      return void response
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify({ data: [{ id: "qwen/test" }] }));
    let raw = "";
    request.on("data", (part) => {
      raw += part;
    });
    request.on("end", () => {
      const body = JSON.parse(raw);
      response.writeHead(200, { "content-type": "text/event-stream" });
      const send = (delta: unknown, finish: unknown = null) =>
        response.write(
          `data: ${JSON.stringify({ id: "test", model: body.model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`,
        );
      if (body.tools) {
        send({
          tool_calls: [
            {
              index: 0,
              id: "echo",
              type: "function",
              function: { name: "echo", arguments: '{"text":"OK"}' },
            },
          ],
        });
        send({}, "tool_calls");
      } else {
        // Two pieces: the provider test's streaming step wants more than one.
        send({ content: "O" });
        send({ content: "K" });
        send({}, "stop");
      }
      response.end("data: [DONE]\n\n");
    });
  });
  const proxied: string[] = [];
  const proxy = createServer((request, response) => {
    proxied.push(request.url ?? "");
    const forward = forwardTo(
      {
        host: "127.0.0.1",
        port: port(server),
        path: new URL(request.url ?? "").pathname,
        method: request.method,
        headers: request.headers,
        agent: false,
      },
      (answer) => {
        response.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(response);
      },
    );
    forward.on("error", () => response.destroy());
    response.on("close", () => forward.destroy());
    request.pipe(forward);
  });
  for (const listener of [server, proxy]) {
    listener.listen(0, "127.0.0.1");
    await once(listener, "listening");
  }
  const data = await mkdtemp(join(tmpdir(), "vera-system-proxy-"));
  const env: Record<string, string> = Object.fromEntries(
    Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.ELECTRON_RENDERER_URL;
  const app = await _electron.launch({
    executablePath: join(
      process.cwd(),
      "node_modules/electron/dist",
      process.platform === "win32" ? "electron.exe" : "electron",
    ),
    chromiumSandbox: true,
    args: [
      process.env.VERA_BUILD_ROOT ? join(process.env.VERA_BUILD_ROOT, "main/index.js") : "src/apps/desktop",
      `--user-data-dir=${data}`,
      // Stands for a proxy in the system's settings.
      `--proxy-server=http://127.0.0.1:${port(proxy)}`,
    ],
    env,
  });
  try {
    const page = await app.firstWindow();
    await page.locator('[data-i18n="nav.settings"]').click();
    await page.locator('[data-section="providers"]').click();
    const dialog = page.locator("[data-provider-dialog]");
    await page.locator('[data-action="add-provider"]').click();
    await dialog.locator("[data-provider-preset]").selectOption("lmstudio");
    await dialog.locator("[data-discovery-endpoint]").fill("http://lmstudio.test:1234");
    await dialog.locator('[data-action="discover-models"]').click();
    await expect(dialog.locator("[data-discovered-model]")).toHaveValue("qwen/test");
    await dialog.locator('[data-provider-action="save-lmstudio"]').click();
    await expect(dialog).toHaveCount(0);
    const row = page.locator('[data-provider="custom:lm-studio"]');
    await row.locator("[data-provider-test]").click();
    await expect(row.locator(".provider-test-status")).toHaveText("Test passed");
    expect(proxied).toContain("http://lmstudio.test:1234/api/v1/models");
    expect(proxied).toContain("http://lmstudio.test:1234/v1/chat/completions");
  } finally {
    await app.close();
    for (const listener of [server, proxy]) {
      listener.closeAllConnections();
      await new Promise<void>((resolve) => listener.close(() => resolve()));
    }
    await rm(data, { recursive: true, force: true });
  }
});
