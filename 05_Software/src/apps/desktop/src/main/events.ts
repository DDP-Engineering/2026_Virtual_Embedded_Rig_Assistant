import {
  boundSessionEvent,
  boundSessionState,
  type DocumentGuard,
  type EventEnvelope,
  eventEnvelopeSchema,
  type SessionState,
} from "@vera/shared";

/** The count guard with each folder path passed through `path`, for the guard event and docs.volume. */
export function publicGuard(
  guard: DocumentGuard | null,
  path: (text: string) => string,
): DocumentGuard | null {
  return (
    guard && { ...guard, folders: guard.folders.map((folder) => ({ ...folder, path: path(folder.path) })) }
  );
}
type SessionItem = SessionState["items"][number];
function mapItemImages(item: SessionItem, imagePath: (path: string) => string): SessionItem {
  return item.kind === "user" && item.images ? { ...item, images: item.images.map(imagePath) } : item;
}
/**
 * The session snapshot as the renderer receives it, built in one pass (PERF-05): message images carry
 * identities; only objects that change are copied.
 */
export function mapSessionImages(
  snapshot: SessionState,
  imagePath: (path: string) => string = (path) => path,
): SessionState {
  return { ...snapshot, items: snapshot.items.map((item) => mapItemImages(item, imagePath)) };
}

/** The snapshot main sends to the renderer, bounded (PERF-06). */
export function rendererSessionSnapshot(
  snapshot: SessionState,
  imagePath?: (path: string) => string,
): SessionState {
  return boundSessionState(mapSessionImages(snapshot, imagePath));
}

/** An event as the renderer receives it: session message images carry identities; other events pass as they are. */
export function rendererEvent(
  envelope: EventEnvelope,
  imagePath: (path: string) => string = (path) => path,
): EventEnvelope {
  if (envelope.topic !== "session") return envelope;
  const event = envelope.event;
  if ((event.type === "message.user" || event.type === "message.queued") && event.images)
    return { ...envelope, event: { ...event, images: event.images.map(imagePath) } };
  return envelope;
}

interface EventTarget {
  isDestroyed(): boolean;
  send(channel: string, envelope: EventEnvelope): void;
}

export function createEventEmitter(
  target: () => EventTarget | undefined,
  project?: (envelope: EventEnvelope) => EventEnvelope,
) {
  return (envelope: EventEnvelope): boolean => {
    const input = eventEnvelopeSchema.parse(envelope);
    const parsed = eventEnvelopeSchema.parse(project ? project(input) : input);
    const contents = target();
    if (!contents || contents.isDestroyed()) return false;
    // Session events reach the renderer bounded like its snapshot; stored events keep full content.
    let value = parsed;
    if (parsed.topic === "session") {
      const event = boundSessionEvent(parsed.event);
      if (event !== parsed.event) value = { ...parsed, event };
    }
    contents.send("vera:event", value);
    return true;
  };
}

/**
 * Call flush before emitting a terminal event; dispose cancels undelivered deltas. A delta that cannot
 * be delivered (validation or a closing window) is reported to `failed` and never stops the others,
 * nor escapes the timer as an uncaught exception.
 */
export function createDeltaCoalescer<T>(options: {
  key: (value: T) => string;
  merge: (previous: T, next: T) => T;
  emit: (value: T) => void;
  failed?: (error: unknown) => void;
}) {
  const pending = new Map<string, T>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  function flush() {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    const batch = [...pending.values()];
    pending.clear();
    for (const value of batch)
      try {
        options.emit(value);
      } catch (error) {
        options.failed?.(error);
      }
  }
  return {
    push(value: T) {
      if (disposed) return;
      const key = options.key(value);
      const previous = pending.get(key);
      pending.set(key, previous === undefined ? value : options.merge(previous, value));
      if (timer === undefined) timer = setTimeout(flush, 50);
    },
    flush,
    dispose() {
      disposed = true;
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      pending.clear();
    },
  };
}
