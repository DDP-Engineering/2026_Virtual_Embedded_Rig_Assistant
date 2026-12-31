/** A stand-in for a FreeCAD window with VERA Link: node freecad-window-stub.mjs <pipe> <behavior> <document path> [file that lists the requests] */
import { appendFileSync, copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { basename, join } from "node:path";

const [pipe, behavior, path, asked] = process.argv.slice(2);
const document = {
  name: "Plate",
  label: "plate",
  path,
  unsaved: !["saved", "keeps", "editing"].includes(behavior),
  active: true,
  objects: 3,
};
const results = {
  status: () => ({
    freecad: "1.1.4",
    documents: behavior === "many" ? Array(90).fill(document) : [document],
    editing: behavior === "editing" ? { object: "Sketch" } : null,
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
    return {
      document,
      files: [{ path: name, document: path, name: document.name, unsaved: true }],
      editing: null,
    };
  },
  reload: () => ({ document }),
  apply: (request) => {
    const plan = JSON.parse(readFileSync(join(request.folder, "plan.json"), "utf8"));
    return { document, undo: plan.title, seconds: 0.1, printed: JSON.stringify(plan) };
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
    if (asked) appendFileSync(asked, `${request.request} `);
    const answer = (body) =>
      socket.end(`${JSON.stringify({ format: 1, addon: "stub", pid: process.pid, ...body })}\n`);
    if (behavior === "endless") return socket.end("x".repeat(5 * 1024 * 1024));
    if (behavior === "old") return answer({ ok: false, code: "addon-version", message: "another version" });
    if (behavior === "dies" && request.request !== "status") return socket.destroy();
    if (behavior === "sleeps" && request.request === "apply") return;
    if (behavior === "changed" && request.request === "apply")
      return answer({ ok: false, code: "changed", message: "Plate was changed after the snapshot" });
    if (behavior === "keeps" && request.request === "reload")
      return answer({ ok: false, code: "busy", message: "FreeCAD is computing" });
    answer({ ok: true, result: results[request.request](request) });
  });
}).listen(pipe, () => console.log("ready"));
