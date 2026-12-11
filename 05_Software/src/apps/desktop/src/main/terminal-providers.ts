import { setTimeout as wait } from "node:timers/promises";
import { type TerminalProviderRequest, veraError } from "@vera/shared";
import type { ChatgptAuth } from "./chatgpt-auth.js";
import type { CredentialFile } from "./credentials.js";
import type { ProviderGateway } from "./provider-gateway.js";
import type { ProviderSettings } from "./provider-settings.js";

export interface TerminalProviderHost {
  gateway(): ProviderGateway;
  auth(): ChatgptAuth;
  providers: ProviderSettings;
  credentials: CredentialFile;
  providerChanged?(id: string | undefined): void;
}

/** One login attempt belongs to one terminal. Closing it cannot cancel a different client. */
export class TerminalProviders {
  private owner: symbol | undefined;
  constructor(
    private host: TerminalProviderHost,
    private signal: AbortSignal,
  ) {}
  async cancel() {
    const owner = this.owner;
    this.owner = undefined;
    if (owner) await this.host.auth().cancel(owner);
  }
  private async login(start: boolean) {
    const auth = this.host.auth();
    if (start && this.owner) throw veraError("BUSY");
    const owner = start ? Symbol("terminal login") : this.owner;
    if (!owner) throw veraError("CONFLICT");
    this.owner = owner;
    try {
      let current = start ? await auth.login({ storageConsent: false }, owner) : await auth.status(owner);
      while (this.owner === owner) {
        this.signal.throwIfAborted();
        if (current.state === "idle" && current.connected) {
          this.owner = undefined;
          return {};
        }
        // The loopback callback can still win after the manual fallback appears.
        if (start && current.state === "manual" && current.promptId) return { prompt: current.promptId };
        if (current.state !== "pending" && current.state !== "manual") throw veraError("PROVIDER");
        await wait(180, undefined, { signal: this.signal });
        current = await auth.status(owner);
      }
      throw veraError("DENIED");
    } catch (error) {
      if (this.owner === owner) await this.cancel();
      throw error;
    }
  }
  async handle(r: TerminalProviderRequest) {
    const { providers, credentials } = this.host;
    const gateway = this.host.gateway();
    this.signal.throwIfAborted();
    switch (r.action) {
      case "list": {
        const list = await providers.list();
        return credentials.sanitize({
          ...list,
          openai: { ...list.openai, hint: null },
          custom: list.custom.map((c) => ({ ...c, hint: null })),
          connected: (await this.host.auth().status()).connected,
        });
      }
      case "test":
        return gateway.test(r.id, r.model);
      case "login":
      case "wait":
        return this.login(r.action === "login");
      case "redirect":
        if (!this.owner) throw veraError("CONFLICT");
        await this.host.auth().login({ promptId: r.prompt, manualCode: r.value }, this.owner);
        return;
      case "cancel":
        return this.cancel();
      case "models":
        return (await gateway.models(r.id, this.signal)).models
          .map((m) => m.id)
          .filter((id) => !credentials.containsSecret(id));
      case "discover":
        return gateway.discover(r.value);
      case "preset":
        return gateway.discoverPreset(r.value);
      case "save": {
        const value = r.value;
        this.signal.throwIfAborted();
        await providers.save({ ...value, storageConsent: false }, { bindKeyToEndpoint: true });
        this.host.providerChanged?.(value.provider === "custom" ? value.id : undefined);
        return;
      }
      case "enable": {
        const ids = new Set((await gateway.models(r.id, this.signal)).models.map((m) => m.id));
        if (r.models.some((id) => !ids.has(id))) throw veraError("INVALID");
        this.signal.throwIfAborted();
        await providers.enableModels({ providers: [{ id: r.id, models: r.models }] });
        return;
      }
      case "remove":
        if (r.id === "chatgpt") await this.host.auth().logout();
        else await providers.remove({ id: r.id });
        this.host.providerChanged?.(r.id);
    }
  }
}
