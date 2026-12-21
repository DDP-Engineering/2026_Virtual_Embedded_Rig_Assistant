export function createEmbeddingWarmup<T>(options: {
  hasVectors: (workbenchId: string) => Promise<T | undefined>;
  embed: (target: T, signal: AbortSignal) => Promise<unknown>;
}) {
  let current: { workbenchId: string; controller: AbortController } | undefined;
  return {
    request(workbenchId: string): void {
      if (current?.workbenchId === workbenchId) return;
      current?.controller.abort();
      const controller = new AbortController();
      current = { workbenchId, controller };
      void options
        .hasVectors(workbenchId)
        .then((target) => {
          if (controller.signal.aborted) return;
          if (target !== undefined) return options.embed(target, controller.signal);
          current = undefined;
        })
        .catch(() => {});
    },
    cancel(): void {
      current?.controller.abort();
      current = undefined;
    },
  };
}
