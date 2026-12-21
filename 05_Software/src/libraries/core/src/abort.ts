import { addAbortListener } from "node:events";

export async function waitForAbort<T>(operation: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return operation;
  let listener: ReturnType<typeof addAbortListener> | undefined;
  try {
    const value = await Promise.race([
      operation,
      new Promise<never>((_resolve, reject) => {
        if (signal.aborted) reject(signal.reason);
        else listener = addAbortListener(signal, () => reject(signal.reason));
      }),
    ]);
    signal.throwIfAborted();
    return value;
  } finally {
    listener?.[Symbol.dispose]();
  }
}
