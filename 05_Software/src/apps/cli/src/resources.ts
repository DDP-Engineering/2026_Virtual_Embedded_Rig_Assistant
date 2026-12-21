import { fileURLToPath } from "node:url";

declare const __VERA_PACKAGED_CLI__: boolean | undefined;

export const packagedResources =
  typeof __VERA_PACKAGED_CLI__ !== "undefined" && __VERA_PACKAGED_CLI__
    ? fileURLToPath(new URL("../../", import.meta.url))
    : undefined;
