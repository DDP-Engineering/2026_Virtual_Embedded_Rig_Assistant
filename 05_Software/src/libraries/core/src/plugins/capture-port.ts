import {
  type CaptureAnalysis,
  type CaptureFrameReference,
  type CaptureReference,
  dumpcapPluginId,
  wiresharkPluginId,
} from "@vera/shared";
import type { ToolContext } from "../tools/context.js";
import type { WriteQueue } from "../workbench/write-queue.js";
import type { ProgramRunner } from "./runner.js";
import type { LoadedPlugin } from "./store.js";

export interface CaptureWriteAccess {
  queue: WriteQueue;
  assertWritable(): void;
}

export type PrepareCaptureFrame = (
  context: ToolContext,
  evidence: { capture: CaptureReference; frame: CaptureFrameReference; analysis: CaptureAnalysis },
  displayFilter: string | undefined,
  runner: ProgramRunner,
  executable: string,
  snapshotFolder: string,
  snapshotPath: string,
  signal: AbortSignal,
) => Promise<{ args: string[]; filterAdjusted: boolean }>;

export function officialCapturePlugin(plugin: Pick<LoadedPlugin, "manifest" | "record">) {
  return plugin.manifest.id === wiresharkPluginId && plugin.record.tier === "official";
}

export function officialDumpcapPlugin(plugin: Pick<LoadedPlugin, "manifest" | "record">) {
  return plugin.manifest.id === dumpcapPluginId && plugin.record.tier === "official";
}

export function captureProfileEnvironment(folder: string) {
  return {
    WIRESHARK_CONFIG_DIR: folder,
    WIRESHARK_DATA_DIR: folder,
    WIRESHARK_PLUGIN_DIR: folder,
    WIRESHARK_EXTCAP_DIR: folder,
    HOME: folder,
    APPDATA: folder,
    LOCALAPPDATA: folder,
    USERPROFILE: folder,
    XDG_CONFIG_HOME: folder,
    XDG_CONFIG_DIRS: folder,
    XDG_DATA_HOME: folder,
    XDG_DATA_DIRS: folder,
    LUA_PATH: "",
    LUA_CPATH: "",
    LC_ALL: "C",
  };
}
