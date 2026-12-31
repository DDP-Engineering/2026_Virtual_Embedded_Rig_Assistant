import { existsSync } from "node:fs";
import { readdir, realpath } from "node:fs/promises";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { basename } from "node:path";
import { z } from "zod";

const ANSWER_LIMIT = 4 * 1024 * 1024;
const answerSchema = z.object({
  format: z.literal(1),
  ok: z.boolean(),
  code: z.string().optional(),
  message: z.string().optional(),
  result: z.unknown(),
});
const statusSchema = z.object({
  documents: z.array(z.object({ path: z.string().nullable(), unsaved: z.boolean() })),
  editing: z.unknown(),
  dialog: z.boolean(),
});
type Answer = Pick<z.infer<typeof answerSchema>, "ok" | "code" | "message" | "result">;

const user = process.getuid?.();
const windows = process.platform === "win32";
/** Where the add-ons open their pipes; the process ID follows the prefix. A test uses a prefix of its own. */
export const place = {
  base: windows ? "\\\\.\\pipe\\" : `${existsSync(`/run/user/${user}`) ? `/run/user/${user}` : tmpdir()}/`,
  prefix: windows ? "vera-freecad-" : `vera-freecad-${user}-`,
};

async function pipes(): Promise<string[]> {
  const { base, prefix } = place;
  const names = await readdir(base).catch(() => []);
  return names
    .filter((name) => name.startsWith(prefix) && /^\d+$/.test(name.slice(prefix.length)))
    .map((name) => base + name);
}

/** One request to VERA Link in one FreeCAD window. The message format is in section 7 of spec REQ-DATA-10208140. */
function ask(pipe: string, request: Record<string, unknown>, seconds: number): Promise<Answer> {
  return new Promise((resolve) => {
    let received = "";
    const socket = connect(pipe);
    const end = (answer: Answer) => {
      clearTimeout(timer);
      socket.destroy();
      resolve(answer);
    };
    const fail = (code: string, message: string) => end({ ok: false, code, message, result: undefined });
    const timer = setTimeout(() => fail("busy", "it is computing, or a dialog blocks it"), seconds * 1000);
    socket.setEncoding("utf8");
    socket.on("connect", () =>
      socket.write(`${JSON.stringify({ format: 1, ...request, until: Date.now() / 1000 + seconds })}\n`),
    );
    socket.on("data", (data) => {
      received += data;
      if (received.length > ANSWER_LIMIT) return fail("message", "its answer is too long");
      if (!received.includes("\n")) return;
      try {
        end(answerSchema.parse(JSON.parse(received)));
      } catch {
        fail("message", "its answer cannot be read");
      }
    });
    // The pipe is gone, or it belongs to another user's FreeCAD.
    const none = ["ENOENT", "ECONNREFUSED", "EACCES", "EPERM"];
    socket.on("error", (error: NodeJS.ErrnoException) =>
      fail(none.includes(error.code ?? "") ? "gone" : "closed", "the connection ended"),
    );
    socket.on("close", () => fail("closed", "the connection ended"));
  });
}

async function spelled(path: string) {
  const real = await realpath(path).catch(() => path);
  return process.platform === "win32" ? real.toLowerCase() : real;
}

/**
 * The windows that have the file open. Refuses when writing the file would put it below work that is not saved, or when
 * a window does not say. Without VERA Link in FreeCAD there is nobody to ask, and the list is empty.
 */
export async function windowsWith(file: string): Promise<string[]> {
  const wanted = await spelled(file);
  const name = basename(file);
  const found: string[] = [];
  for (const pipe of await pipes()) {
    const answer = await ask(pipe, { request: "status" }, 5);
    if (answer.code === "gone") continue;
    const status = statusSchema.safeParse(answer.result);
    if (!answer.ok || !status.success)
      throw Error(
        `FreeCAD is open but does not say whether ${name} is open in it: ${answer.message ?? "its answer cannot be read"}. Try again when FreeCAD is free, or ask the user to close it.`,
      );
    for (const document of status.data.documents) {
      if (document.path === null || (await spelled(document.path)) !== wanted) continue;
      if (document.unsaved)
        throw Error(
          `${name} is open in FreeCAD with unsaved changes, which a later save there would write over this change. Either the user saves or closes it in FreeCAD, and the change is made again on the saved file; or take a snapshot (freecad-tool live snapshot), prove the change on it and put it into the open document with freecad-tool live apply.`,
        );
      if (status.data.editing || status.data.dialog)
        throw Error(
          `${name} is open in FreeCAD, where the user is editing a feature or has a dialog open. Ask the user to finish that first.`,
        );
      found.push(pipe);
    }
  }
  return found;
}

/** Lets the windows load the written file, and says in words what they show now. */
export async function reload(windows: string[], file: string): Promise<string> {
  const failed: string[] = [];
  for (const pipe of windows) {
    const answer = await ask(pipe, { request: "reload", document: file }, 120);
    if (!answer.ok) failed.push(answer.message ?? "no answer");
  }
  return failed.length === 0
    ? "FreeCAD has loaded the new version. Its Undo list starts again."
    : `The file is written, but FreeCAD can still show the old version (${failed.join("; ")}). Ask the user to close the document there without saving and to open it again.`;
}
