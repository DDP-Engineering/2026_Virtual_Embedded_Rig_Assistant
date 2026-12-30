import type { Clock, SettingsService } from "@vera/core";
import {
  createPiAiGateway,
  discoverPresetModels,
  type LlmGateway,
  resolveCuratedConnection,
  resolveModelReference,
  resolveProviderBinding,
  testConnection,
  timedGateway,
} from "@vera/core";
import {
  acceptsImages,
  type CuratedDiscovery,
  type CuratedDiscoveryRequest,
  curatedDiscoveryRequestSchema,
  curatedDiscoverySchema,
  isHostedCatalog,
  type ProviderCatalog,
  type ProviderDiscoveryRequest,
  type ProviderTestResult,
  type ProviderTestStep,
  providerCatalogSchema,
  providerTestResultSchema,
  resolveAdvanced,
  samePresetBinding,
  veraError,
  veraErrorSchema,
} from "@vera/shared";
import type { CredentialFile } from "./credentials.js";
import { runningOllamaModels } from "./ollama-running.js";
import { discoverProvider } from "./provider-discovery.js";
import type { ProviderSettings } from "./provider-settings.js";

const LOADED_WINDOW_WAIT_MS = 5000;

export class ProviderGateway {
  readonly api: LlmGateway;
  private closed = false;
  private readonly lifetime = new AbortController();
  private readonly active = new Set<Promise<unknown>>();
  private readonly loadedWindows = new Map<string, number>();
  private readonly refreshing = new Set<string>();
  constructor(
    private readonly settings: SettingsService,
    private readonly credentials: CredentialFile,
    private readonly providers: ProviderSettings,
    private readonly clock: Clock,
    gateway?: LlmGateway,
    private readonly defaultReference?: () => string,
    private readonly fetcher?: typeof fetch,
  ) {
    this.api =
      gateway ??
      createPiAiGateway({
        settings: () => settings.get().settings,
        credentials,
        subscriptionCredentials: credentials,
        now: () => clock.now().getTime(),
        presets: providers.presets,
        beginOpenAiRateLimitObservation: (modelRef) => providers.openAiRateLimits.begin(modelRef),
        ...(fetcher ? { fetch: fetcher } : {}),
        headerWaitMs: () =>
          resolveAdvanced("headerWait", { app: settings.get().settings.advanced }).value * 1000,
        loadedContextWindow: (provider, id) => this.loadedWindows.get(`${provider}/${id}`),
        localModelUsed: (provider) => this.refreshLoadedWindows(provider),
      });
  }
  modelReference(session?: string | null, workbench?: string | null): string {
    return resolveModelReference(
      session,
      workbench,
      this.defaultReference?.() ?? this.settings.get().settings.defaultModel,
    );
  }
  private track<T>(operation: () => Promise<T>): Promise<T> {
    if (this.closed) return Promise.reject(veraError("DENIED"));
    const task = Promise.resolve().then(operation);
    this.active.add(task);
    void task.then(
      () => this.active.delete(task),
      () => this.active.delete(task),
    );
    return task;
  }
  private refreshLoadedWindows(provider: string): void {
    if (this.closed || this.refreshing.has(provider)) return;
    const custom = this.settings.get().settings.providers.custom.find((c) => `custom:${c.slug}` === provider);
    if (!custom?.protocol) return;
    const { baseUrl, protocol } = custom;
    this.refreshing.add(provider);
    void this.track(() => this.readLoadedWindows(provider, baseUrl, protocol))
      .then((windows) => {
        for (const [id, window] of windows) this.loadedWindows.set(`${provider}/${id}`, window);
      })
      .catch(() => {})
      .finally(() => this.refreshing.delete(provider));
  }
  private async readLoadedWindows(
    provider: string,
    baseUrl: string,
    protocol: "lmstudio" | "ollama",
  ): Promise<Map<string, number>> {
    const signal = AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(LOADED_WINDOW_WAIT_MS)]);
    if (protocol === "ollama") {
      const credential = await this.credentials.read(provider, { signal });
      return runningOllamaModels(baseUrl, {
        key: credential?.type === "api_key" ? credential.key : undefined,
        signal,
        fetch: this.fetcher,
      });
    }
    const { models } = await discoverProvider(
      { endpoint: baseUrl, savedId: provider },
      {
        settings: this.settings,
        credentials: this.credentials,
        signal,
        ...(this.fetcher ? { fetch: this.fetcher } : {}),
      },
    );
    return new Map(
      models.flatMap((m) => (m.loadedContextWindow ? [[m.id, m.loadedContextWindow] as const] : [])),
    );
  }
  discover(request: ProviderDiscoveryRequest) {
    return this.track(() =>
      discoverProvider(request, {
        settings: this.settings,
        credentials: this.credentials,
        signal: this.lifetime.signal,
        ...(this.fetcher ? { fetch: this.fetcher } : {}),
      }),
    );
  }
  discoverPreset(input: CuratedDiscoveryRequest): Promise<CuratedDiscovery> {
    return this.track(async () => {
      const parsed = curatedDiscoveryRequestSchema.safeParse(input);
      if (!parsed.success) return { status: "failed", error: veraError("INVALID") };
      const request = parsed.data;
      const signal = this.lifetime.signal;
      try {
        const { binding } = resolveProviderBinding(this.providers.presets, request.preset);
        let key = request.apiKey;
        if (request.savedId) {
          const saved = this.settings
            .get()
            .settings.providers.custom.find((p) => `custom:${p.slug}` === request.savedId);
          if (!saved || !samePresetBinding(saved.preset, request.preset)) throw veraError("DENIED");
          const { slot } = resolveCuratedConnection(saved, this.providers.presets);
          if (key === undefined) {
            const credential = await this.credentials.read(slot, { signal });
            if (credential?.type === "api_key") key = credential.key;
          }
        }
        const result = await discoverPresetModels(
          binding,
          key,
          {
            timeoutMs:
              resolveAdvanced("providerDiscoveryTimeout", { app: this.settings.get().settings.advanced })
                .value * 1000,
            ...(this.fetcher ? { fetch: this.fetcher } : {}),
          },
          signal,
        );
        return curatedDiscoverySchema.parse(result);
      } catch (failure) {
        const error = veraErrorSchema.safeParse(failure);
        return {
          status: "failed",
          error: error.success ? error.data : veraError(signal.aborted ? "DENIED" : "PROVIDER"),
        };
      }
    });
  }
  imageCapability(draftModel: string | null) {
    return this.track(async () => {
      const reference = this.modelReference(null, draftModel);
      await this.api.prepareModel?.(reference);
      return { acceptsImages: acceptsImages(this.api.capabilities(reference)) };
    });
  }
  /** The reasoning levels of a model outside a session. */
  reasoningOptions(reference: string): Promise<string[]> {
    return this.track(async () => {
      await this.api.prepareModel?.(reference);
      return [...(this.api.capabilities(reference).reasoningOptions ?? [])];
    });
  }
  models(id: string, signal?: AbortSignal): Promise<ProviderCatalog> {
    return this.track(async () =>
      providerCatalogSchema.parse(
        await this.api.models(
          id,
          signal ? AbortSignal.any([signal, this.lifetime.signal]) : this.lifetime.signal,
        ),
      ),
    );
  }
  test(id: string, model?: string, onStep?: (step: ProviderTestStep) => void): Promise<ProviderTestResult> {
    return this.track(async () => {
      const settings = this.settings.get().settings;
      const before = settings.providers.custom.find((c) => `custom:${c.slug}` === id);
      const resolved = before?.preset ? resolveCuratedConnection(before, this.providers.presets) : undefined;
      const slot = resolved?.slot;
      const profile = resolved?.binding.models?.find(({ id }) => id === (model ?? before?.model));
      const hosted = isHostedCatalog(resolved?.binding.catalog);
      const testKey = slot ? await this.credentials.read(slot, { signal: this.lifetime.signal }) : undefined;
      const result = providerTestResultSchema.parse(
        await testConnection(
          timedGateway(this.api, resolveAdvanced("noOutputTimeout", { app: settings.advanced }).value * 1000),
          id,
          model,
          this.lifetime.signal,
          () => this.clock.now().getTime(),
          {
            onStep,
            ...(profile?.reasoningOptions?.includes("off")
              ? { reasoning: "off" }
              : profile?.reasoningOptions?.includes("low")
                ? { reasoning: "low" }
                : profile?.reasoningOptions?.includes("on")
                  ? { reasoning: "on" }
                  : {}),
          },
        ),
      );
      const tools = result.steps.find((s) => s.step === "tools");
      if (
        before &&
        (!model || model === before.model) &&
        tools?.status !== "skipped" &&
        tools?.error?.messageKey !== "provider.timeout" &&
        tools?.error?.messageKey !== "provider.emptyReply"
      ) {
        if (!before.preset) await this.providers.recordToolSupport(before, tools?.status === "pass");
        else if (
          !hosted &&
          ((!resolved?.binding.keyScope && resolved?.binding.catalog.kind !== "manual") || profile) &&
          tools?.status === "pass" &&
          testKey?.type === "api_key" &&
          testKey.key
        )
          await this.providers.recordToolSupport(before, true, testKey.key);
      }
      return result;
    });
  }
  async close(): Promise<void> {
    this.closed = true;
    this.lifetime.abort();
    await Promise.allSettled([...this.active]);
  }
}
