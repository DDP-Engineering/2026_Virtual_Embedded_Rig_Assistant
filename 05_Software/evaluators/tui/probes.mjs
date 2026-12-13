import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "esbuild";
import { buildCli } from "../../../02_Tools/build/build-cli.mjs";
import { software } from "../shared/identity.mjs";
import { sizes } from "./report.mjs";
import { inTerminal } from "./terminal.mjs";

const has = (text) => (screen) => screen.includes(text);
const paste = (text) => `\x1b[200~${text}\x1b[201~`;
const ready = has("Enter send");

async function replay(root, record) {
  const board = await mkdtemp(join(root, "Demo board ")),
    script = join(board, "reply.jsonl");
  await mkdir(join(board, ".vera"), { recursive: true });
  await copyFile(
    join(software, "tests/fixtures/workbenches/demo-board/.vera/workbench.yaml"),
    join(board, ".vera/workbench.yaml"),
  );
  await writeFile(script, JSON.stringify({ text: "UART_RESPONSE" }));
  await inTerminal(
    root,
    [
      join(root, "index.js"),
      "chat",
      "--workbench",
      board,
      "--provider",
      "replay",
      "--script",
      script,
      "--data",
      await mkdtemp(join(root, "profile-")),
      "--lang",
      "en",
    ],
    async (t) => {
      record("ready", await t.wait("CLI startup", ready, t.start));
      for (const n of [1, 2]) {
        const prompt = `Check UART ${n}`;
        await t.key("prompt", paste(prompt), has(prompt));
        record(
          "reply",
          await t.key("Replay response", "\r", (s) => s.split("UART_RESPONSE").length === n + 1),
        );
      }
    },
  );
}

async function history(root, count, record, repeat) {
  const stats = join(root, `resources-${repeat}-${count}.json`);
  await inTerminal(root, [join(root, "fixture.mjs"), String(count), stats], async (t) => {
    const tail = has(`sample ${count} at`);
    record("open", await t.wait("restore", (s) => ready(s) && tail(s), t.start));
    record("scroll", await t.key("page up", "\x1b[5~", has("Jump to latest")));
    record("follow", await t.key("latest", "\x1b[1;5F", (s) => tail(s) && !s.includes("Jump to latest")));
    const draft = "QwertyDraft";
    let prefix = "";
    for (const ch of draft) {
      prefix += ch;
      record("key", await t.key("draft", ch, has(prefix)));
    }
    for (const [cols, rows] of [
      [74, 22],
      [110, 30],
    ]) {
      const from = performance.now();
      t.resize(cols, rows);
      const fits = (s) =>
        s.includes("─".repeat(cols)) &&
        !s.includes("─".repeat(cols + 1)) &&
        s.includes(draft) &&
        tail(s) &&
        ready(s);
      record("resize", await t.wait("resize", fits, from));
      await delay(240);
      await t.wait("stable resize", fits);
    }
    await t.key("clear", "\x15", (s) => !s.includes(draft));
    record("slash", await t.key("suggestions", "/", has("/model")));
    await t.key("filter", "stat", has("/statusline"));
    await t.key("dismiss", "\x1b", (s) => !s.includes("/statusline"));
    await t.key("clear command", "\x15", (s) => !s.includes("/stat"));
    await t.key("command", paste("/statusline"), has("/statusline"));
    record("menu", await t.key("open menu", "\r", has("› [×] Model")));
    record("arrow", await t.key("one row", "\x1b[B", has("› [×] Reasoning")));
    record("toggle", await t.key("toggle", " ", has("› [ ] Reasoning")));
    await t.key("close", "\x1b", (s) => !s.includes("› [ ] Reasoning"));
    await t.key("interrupt", paste("Interrupt"), has("Interrupt"));
    await t.key("started", "\r", has("cut1."));
    record("cancel", await t.key("cancel", "\x1b", has("Turn cancelled")));
    await t.key("resume", paste("Resume"), has("Resume"));
    let previous,
      seen = 0,
      frames = 0;
    const from = performance.now();
    t.watch((screen, now) => {
      const last = Number([...screen.matchAll(/pt(\d+)\./g)].at(-1)?.[1]);
      if (!(last > seen)) return;
      if (previous === undefined) record("first", now - from);
      else record("gap", now - previous);
      previous = now;
      seen = last;
      frames++;
    });
    await t.key("stream start", "\r", has("pt4."));
    record("liveKey", await t.key("stream draft", "Z", has("Z")));
    if (seen === 30) throw Error("No intermediate stream input");
    await t.wait("stream end", has("pt30."));
    t.watch(undefined);
    record("frames", frames);
    if (!t.screen().includes("Z")) throw Error("Draft lost");
    await t.key("clear draft", "\x15", (s) => !s.includes("Z"));
  });
  const resources = JSON.parse(await readFile(stats, "utf8"));
  for (const name of ["cpuMs", "peakMiB"]) record(name, resources[name]);
}

export async function probe(repeats, run) {
  const parent = join(software, "node_modules/.cache/evaluators/tui");
  await mkdir(parent, { recursive: true });
  const root = await mkdtemp(join(parent, "run-"));
  try {
    await buildCli({ outdir: root });
    await build({
      entryPoints: ["evaluators/tui/session.mjs"],
      outfile: join(root, "fixture.mjs"),
      bundle: true,
      format: "esm",
      platform: "node",
      target: "node24",
      packages: "external",
      alias: {
        "@vera/shared": "./src/libraries/shared/src/index.ts",
        "@vera/core": "./src/libraries/core/src/index.ts",
      },
    });
    for (let i = 0; i < repeats; i++) {
      for (const count of sizes) {
        const row = { count, samples: {} };
        run.push(row);
        const record = (key, value) => {
          row.samples[key] ??= [];
          row.samples[key].push(value);
        };
        console.log("TUI", i + 1, count || "Replay");
        if (count) await history(root, count, record, i);
        else await replay(root, record);
      }
    }
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
