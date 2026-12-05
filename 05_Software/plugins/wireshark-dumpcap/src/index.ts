import { captureLifecycle } from "./live-session.js";
import { wiresharkDumpcapStartTool, wiresharkDumpcapTool } from "./tool.js";

export default { tools: [wiresharkDumpcapTool, wiresharkDumpcapStartTool], lifecycle: captureLifecycle };
