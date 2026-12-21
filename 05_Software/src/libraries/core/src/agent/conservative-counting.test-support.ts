import { ContextCompactor } from "./compaction.js";

export function conservativeCompactor(): ContextCompactor {
  const compactor = new ContextCompactor();
  compactor.settings = { ...compactor.settings, calibrated: false };
  return compactor;
}

export const conservativeCounting = {
  app: () => ({ providerTokenCounts: false }),
  workbench: () => ({}),
};
