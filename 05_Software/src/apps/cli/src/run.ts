import { veraError, veraErrorSchema } from "@vera/shared";
import { flagDecision, promptApproval } from "./approval-prompt.js";
import type { RunOptions } from "./args.js";
import type { ConsoleLogger } from "./host-ports.js";
import { withSessionHost } from "./session-host.js";

export async function runTurn(
  options: RunOptions,
  logger: ConsoleLogger,
  signal: AbortSignal,
  key?: string,
): Promise<number> {
  return withSessionHost(options, logger, signal, key, async (session) => {
    let failure: unknown;
    const id = session.id;
    session.subscribe(
      (seq, event) => {
        const record = { sessionId: id, ...(seq === undefined ? {} : { seq }), event };
        const line =
          options.format === "jsonl"
            ? JSON.stringify(record)
            : `${id} ${event.type} ${JSON.stringify(record)}`;
        process.stdout.write(`${line}\n`);
      },
      (event) => {
        void Promise.resolve()
          .then(async () => {
            // Automatic mode may have decided synchronously after emitting requested.
            if (!session.isPending(event.approvalId)) return;
            const flagged = flagDecision(
              event,
              options.approve,
              !!(process.stdin.isTTY && process.stderr.isTTY),
            );
            const { decision, confirmation } = flagged
              ? { decision: flagged, confirmation: undefined }
              : await promptApproval(event, signal, process.stdin, process.stderr, (text) =>
                  logger.scrub(text),
                );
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
    session.send(options.prompt);
    const result = await session.waitIdle();
    if (failure) throw failure;
    return result?.stopReason === "end" ? 0 : 1;
  });
}
export function reportError(error: unknown, logger: ConsoleLogger): void {
  const parsed = veraErrorSchema.safeParse(error);
  const safe = parsed.success ? parsed.data : veraError("INTERNAL");
  process.stderr.write(
    `${logger.scrub(JSON.stringify({ event: { type: "error", ...safe, retryable: false } }))}\n`,
  );
  logger.log("error", safe.messageKey, safe.params);
}
