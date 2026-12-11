import { randomUUID } from "node:crypto";
import type { PluginCatalog, PluginStore, ProvisionerStore, WorkbenchService } from "@vera/core";
import {
  credentialReferenceSchema,
  type PluginCredentialScope,
  type PluginProgramStatus,
  type PluginReview,
  partsSupplierIdSchema,
  pluginIdSchema,
  pluginPathRequestSchema,
  type TerminalPluginReview,
  type TerminalSetupRequest,
  veraError,
} from "@vera/shared";
import type { PartsAccessService } from "./parts-access.js";
import type { PluginCredentialService } from "./plugin-credentials.js";
import type { TerminalCapabilityHost } from "./terminal-capabilities.js";

export interface TerminalPluginHost extends TerminalCapabilityHost {
  plugins: PluginStore;
  catalog: PluginCatalog;
  pluginCredentials: Record<PluginCredentialScope, PluginCredentialService>;
  partsAccess: PartsAccessService;
  provisionPlugin(
    store: ProvisionerStore,
    workbenchId: string,
    id: string,
    signal: AbortSignal,
  ): Promise<PluginProgramStatus[]>;
}
type Review = Extract<TerminalSetupRequest, { action: "review" }>;
type Save = Extract<TerminalSetupRequest, { action: "credential" }>;
type Pending = {
  token: string;
  request: Review;
  id: string;
  sha256: string;
  runtimeKey?: string;
  folder: string;
  enabled: boolean;
};

/** Only the server can authorize an operation. The terminal returns a single-use receipt. */
export class TerminalPluginSetup {
  private pending?: Pending | undefined;
  async call(
    request: TerminalSetupRequest,
    host: TerminalPluginHost,
    workbench: WorkbenchService,
    signal: AbortSignal,
  ) {
    signal.throwIfAborted();
    const { folder, config } = workbench.getSnapshot();
    const scoped = host.plugins.forWorkbench(folder);
    const credentials = host.credentials;
    const previous = this.pending;
    this.pending = undefined;
    if (request.action === "catalog") {
      const { plugins } = await host.catalog.view({ signal });
      return plugins.map((p) => p.id).filter((id) => !credentials.containsSecret(id));
    }
    if (request.action === "review") {
      const { source, target } = request;
      if (
        credentials.containsSecret(target) ||
        !(
          source === "local"
            ? pluginPathRequestSchema.safeParse({ path: target })
            : pluginIdSchema.safeParse(target)
        ).success
      )
        throw veraError("INVALID");
      let review: PluginReview;
      let origin = target,
        tier: string | undefined,
        runtimeKey: string | undefined;
      if (source === "catalog") {
        const result = await host.catalog.review(target, signal);
        review = result.review;
        origin = result.source;
        tier = result.tier;
      } else if (source === "trust") {
        review = await scoped.reviewScoped(target);
        origin = review.path;
      } else if (source === "provision") {
        const loaded = await scoped.load(target);
        runtimeKey = loaded.runtimeKey;
        origin = loaded.folder;
        tier = loaded.record.tier;
        review = {
          path: origin,
          kind: "folder",
          manifest: loaded.manifest,
          issues: [],
          sha256: loaded.record.sha256,
        };
      } else review = await host.plugins.review(target);
      const { manifest, sha256 } = review;
      const id = manifest?.id ?? target;
      if (source !== "local" && id !== target) throw veraError("CONFLICT");
      const enabled = config.plugins.enabled.includes(id);
      const result: TerminalPluginReview = {
        source: origin,
        id,
        sha256,
        tier,
        workbench: config.name,
        enabled,
        version: manifest?.version ?? "",
        installed: review.installed?.version,
        programs: Object.entries(manifest?.programs ?? {}).map(
          ([name, value]) => name + "  " + JSON.stringify(value),
        ),
        rules: manifest?.rules?.map((r) => JSON.stringify(r)),
        issues: review.issues.map((i) =>
          i.code === "id" ? "id" : [i.code, i.path, i.issue].filter(Boolean).join(" "),
        ),
      };
      if (manifest && !review.issues.length) {
        const token = randomUUID();
        this.pending = { token, request, id, sha256, folder, enabled, ...(runtimeKey ? { runtimeKey } : {}) };
        result.token = token;
      }
      return credentials.sanitize(result);
    }
    if (request.action === "apply") {
      if (!previous || request.token !== previous.token || previous.folder !== folder)
        throw veraError("CONFLICT");
      const {
        id,
        sha256,
        request: { source, target },
        runtimeKey,
      } = previous;
      if (previous.enabled !== config.plugins.enabled.includes(id)) throw veraError("CONFLICT");
      if (source === "provision") {
        // The provisioning queue may open the package much later. Guard every load inside that queue.
        const store: ProvisionerStore = {
          async load(key) {
            const loaded = await scoped.load(key);
            if (key !== id || loaded.record.sha256 !== sha256 || loaded.runtimeKey !== runtimeKey)
              throw veraError("CONFLICT");
            return loaded;
          },
          recordPrograms: (...args) => scoped.recordPrograms(...args),
        };
        try {
          const programs = await host.provisionPlugin(store, config.id, id, signal);
          return { id, programs: credentials.sanitize(programs) };
        } finally {
          host.pluginsChanged(id);
        }
      }
      if (source === "trust") await scoped.trustScoped(id, sha256);
      else if (source === "catalog") await host.catalog.install(id, sha256);
      else {
        if ((await host.plugins.review(target)).sha256 !== sha256) throw veraError("CONFLICT");
        signal.throwIfAborted();
        await host.plugins.install(target, sha256);
      }
      host.pluginsChanged(id);
      return { id };
    }
    const { id } = request;
    if (request.action === "credential") credentials.registerSecret(request.secret);
    const loaded = await scoped.load(id);
    const settings = loaded.manifest.settings ?? {};
    const { sha256 } = loaded.record;
    if (request.action === "credential") {
      if (request.sha256 !== sha256) throw veraError("CONFLICT");
      const entry = settings[request.name];
      if (entry?.kind !== "secret" || entry.scope !== request.scope) throw veraError("INVALID");
      await loaded.verify?.();
      signal.throwIfAborted();
      await saveCredential(request, host);
    }
    const states = await host.pluginSettingStates(folder, settings);
    return credentials.sanitize({ id, sha256, settings, states, secure: credentials.secureStorage });
  }
}

/** Weak storage uses the Desktop memory-only option. No terminal command approves plaintext persistence. */
async function saveCredential({ ref, secret, scope, username }: Save, host: TerminalPluginHost) {
  if (host.credentials.containsSecret(ref)) throw veraError("INVALID");
  if (scope === "parts") {
    const parsed = partsSupplierIdSchema.safeParse(ref);
    if (!parsed.success) throw veraError("INVALID");
    await host.partsAccess.saveKey(parsed.data, { secret, ...(username ? { id: username } : {}) });
    return;
  }
  if (!credentialReferenceSchema.safeParse(ref).success || (scope === "wokwi" && username !== undefined))
    throw veraError("INVALID");
  await host.pluginCredentials[scope].save({
    ref,
    storageConsent: false,
    ...(scope === "wokwi" ? { token: secret } : { username, password: secret }),
  });
}
