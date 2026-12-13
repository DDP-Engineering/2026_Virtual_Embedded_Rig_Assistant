import { writeFileSync } from "node:fs";
import { runPreview } from "../../src/apps/cli/src/terminal-preview.ts";

// This entry is bundled only for the evaluator. No profile, provider or Desktop IPC.
const [count, output] = process.argv.slice(2);
const history = Array.from({ length: Number(count) }, (_, i) => ({
  role: i % 2 ? "assistant" : "user",
  text: `Board register sample ${i + 1} at 9600 baud.`,
}));
let emit,
  finish,
  idle,
  timer,
  turn = 0;
const session = {
  id: "ses_fixture",
  model: "replay/script",
  history,
  async control(call) {
    if (call.op === "status")
      return {
        model: this.model,
        reasoning: "low",
        mode: "ask",
        workbench: "Demo",
        title: "",
        turns: turn,
        tools: 0,
        usage: {},
        layouts: {},
      };
    if (call.op === "releases") return [];
    if (call.op === "update") return null;
    throw Error("Unexpected control");
  },
  subscribe(listener) {
    emit = listener;
    return () => clearInterval(timer);
  },
  send(text) {
    turn++;
    const messageId = `response-${turn}`;
    emit(1, { type: "message.user", text });
    emit(2, { type: "turn.started" });
    idle = new Promise((resolve) => {
      finish = resolve;
    });
    let step = 0;
    timer = setInterval(() => {
      step++;
      emit(2 + step, { type: "message.delta", messageId, text: `${(turn === 1 ? " cut" : " pt") + step}.` });
      if (step === 30) {
        clearInterval(timer);
        emit(33, { type: "turn.done" });
        finish({ stopReason: "end" });
      }
    }, 60);
  },
  stop() {
    clearInterval(timer);
    emit(34, { type: "turn.done" });
    finish({ stopReason: "aborted" });
  },
  waitIdle() {
    return idle;
  },
};
const resize =
  process.platform === "win32" ? setInterval(() => process.emit("SIGWINCH", "SIGWINCH"), 80) : undefined;
await runPreview("en", new AbortController().signal, undefined, session);
clearInterval(resize);
const { userCPUTime, systemCPUTime, maxRSS } = process.resourceUsage();
writeFileSync(
  output,
  JSON.stringify({ cpuMs: (userCPUTime + systemCPUTime) / 1000, peakMiB: maxRSS / 1024 }),
  { flag: "wx" },
);
