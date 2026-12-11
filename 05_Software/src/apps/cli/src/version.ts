import { createRequire } from "node:module";

declare const __VERA_CLI_VERSION__: string | undefined;

/**
 * The CLI's own version, embedded in packaged builds and resolved from the workspace for source runners.
 */
export const cliVersion =
  typeof __VERA_CLI_VERSION__ === "string"
    ? __VERA_CLI_VERSION__
    : (createRequire(import.meta.url)("@vera/cli/package.json").version as string);
