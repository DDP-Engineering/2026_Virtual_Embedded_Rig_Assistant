import { execFileSync, spawn } from "node:child_process";
import { NodeProcessHost } from "@vera/core";
export function createDesktopProcessHost() {
  return new NodeProcessHost(spawn, undefined, (executable, args) =>
    execFileSync(executable, args, { encoding: "latin1", timeout: 5000, windowsHide: true }),
  );
}
