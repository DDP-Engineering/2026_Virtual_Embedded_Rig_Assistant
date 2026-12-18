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
import { discoverProvider } from "./provider-discovery.js";
import type { ProviderSettings } from "./provider-settings.js";
import { subscriptionStore } from "./subscription-store.js";

/** How long a background read of LM Studio's loaded models may take. */
const LOADED_WINDOW_WAIT_MS = 5000;

/** Main owns gateway lifetime, current settings, credentials, and retained-secret scrubbing. */
export class ProviderGateway {
  readonly api: LlmGateway;
  private closed = false;
  private readonly lifetime = new AbortController();
  private readonly active = new Set<Promise<unknown>>();
  /**
   * The context length of each LM Studio model as the server last reported it loaded, by provider and
   * model. A model set up while unloaded saved its maximum (1,048,576 for a model LM Studio then loaded
   * with 96,000), and budgeting for the maximum let a conversation run into the server's limit.
   */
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
        subscriptionCredentials: subscriptionStore(credentials),
        scrub: (text) => credentials.scrub(text),
        knownSecrets: () => credentials.knownSecrets(),
        now: () => clock.now().getTime(),
        presets: providers.presets,
        beginOpenAiRateLimitObservation: (modelRef) => providers.openAiRateLimits.begin(modelRef),
        ...(fetcher ? { fetch: fetcher } : {}),
        // The application's header wait for hosted providers, read at each request (REQ-FUNC-73ca575e).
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
  /**
   * Reads the loaded context lengths again after a request, in the background: nothing waits for it,
   * and a failure keeps the last known values. The next request uses what it finds.
   */
  private refreshLoadedWindows(provider: string): void {
    if (this.closed || this.refreshing.has(provider)) return;
    const custom = this.settings.get().settings.providers.custom.find((c) => `custom:${c.slug}` === provider);
    if (custom?.protocol !== "lmstudio") return;
    this.refreshing.add(provider);
    void this.track(() =>
      discoverProvider(
        { endpoint: custom.baseUrl, savedId: provider },
        {
          settings: this.settings,
          credentials: this.credentials,
          signal: AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(LOADED_WINDOW_WAIT_MS)]),
          ...(this.fetcher ? { fetch: this.fetcher } : {}),
        },
      ),
    )
      .then(({ models }) => {
        for (const model of models)
          if (model.loadedContextWindow)
            this.loadedWindows.set(`${provider}/${model.id}`, model.loadedContextWindow);
      })
      .catch(() => {})
      .finally(() => this.refreshing.delete(provider));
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
    // The key is a local draft until providers.save. Register it for masking even if validation fails.
    if (typeof input?.apiKey === "string") this.credentials.registerSecret(input.apiKey);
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
            scrub: (text) => this.credentials.scrub(text),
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
      const testOutputBudget = resolved?.preset.testOutputBudget;
      const testKey = slot ? await this.credentials.read(slot, { signal: this.lifetime.signal }) : undefined;
      const result = providerTestResultSchema.parse(
        await testConnection(
          timedGateway(this.api, resolveAdvanced("noOutputTimeout", { app: settings.advanced }).value * 1000),
          id,
          model,
          this.lifetime.signal,
          () => this.clock.now().getTime(),
          (text) => this.credentials.scrub(text),
          {
            onStep,
            ...(profile?.reasoningOptions?.includes("off")
              ? { reasoning: "off" }
              : profile?.reasoningOptions?.includes("low")
                ? { reasoning: "low", maxOutputTokens: 4096 }
                : profile?.reasoningOptions?.includes("on")
                  ? { reasoning: "on", maxOutputTokens: 4096 }
                  : hosted && (testOutputBudget || profile?.reasoning)
                    ? { maxOutputTokens: testOutputBudget ?? 4096 }
                    : {}),
          },
        ),
      );
      const tools = result.steps.find((s) => s.step === "tools");
      if (
        before &&
        (!model || model === before.model) &&
        tools?.status !== "skipped" &&
        tools?.error?.messageKey !== "provider.timeout"
      ) {
        if (!before.preset) await this.providers.recordToolSupport(before, tools?.status === "pass");
        // A manual entry without a profile can receive a fallback model response.
        // Hosted models report capabilities from catalog fields and exact documented profiles.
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
