import { spawn } from "node:child_process";
import { NodeProcessHost } from "@vera/core";
export function createDesktopProcessHost() {
  return new NodeProcessHost(spawn);
}
