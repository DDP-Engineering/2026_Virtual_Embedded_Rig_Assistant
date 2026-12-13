import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";

const require = createRequire(import.meta.url);
const { Terminal } = require("@xterm/xterm");
const { spawn } = require("node-pty");

function sandbox(root) {
  const env = {
    TERM: "xterm-256color",
    LANG: "en_US.UTF-8",
    HOME: root,
    USERPROFILE: root,
    APPDATA: root,
    LOCALAPPDATA: root,
    TEMP: root,
    TMP: root,
    TMPDIR: root,
    NO_COLOR: "1",
  };
  for (const name of ["SystemRoot", "WINDIR", "ComSpec", "PATH", "PATHEXT"])
    if (process.env[name]) env[name] = process.env[name];
  return env;
}

export async function inTerminal(root, args, exercise) {
  const term = new Terminal({ cols: 110, rows: 30, scrollback: 0 });
  const start = performance.now();
  const child = spawn(process.execPath, args, {
    cols: term.cols,
    rows: term.rows,
    cwd: root,
    env: sandbox(root),
    name: "xterm-256color",
  });
  let exit,
    screen = "",
    pending,
    observe;
  const done = new Promise((resolve) =>
    child.onExit((e) => {
      exit = e;
      pending?.();
      resolve();
    }),
  );
  child.onData((data) =>
    term.write(data, () => {
      const b = term.buffer.active;
      screen = Array.from(
        { length: term.rows },
        (_, i) => b.getLine(i + b.baseY)?.translateToString(true) ?? "",
      ).join("\n");
      observe?.(screen, performance.now());
      pending?.();
    }),
  );
  async function wait(label, match, from = performance.now()) {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => end(new Error(`Timeout: ${label}`)), 12000);
      function end(error) {
        clearTimeout(timeout);
        pending = undefined;
        if (error) reject(error);
        else resolve(performance.now() - from);
      }
      pending = () => {
        if (match(screen)) end();
        else if (exit) end(new Error(`Unexpected exit during ${label}`));
      };
      pending();
    });
  }
  async function key(label, data, match) {
    if (match(screen)) throw Error(`Already visible: ${label}`);
    const from = performance.now();
    child.write(data);
    return wait(label, match, from);
  }
  try {
    await exercise({
      start,
      key,
      wait,
      watch: (fn) => {
        observe = fn;
      },
      screen: () => screen,
      resize(cols, rows) {
        term.resize(cols, rows);
        child.resize(cols, rows);
      },
    });
    child.write("\x1b[200~/exit\x1b[201~");
    await wait("exit command", (s) => s.includes("/exit"));
    child.write("\r");
    for (let i = 0; i < 300 && !exit; i++) await delay(50);
    if (exit?.exitCode !== 0 || exit.signal) throw Error("Unclean exit");
  } finally {
    if (!exit) {
      child.kill();
      await Promise.race([done, delay(2500, undefined, { ref: false })]);
    }
    term.dispose();
  }
}
