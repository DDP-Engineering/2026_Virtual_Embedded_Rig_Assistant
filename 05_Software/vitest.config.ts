import { availableParallelism } from "node:os";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    fsModuleCache: true,
    maxWorkers: Math.min(4, availableParallelism()),
    projects: [
      "src/libraries/*",
      "src/apps/*",
      "src/libraries/core/vitest.resources.config.ts",
      ...["tooling", "integration", "packaging", "plugins"].map((name, index) => ({
        test: {
          name,
          sequence: { groupOrder: index + 2 },
          fileParallelism: false,
          testTimeout: 30_000,
          ...(name === "integration"
            ? { globalSetup: ["tests/support/cli-bundle-setup.ts"], hookTimeout: 60_000 }
            : {}),
          setupFiles: ["tests/support/network-setup.ts"],
          include: [
            `tests/${name}/**/*.test.ts`,
            ...(name === "plugins" ? ["plugins/*/src/**/*.test.ts"] : []),
          ],
          environment: "node",
        },
      })),
    ],
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      reportsDirectory: "coverage",
    },
  },
});
