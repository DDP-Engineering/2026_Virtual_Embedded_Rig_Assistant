import type { ArtifactHost, ArtifactStore } from "./store.js";

export interface PluginArtifactAccess {
  queue: ArtifactHost["queue"];
  assertWritable(): void;
  save(
    args: Parameters<ArtifactStore["save"]>[1],
    signal: AbortSignal,
    authorize: () => Promise<unknown>,
    assertWritable: () => void,
  ): ReturnType<ArtifactStore["save"]>;
}

export function pluginArtifactAccess(host: ArtifactHost): PluginArtifactAccess {
  return {
    queue: host.queue,
    assertWritable: () => host.assertWritable(),
    save: (args, signal, authorize, assertWritable) =>
      host.store.save({ ...host, assertWritable }, args, signal, { authorize, exactContent: true }),
  };
}
