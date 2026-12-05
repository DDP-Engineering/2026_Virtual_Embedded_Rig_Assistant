import { prepareWiresharkFrame } from "./desktop.js";
import { wiresharkCaptureTool, wiresharkDeriveTool, wiresharkImportTool } from "./tool.js";

export default {
  tools: [wiresharkCaptureTool, wiresharkDeriveTool, wiresharkImportTool],
  prepareCaptureFrame: prepareWiresharkFrame,
};
