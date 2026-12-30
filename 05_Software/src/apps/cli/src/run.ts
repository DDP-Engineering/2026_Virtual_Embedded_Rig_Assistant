import { veraError, veraErrorSchema } from "@vera/shared";
import { flagDecision, promptApproval } from "./approval-prompt.js";
import type { RunOptions } from "./args.js";
import type { ConsoleLogger } from "./host-ports.js";
import { prettyEvents } from "./pretty.js";
import { withSessionHost } from "./session-host.js";

export async function runTurn(
  options: RunOptions,
  logger: ConsoleLogger,
  signal: AbortSignal,
  key?: string,
): Promise<number> {
  return withSessionHost(options, logger, signal, key, async (session) => {
    let failure: unknown;
    // A denial nobody chose: no --approve flag and no terminal to ask on. The run then ends with 1.
    let unattended = false;
    const id = session.id;
    const write = (text: string) => process.stdout.write(text);
    const pretty = options.format === "pretty" ? prettyEvents(id, write) : undefined;
    session.subscribe(
      (seq, event) => {
        if (pretty) pretty(event);
        else write(`${JSON.stringify({ sessionId: id, ...(seq === undefined ? {} : { seq }), event })}\n`);
      },
      (event) => {
        void Promise.resolve()
          .then(async () => {
            if (!session.isPending(event.approvalId)) return;
            const flagged = flagDecision(
              event,
              options.approve,
              !!(process.stdin.isTTY && process.stderr.isTTY),
            );
            if (flagged === "denied" && options.approve === undefined) unattended = true;
            const { decision, confirmation } = flagged
              ? { decision: flagged, confirmation: undefined }
              : await promptApproval(event, signal, process.stdin, process.stderr);
            if (decision !== "aborted") session.decide(event, decision, confirmation);
          })
          .catch((error) => {
            if (veraErrorSchema.safeParse(error).data?.code !== "CONFLICT") {
              failure ??= error;
              session.stop();
            }
          });
      },
    );
    await session.send(options.prompt);
    const result = await session.waitIdle();
    if (failure) throw failure;
    return result?.stopReason === "end" && !unattended ? 0 : 1;
  });
}
export function reportError(error: unknown, logger: ConsoleLogger): void {
  const parsed = veraErrorSchema.safeParse(error);
  const safe = parsed.success ? parsed.data : veraError("INTERNAL");
  process.stderr.write(`${JSON.stringify({ event: { type: "error", ...safe, retryable: false } })}\n`);
  logger.log("error", safe.messageKey, safe.params);
}
