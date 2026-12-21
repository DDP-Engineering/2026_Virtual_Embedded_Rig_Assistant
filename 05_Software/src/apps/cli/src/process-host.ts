import { spawn } from "node:child_process";
import { NodeProcessHost } from "@vera/core";
export function createCliProcessHost() {
  return new NodeProcessHost(spawn);
}
