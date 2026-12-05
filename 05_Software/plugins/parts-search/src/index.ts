import type { PartsProviderHost } from "../../../src/libraries/core/src/plugins/parts-port.js";
import { ConfiguredPartsProvider } from "./configured.js";
import { partsSearchTool } from "./tool.js";

export default {
  tools: [partsSearchTool],
  createPartsProvider: (host: PartsProviderHost) => new ConfiguredPartsProvider(host),
};
