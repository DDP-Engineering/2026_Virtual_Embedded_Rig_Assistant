import { randomUUID } from "node:crypto";
import type { SettingsService, WorkbenchService } from "@vera/core";
import { type TerminalWebRequest, veraError, type WorkbenchConfig } from "@vera/shared";
import type { WebAccessService } from "./web-access.js";

/** Only this connection can cancel its attempt. Web writes use Desktop's serialized authority. */
export class TerminalWeb {
  private testing = false;
  private cancel: (() => void) | undefined;
  async call(
    request: TerminalWebRequest,
    host: { webAccess: WebAccessService; settings: SettingsService },
    workbench: WorkbenchService,
    signal: AbortSignal,
  ) {
    const { webAccess, settings } = host;
    if (request.action === "cancel") {
      this.cancel?.();
      return;
    }
    if (request.action === "test") {
      if (this.testing) throw veraError("BUSY");
      const testId = randomUUID();
      const cancel = () => {
        webAccess.cancelTest({ testId });
      };
      this.testing = true;
      this.cancel = cancel;
      signal.addEventListener("abort", cancel, { once: true });
      try {
        const { status, durationMs } = await webAccess.test({ ...request.options, testId });
        return { status, durationMs };
      } finally {
        signal.removeEventListener("abort", cancel);
        this.cancel = undefined;
        this.testing = false;
      }
    }
    const app = () => settings.get().settings.interactiveBrowser === true;
    if (request.action === "get") {
      const revision = webAccess.revision;
      const web = await webAccess.get();
      if (webAccess.revision !== revision) throw veraError("CONFLICT");
      const { config, readOnly } = workbench.getSnapshot();
      return {
        revision,
        web,
        app: app(),
        bench: config.interactive_browser === true,
        workbench: config.id,
        readOnly: !!readOnly,
      };
    }
    const { expected } = request;
    function validateBench(current: WorkbenchConfig) {
      signal.throwIfAborted();
      if (current.id !== expected.workbench || (current.interactive_browser === true) !== expected.bench)
        throw veraError("CONFLICT");
    }
    function guard() {
      validateBench(workbench.getSnapshot().config);
      if (app() !== expected.app) throw veraError("CONFLICT");
      return true;
    }
    guard();
    if (request.action === "remove")
      return webAccess.removeKey({ provider: request.provider }, expected.revision, guard);
    const benchChanged = request.bench !== expected.bench;
    if (benchChanged && workbench.getSnapshot().readOnly) throw veraError("DENIED");
    if (request.web) {
      const result = await webAccess.save(request.web, expected.revision, guard);
      if (result.status === "consent-required") return result;
    }
    if (request.app !== expected.app) await settings.update({ interactiveBrowser: request.app }, guard);
    if (benchChanged)
      await workbench.updateConfig(
        { interactive_browser: request.bench },
        expected.workbench,
        [],
        {},
        undefined,
        async (current) => validateBench(current),
      );
    return { status: "saved" };
  }
}
