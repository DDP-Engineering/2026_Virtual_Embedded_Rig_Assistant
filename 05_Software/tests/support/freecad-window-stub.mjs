/** A stand-in for a FreeCAD window with VERA Link: node freecad-window-stub.mjs <pipe> <behavior> <document path> */
import { copyFileSync, mkdirSync } from "node:fs";
import { createServer } from "node:net";
import { basename, join } from "node:path";

const [pipe, behavior, path] = process.argv.slice(2);
const document = { name: "Plate", label: "plate", path, unsaved: true, active: true, objects: 3 };
const results = {
  status: () => ({
    freecad: "1.1.4",
    documents: behavior === "many" ? Array(90).fill(document) : [document],
    editing: null,
    dialog: false,
  }),
  selection: () => ({
    document,
    selection: Array(behavior === "many" ? 50 : 1).fill({
      object: "Drilled",
      element: "Face7",
      diameter: 4.2,
      ...(behavior === "many" ? { label: "l".repeat(400) } : {}),
    }),
    editing: null,
  }),
  snapshot: (request) => {
    const name = basename(path);
    mkdirSync(request.folder, { recursive: true });
    if (behavior !== "forgets") copyFileSync(path, join(request.folder, name));
    return { document, files: [{ path: name, document: path, unsaved: true }], editing: null };
  },
};
createServer((socket) => {
  let received = "";
  socket.on("error", () => {});
  if (behavior === "closes") return socket.destroy();
  socket.on("data", (data) => {
    received += data;
    if (!received.includes("\n") || behavior === "silent") return;
    const request = JSON.parse(received);
    const answer = (body) =>
      socket.end(`${JSON.stringify({ format: 1, addon: "stub", pid: process.pid, ...body })}\n`);
    if (behavior === "endless") return socket.end("x".repeat(5 * 1024 * 1024));
    if (behavior === "old") return answer({ ok: false, code: "addon-version", message: "another version" });
    if (behavior === "dies" && request.request !== "status") return socket.destroy();
    answer({ ok: true, result: results[request.request](request) });
  });
}).listen(pipe, () => console.log("ready"));
