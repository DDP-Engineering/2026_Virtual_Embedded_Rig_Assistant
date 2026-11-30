import {
  type Channel,
  channels,
  type InvokeResult,
  isChannel,
  networkFailure,
  providerOffline,
  type Request,
  type Response,
  veraError,
  veraErrorSchema,
} from "@vera/shared";

interface Frame {
  readonly url: string;
}
interface Contents {
  readonly mainFrame: Frame;
  isDestroyed(): boolean;
}
export interface InvokeSender {
  readonly sender: Contents;
  readonly senderFrame: Frame | null;
}
export interface RendererTarget {
  webContents: Contents;
  url: string;
}
export function authorizedSender(event: InvokeSender, target: RendererTarget | undefined): boolean {
  try {
    return (
      !!target &&
      !target.webContents.isDestroyed() &&
      event.sender === target.webContents &&
      !!event.senderFrame &&
      event.senderFrame === target.webContents.mainFrame &&
      event.senderFrame.url === target.url
    );
  } catch {
    return false;
  }
}
export type ChannelHandlers = { [C in Channel]: (request: Request<C>) => Response<C> | Promise<Response<C>> };
export interface IpcFailure {
  channel: Channel;
  reason: "handler" | "response";
  /** Where it failed, for the log only: an error's type and stack frames, or the invalid response paths. */
  detail?: string;
}

export function createInvokeRouter(options: {
  target: () => RendererTarget | undefined;
  handlers: ChannelHandlers;
  log: (failure: IpcFailure) => void;
  sanitize?: <T>(value: T) => T;
  /** Settles once the credential store has loaded, so responses are redacted with every stored secret. */
  ready?: () => Promise<void>;
}) {
  function authorized(event: InvokeSender): boolean {
    // Native frame accessors can throw once a renderer/frame has been detached.
    try {
      return authorizedSender(event, options.target());
    } catch {
      return false;
    }
  }
  function internal(channel: Channel, reason: IpcFailure["reason"], detail?: string): InvokeResult<Channel> {
    // The logger redacts stored secrets; logging cannot break the response path.
    try {
      options.log({ channel, reason, ...(detail ? { detail: detail.slice(0, 4000) } : {}) });
    } catch {
      /* logger failure must not crash IPC */
    }
    return { ok: false, error: veraError("INTERNAL") };
  }
  function dispatch<C extends Channel>(name: C, request: Request<C>): Response<C> | Promise<Response<C>> {
    return options.handlers[name](request);
  }
  return async (event: InvokeSender, name: unknown, payload: unknown): Promise<InvokeResult<Channel>> => {
    if (!authorized(event)) {
      return { ok: false, error: veraError("DENIED") };
    }
    if (!isChannel(name)) return { ok: false, error: veraError("NOT_FOUND") };
    const channel = channels[name];
    const request = channel.request.safeParse(payload);
    if (!request.success) return { ok: false, error: veraError("INVALID") };
    await options.ready?.();
    if (!authorized(event)) return { ok: false, error: veraError("DENIED") };
    try {
      const value = await dispatch(name, request.data);
      const response = channel.response.safeParse(value);
      if (!response.success)
        return internal(
          name,
          "response",
          response.error.issues
            .slice(0, 8)
            .map((issue) => `${issue.path.join(".")}: ${issue.code}`)
            .join("; "),
        );
      return { ok: true, value: response.data };
    } catch (error: unknown) {
      const known = veraErrorSchema.safeParse(error);
      // A provider that cannot be reached (a token refresh, a model list) is no internal failure.
      if (!known.success && networkFailure(error)) {
        internal(name, "handler", "network");
        return { ok: false, error: providerOffline };
      }
      if (!known.success)
        return internal(
          name,
          "handler",
          // The error's type and where it was thrown, never its message: that may quote a value.
          error instanceof Error
            ? [error.name, ...(error.stack ?? "").split("\n").filter((line) => /^\s+at /.test(line))].join(
                "\n",
              )
            : typeof error,
        );
      const messageKey = options.sanitize?.(known.data.messageKey) ?? known.data.messageKey;
      return {
        ok: false,
        error: {
          ...known.data,
          messageKey: messageKey === known.data.messageKey ? messageKey : `errors.${known.data.code}`,
          ...(known.data.params
            ? { params: options.sanitize?.(known.data.params) ?? known.data.params }
            : {}),
        },
      };
    }
  };
}
