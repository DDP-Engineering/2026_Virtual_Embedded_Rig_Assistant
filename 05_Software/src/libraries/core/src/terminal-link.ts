import { createHmac } from "node:crypto";
import type { Socket } from "node:net";
import { join } from "node:path";
import { type TerminalInvitation, veraError } from "@vera/shared";

/** The caller constructs every local address from a validated random identifier. */
export function terminalAddress(id: string) {
  return process.platform === "win32"
    ? `\\\\.\\pipe\\vera-terminal-${id}`
    : join("/tmp", `vera-terminal-${id}`, "session");
}
export function terminalProof(invitation: TerminalInvitation, side: "host" | "terminal") {
  return createHmac("sha256", invitation.key).update(`${side}/${invitation.id}`).digest("hex");
}
const maxBytes = 16 * 1024 * 1024;
/** Decode complete bounded JSON records. A malformed record closes only its own client. */
export function terminalLines(socket: Socket, receive: (value: unknown) => void) {
  let partial = "";
  socket.setEncoding("utf8");
  socket.on("data", (chunk) => {
    try {
      partial += chunk;
      let end = partial.indexOf("\n");
      while (end >= 0) {
        const line = partial.slice(0, end);
        if (Buffer.byteLength(line) > maxBytes) throw veraError("INVALID");
        receive(JSON.parse(line));
        partial = partial.slice(end + 1);
        end = partial.indexOf("\n");
      }
      if (Buffer.byteLength(partial) > maxBytes) throw veraError("INVALID");
    } catch {
      socket.destroy();
    }
  });
  socket.on("error", () => socket.destroy());
}
export function writeTerminalLine(socket: Socket, value: unknown) {
  if (socket.destroyed) throw veraError("OFFLINE");
  const line = `${JSON.stringify(value)}\n`;
  if (socket.writableLength + Buffer.byteLength(line) > maxBytes) {
    socket.destroy();
    throw veraError("BUSY");
  }
  socket.write(line);
}

/** A pending local request completed by a socket or application readiness event. */
export function terminalPromise<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((accept, fail) => {
    resolve = accept;
    reject = fail;
  });
  return { promise, resolve, reject };
}
