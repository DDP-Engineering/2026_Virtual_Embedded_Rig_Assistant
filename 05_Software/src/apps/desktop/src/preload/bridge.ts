import {
  type AppEvent,
  type Channel,
  channels,
  eventEnvelopeSchema,
  isChannel,
  type Request,
  type Response,
  resultSchema,
  type SessionEvent,
  sessionSubscriptionSchema,
  type VeraBridge,
  veraError,
  type WorkbenchEvent,
  workbenchIdSchema,
} from "@vera/shared";

export interface BridgeTransport {
  invoke(channel: string, name: string, request: unknown): Promise<unknown>;
  on(channel: string, listener: (event: unknown, payload: unknown) => void): void;
  removeListener(channel: string, listener: (event: unknown, payload: unknown) => void): void;
}

export function createBridge(
  transport: BridgeTransport,
  hasUserActivation: () => boolean = () => false,
): VeraBridge {
  let subscriptionNumber = 0;
  // Every subscriber's listener receives the same payload object: validate it once per event, not per subscriber.
  let parsedPayload: unknown;
  let parsedEnvelope: ReturnType<typeof eventEnvelopeSchema.safeParse> | undefined;
  const parseEnvelope = (payload: unknown) => {
    if (!parsedEnvelope || payload !== parsedPayload) {
      parsedPayload = payload;
      parsedEnvelope = eventEnvelopeSchema.safeParse(payload);
    }
    return parsedEnvelope;
  };
  // One transport listener serves every subscription: a listener per subscription passed Node's
  // limit of ten and made each event cross the bridge once per subscriber.
  type EventListener = (event: unknown, payload: unknown) => void;
  const listeners = new Set<EventListener>();
  const dispatch: EventListener = (event, payload) => {
    for (const listener of [...listeners]) listener(event, payload);
  };
  const listen = (listener: EventListener) => {
    if (!listeners.size) transport.on("vera:event", dispatch);
    listeners.add(listener);
  };
  const unlisten = (listener: EventListener) => {
    if (listeners.delete(listener) && !listeners.size) transport.removeListener("vera:event", dispatch);
  };
  function subscribe(topic: "app", on: (event: AppEvent) => void): () => void;
  function subscribe(topic: "workbench", id: string, on: (event: WorkbenchEvent) => void): () => void;
  function subscribe(
    topic: "session",
    id: string,
    sinceSeq: number,
    on: (event: SessionEvent) => void,
  ): () => void;
  function subscribe(
    topic: "app" | "workbench" | "session",
    idOrOn: string | ((event: AppEvent) => void),
    onOrSeq?: ((event: WorkbenchEvent) => void) | number,
    sessionOn?: (event: SessionEvent) => void,
  ): () => void {
    if (topic === "session") {
      const subscriptionId = `sub_${Date.now()}_${++subscriptionNumber}`;
      const input = sessionSubscriptionSchema.safeParse({
        sessionId: idOrOn,
        sinceSeq: onOrSeq,
        subscriptionId,
      });
      if (!input.success || typeof sessionOn !== "function") throw veraError("INVALID");
      let active = true;
      const listener = (_event: unknown, payload: unknown) => {
        if (!active) return;
        const envelope = parseEnvelope(payload);
        if (
          envelope.success &&
          envelope.data.topic === "session" &&
          envelope.data.id === idOrOn &&
          envelope.data.subscriptionId === subscriptionId
        )
          sessionOn(envelope.data.event);
      };
      listen(listener);
      void transport
        .invoke("vera:subscription", "subscribe", input.data)
        .then((result) => {
          if (!active) return;
          if (!result || typeof result !== "object" || !("ok" in result) || result.ok !== true) {
            active = false;
            unlisten(listener);
            sessionOn({ type: "error", code: "INTERNAL", messageKey: "errors.INTERNAL", retryable: false });
          }
        })
        .catch(() => {
          if (active) {
            active = false;
            unlisten(listener);
            sessionOn({ type: "error", code: "INTERNAL", messageKey: "errors.INTERNAL", retryable: false });
          }
        });
      return () => {
        if (!active) return;
        active = false;
        unlisten(listener);
        void transport.invoke("vera:subscription", "unsubscribe", { subscriptionId }).catch(() => {});
      };
    }
    const on = typeof onOrSeq === "function" ? onOrSeq : undefined;
    if (
      (topic === "app" && typeof idOrOn !== "function") ||
      (topic === "workbench" && (!workbenchIdSchema.safeParse(idOrOn).success || typeof on !== "function")) ||
      (topic !== "app" && topic !== "workbench")
    )
      throw veraError("INVALID");
    let active = true;
    const listener = (_event: unknown, payload: unknown) => {
      if (!active) return;
      const envelope = parseEnvelope(payload);
      if (!envelope.success) return;
      if (topic === "app" && envelope.data.topic === "app" && typeof idOrOn === "function")
        idOrOn(envelope.data.event);
      if (topic === "workbench" && envelope.data.topic === "workbench" && envelope.data.id === idOrOn)
        on?.(envelope.data.event);
    };
    listen(listener);
    return () => {
      if (!active) return;
      active = false;
      unlisten(listener);
    };
  }
  return {
    async invoke<C extends Channel>(channel: C, request: Request<C>): Promise<Response<C>> {
      if (!isChannel(channel)) throw veraError("NOT_FOUND");
      const parsed = channels[channel].request.safeParse(request);
      if (!parsed.success) throw veraError("INVALID");
      if ((channel === "dictation.begin" || channel === "browser.session.grant") && !hasUserActivation())
        throw veraError("DENIED");
      let result: unknown;
      try {
        result = await transport.invoke("vera:invoke", channel, parsed.data);
      } catch {
        throw veraError("INTERNAL");
      }
      const response = resultSchema(channel).safeParse(result);
      if (!response.success) throw veraError("INTERNAL");
      if (!response.data.ok) throw response.data.error;
      return response.data.value;
    },
    subscribe,
  };
}
