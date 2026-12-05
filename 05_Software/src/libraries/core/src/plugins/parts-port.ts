import {
  type PartsAccessTestResult,
  type PartsCredential,
  type PartsSearchSettings,
  type PartsSupplierId,
  partsSearchPluginId,
  partsSupplierIds,
} from "@vera/shared";
import type { LoadedPlugin, PluginStore } from "./store.js";
import type { ToolModuleTrust } from "./tool-module-trust.js";
import { loadPluginToolModule } from "./tool-modules.js";

export class PartsAccessBlocked extends Error {
  constructor(readonly reason: "disabled" | "cancelled") {
    super(
      reason === "disabled"
        ? "Parts search is unavailable. Enable Web access and the official parts-search plugin for this workbench, and enable a supplier in the plugin’s Configuration on the Plugins page."
        : "Parts search request cancelled or its authorization changed.",
    );
  }
}

export interface PartsProviderHost {
  config(): { parts: PartsSearchSettings; webEnabled: boolean };
  getCredential(supplier: PartsSupplierId, signal: AbortSignal): Promise<PartsCredential | undefined>;
  now?: () => Date;
}

export interface PartsSearcher {
  search(args: unknown, signal: AbortSignal): Promise<object>;
}

export interface PartsProvider extends PartsSearcher {
  search(
    args: unknown,
    signal: AbortSignal,
    allowed?: (signal: AbortSignal) => Promise<boolean>,
  ): Promise<object>;
  test(supplier: PartsSupplierId, signal: AbortSignal): Promise<{ status: PartsAccessTestResult["status"] }>;
  revoke(): void;
  close(): Promise<void>;
}

export function configuredPartsProvider(
  store: PluginStore,
  trust: ToolModuleTrust,
  host: PartsProviderHost,
): PartsProvider {
  let active: { sha: string; provider: PartsProvider } | undefined;
  let closed = false;
  let queue = Promise.resolve();
  const current = async (): Promise<PartsProvider> => {
    const operation = queue.then(async () => {
      if (closed) throw new PartsAccessBlocked("cancelled");
      const plugin = await store.load(partsSearchPluginId).catch(() => undefined);
      if (!plugin) throw new PartsAccessBlocked("disabled");
      if (active?.sha === plugin.record.sha256) return active.provider;
      const module = await loadPluginToolModule(plugin, trust);
      if (!module?.createPartsProvider) throw new PartsAccessBlocked("disabled");
      await active?.provider.close();
      const provider = module.createPartsProvider(host);
      active = { sha: plugin.record.sha256, provider };
      return provider;
    });
    queue = operation.then(
      () => {},
      () => {},
    );
    return operation;
  };
  return {
    search: async (args, signal, allowed) => (await current()).search(args, signal, allowed),
    test: async (supplier, signal) => (await current()).test(supplier, signal),
    revoke: () => active?.provider.revoke(),
    close: async () => {
      closed = true;
      await queue;
      await active?.provider.close();
      active = undefined;
    },
  };
}

/** The tool stays hidden unless Web access is on, the plugin is loaded and a supplier is enabled. */
export function unavailablePartsTools(
  webEnabled: boolean,
  parts: PartsSearchSettings,
  pluginLoaded: boolean,
) {
  return webEnabled && pluginLoaded && partsSupplierIds.some((id) => parts.suppliers[id].enabled)
    ? []
    : ["parts_search"];
}

/** Only the reviewed official package opens the supplier accounts; a local copy with the same id does not. */
export function officialPartsPlugin(plugin: Pick<LoadedPlugin, "manifest" | "record">) {
  return plugin.manifest.id === partsSearchPluginId && plugin.record.tier === "official";
}
