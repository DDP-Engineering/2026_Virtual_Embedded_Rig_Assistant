# WP3 - Frame protocol and the two links

**Goal:** the desktop talks to an engine through one interface, whether it runs in the same process or behind
a byte stream.

**Needs:** WP2.

## The link

In `libraries/engine/src/link/`:

```ts
export interface EngineLink {
  invoke<C extends EngineChannel>(channel: C, request: Request<C>): Promise<Response<C>>;
  call<M extends EngineMethod>(method: M, params: Params<M>, signal?: AbortSignal): Promise<Result<M>>;
  subscription(action: unknown, payload: unknown): Promise<SubscriptionResult>;
  onEvent(listener: (event: EventEnvelope) => void): () => void;
  readonly closed: Promise<LinkEnd>;       // why it ended
  close(): Promise<void>;
}
```

- `createLocalLink(engine)`: direct calls, no serialization, no added delay.
- `createRemoteLink(stream, services)`: frames over any duplex stream. `services` are the desktop services
  the engine may call (WP4).
- `serveEngine(stream, engine)`: the other end.

The transport is only "a duplex stream". SSH, a child process and an in-memory pair all provide one.

## Frames

One JSON object per line, UTF-8, zod-validated in both directions (`libraries/shared/src/engine-protocol.ts`).
`t` is the type, `id` a number unique per sender.

| Frame | Meaning |
|---|---|
| `{t:"req", id, m, p}` | Request: a channel, a method or a desktop service |
| `{t:"res", id, v}` or `{t:"res", id, e}` | Result, or a `VeraError` |
| `{t:"item", id, v}` | One element of a streamed answer: model events, file chunks |
| `{t:"ack", id, n}` | The receiver consumed `n` items |
| `{t:"cancel", id}` | Abort; the answer is still a `res` |
| `{t:"evt", v}` | An `EventEnvelope`, in the order it was emitted |
| `{t:"ping"}`, `{t:"pong"}` | Heartbeat |

**Start:** the engine writes `VERA-ENGINE <nonce>` on its own line. The client passes the nonce in the start
command and ignores up to 64 KiB before that line. Then `hello` in both directions: build id, platform,
engine data folder, home folder. A different build id ends the link with a clear error (D6).

**Limits**
- A line may have up to 64 MiB; a longer one ends the link. The prompt preview alone allows 16,000,000 characters.
- Streamed answers: at most 8 unacknowledged items; file chunks of at most 64 KiB, so typing and model text
  are never stuck behind a file.
- The writer waits for `drain`. Text is coalesced before it is framed, as `session-events.ts` does today.
- Heartbeat every 15 s in both directions. Nothing received for 45 s ends the link.

**Failures**
- An invalid frame ends the link; it is a defect, not something to skip.
- When the link ends, every open request fails with `OFFLINE` and message key `remote.linkLost`; open streams
  end; the engine aborts requests that came from this link.
- An unknown error is sent as `INTERNAL`, and its details go to the log of the side where it happened.

## Steps

1. Schemas, then the codec: reuse the approach of `terminalLines` and `writeTerminalLine` in
   `libraries/core/src/terminal-link.ts`, with this package's limits and flow control. Leave that file as it is.
2. `serveEngine` and `createRemoteLink`, sharing one peer implementation: both sides send and answer requests.
3. The desktop uses `EngineLink` for the local engine, through `createLocalLink`.
4. One contract suite run against both links: requests, errors, cancel, subscription with replay after a
   sequence number, event order relative to responses, close with open requests.

## Done

- The contract suite passes for the local link, an in-memory remote link and a child-process remote link.
- Tests cover: noise before the marker, a line split at every byte boundary (including inside a UTF-8
  character), an oversized line, an invalid frame, a slow receiver with bounded memory, a wrong build id.
- A property test sends random frames through random chunk sizes and gets them back equal.
- Opening a local workbench and streaming a replay turn are not measurably slower.

**Focused checks:** the engine library tests, `main/ipc-router.test.ts`, `e2e/workbench-runtimes.spec.ts`.

**Requirements and docs:** new requirements for framing, limits and link end; new knowledge page
`remote-workbenches.md`; a pointer in `ipc-boundary.md`.
