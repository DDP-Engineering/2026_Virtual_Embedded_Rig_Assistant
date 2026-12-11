import { connect } from "node:net";
import { setTimeout as wait } from "node:timers/promises";
import {
  type SessionService,
  terminalAddress,
  terminalLines,
  terminalProof,
  type WorkbenchService,
  writeTerminalLine,
} from "@vera/core";
import {
  acceptsImages,
  boundLayouts,
  offeredModels,
  type SessionEvent,
  type TerminalCall,
  type TerminalInvitation,
  type TerminalReply,
  terminalRequestSchema,
  veraError,
  veraErrorSchema,
  type WorkbenchSnapshot,
} from "@vera/shared";
import type { ChatgptAuth } from "./chatgpt-auth.js";
import type { CredentialFile } from "./credentials.js";
import type { ProviderGateway } from "./provider-gateway.js";
import type { ProviderSettings } from "./provider-settings.js";
import type { SessionsHost } from "./sessions.js";
import { terminalCapabilities } from "./terminal-capabilities.js";
import { type TerminalPluginHost, TerminalPluginSetup } from "./terminal-plugin-setup.js";
import { terminalSettings } from "./terminal-settings.js";
import { saveLayout, sessionStatus } from "./terminal-status.js";

type Runtime = { workbench: WorkbenchService; sessions: SessionsHost };
type Lease = { runtime: Runtime; release: () => Promise<void> };
interface Host extends TerminalPluginHost {
  acquire(folder: string): Promise<Lease>;
  gateway: () => ProviderGateway;
  providers: ProviderSettings;
  credentials: CredentialFile;
  auth: () => ChatgptAuth;
  project(owner: WorkbenchSnapshot, id: string, event: SessionEvent): SessionEvent;
}
/** Serve a single authenticated client from the owner of the VERA profile. */
export async function connectProfileTerminal(invite: TerminalInvitation, host: Host, shutdown: AbortSignal) {
  const socket = connect(terminalAddress(invite.id));
  const closed = new AbortController();
  const signal = AbortSignal.any([closed.signal, shutdown]);
  const finish = () => socket.destroy();
  signal.addEventListener("abort", finish, { once: true });
  if (signal.aborted) socket.destroy();
  const deadline = setTimeout(finish, 10000).unref();
  const emit = (reply: TerminalReply) => writeTerminalLine(socket, reply);
  const session = new BoundSession(host, emit, signal);
  let verified = false;
  let last = 0;
  const pending = new Set<Promise<void>>();
  socket.on("connect", () => writeTerminalLine(socket, { proof: terminalProof(invite, "host") }));
  terminalLines(socket, (value) => {
    if (!verified) {
      if (
        !value ||
        typeof value !== "object" ||
        !("proof" in value) ||
        value.proof !== terminalProof(invite, "terminal")
      )
        throw veraError("DENIED");
      verified = true;
      clearTimeout(deadline);
      return;
    }
    const { n, call } = terminalRequestSchema.parse(value);
    if (n <= last || pending.size >= 32) throw veraError("BUSY");
    last = n;
    const task = session
      .call(call)
      .then(
        (value) => emit({ type: "result", n, value: value ?? null }),
        (err: unknown) => {
          const known = veraErrorSchema.safeParse(err).data;
          const error = veraError(known?.code ?? "INTERNAL");
          if (
            known &&
            [
              "chatgpt.browserFailed",
              "chatgpt.timeout",
              "chatgpt.portBusy",
              "chatgpt.loginFailed",
              "chatgpt.missingModel",
            ].includes(known.messageKey)
          )
            error.messageKey = known.messageKey;
          emit({ type: "error", n, error });
        },
      )
      .catch(finish)
      .then(() => {
        pending.delete(task);
      });
    pending.add(task);
  });
  await new Promise<void>((resolve) => socket.once("close", () => resolve()));
  clearTimeout(deadline);
  closed.abort();
  signal.removeEventListener("abort", finish);
  session.stop();
  await Promise.allSettled([...pending]);
  await session.close();
}

class BoundSession {
  private readonly pluginSetup = new TerminalPluginSetup();
  private opened = false;
  private lease: Lease | undefined;
  private id: string | undefined;
  private service: SessionService | undefined;
  private unsubscribe: (() => void) | undefined;
  private sending: AbortController | undefined;
  private ownedTurn: string | undefined;
  private promptId: string | undefined;
  constructor(
    private host: Host,
    private emit: (reply: TerminalReply) => void,
    private signal: AbortSignal,
  ) {}
  private async signIn() {
    const auth = this.host.auth();
    if ((await auth.status()).connected) return;
    this.signal.throwIfAborted();
    const start = await auth.login(this.host.credentials.secureStorage ? {} : { storageConsent: false });
    let status = start;
    try {
      while (!status.connected) {
        this.signal.throwIfAborted();
        if (status.state === "error" || status.state === "idle")
          throw status.error ?? { ...veraError("PROVIDER"), messageKey: "chatgpt.loginFailed" };
        if (this.promptId !== status.promptId || status === start) {
          this.promptId = status.promptId;
          this.emit({ type: "signin", ...(this.promptId ? { prompt: this.promptId } : {}) });
        }
        await wait(100, undefined, { signal: this.signal });
        status = await auth.status();
      }
    } finally {
      if (this.signal.aborted) await auth.cancel();
      this.promptId = undefined;
    }
  }
  private async open(call: Extract<TerminalCall, { op: "open" }>) {
    if (this.opened) throw veraError("CONFLICT");
    this.opened = true;
    if (this.host.credentials.containsSecret(call.folder)) throw veraError("INVALID");
    this.lease = await this.host.acquire(call.folder);
    this.signal.throwIfAborted();
    const { workbench, sessions } = this.lease.runtime;
    const owner = workbench.getSnapshot();
    const resume = call.session;
    const existing = resume ? await sessions.run((s) => s.get(resume).snapshot.modelRef) : null;
    const gateway = this.host.gateway();
    if (call.subscription) await this.signIn();
    let model: string;
    if (call.subscription && !call.model) {
      const subscribed = existing ?? owner.config.agent.model;
      if (subscribed?.startsWith("chatgpt/")) model = subscribed;
      else {
        const [p, catalog] = await Promise.all([
          this.host.providers.list(),
          gateway.models("chatgpt", this.signal),
        ]);
        const first = offeredModels(catalog.models, p.chatgpt.enabledModels)[0];
        if (!first) throw { ...veraError("NOT_FOUND"), messageKey: "chatgpt.missingModel" };
        model = first.reference;
      }
    } else model = call.model ?? gateway.modelReference(existing, owner.config.agent.model);
    if (!call.subscription && model.startsWith("chatgpt/")) await this.signIn();
    if (this.host.credentials.containsSecret(model)) throw veraError("INVALID");
    await gateway.api.prepareModel?.(model, this.signal);
    gateway.api.capabilities(model);
    return sessions.run((s) => {
      this.signal.throwIfAborted();
      const id = call.session ?? s.create(model).id;
      if (call.session && (call.model || call.subscription)) s.setModel(id, model);
      this.id = id;
      this.service = s;
      const current = s.get(id);
      const publish = (seq: number | undefined, event: SessionEvent) => {
        if (event.type === "turn.done" && event.turnId === this.ownedTurn) this.ownedTurn = undefined;
        if (!this.signal.aborted)
          this.emit({
            type: "event",
            ...(seq === undefined ? {} : { seq }),
            event: this.host.project(workbench.getSnapshot(), id, event),
          });
      };
      if (call.session) {
        for (const { decision, by: _by, ...request } of current.snapshot.approvals)
          if (decision === null) publish(undefined, { type: "approval.requested", ...request });
        for (const { outcome, ...question } of current.snapshot.questions)
          if (outcome === null) publish(undefined, { type: "question.requested", question });
      }
      this.unsubscribe = s.subscribe(id, current.seq, publish);
      return { id, model };
    });
  }
  async call(call: TerminalCall): Promise<unknown> {
    this.signal.throwIfAborted();
    if (call.op === "open") return this.open(call);
    if (call.op === "redirect") {
      if (!this.promptId || this.promptId !== call.id) throw veraError("CONFLICT");
      await this.host.auth().login({ promptId: call.id, manualCode: call.text });
      return;
    }
    const { runtime } = this.lease ?? {};
    const id = this.id;
    if (!runtime || !id) throw veraError("CONFLICT");
    const { workbench, sessions } = runtime;
    const scope = { workbenchId: workbench.getSnapshot().config.id, db: workbench.getDatabase() };
    switch (call.op) {
      case "pluginSetup":
        return this.pluginSetup.call(call.request, this.host, workbench, this.signal);
      case "setLayout":
        return saveLayout(this.host.settings, scope.workbenchId, id, call, this.signal);
      case "status":
        return sessions.run(
          (service) => {
            const state = service.get(id).snapshot;
            const owner = workbench.getSnapshot();
            const gateway = this.host.gateway();
            const model = gateway.modelReference(state.modelRef, owner.config.agent.model);
            const options = gateway.api.capabilities(model).reasoningOptions;
            const selected = state.reasoning;
            const labels = this.host.project(owner, id, {
              type: "session.updated",
              title: state.title,
              modelRef: model,
            });
            if (labels.type !== "session.updated") throw veraError("INVALID");
            const scrub = (s: string) => this.host.credentials.scrub(s);
            return sessionStatus(state, {
              model: scrub(labels.modelRef ?? ""),
              title: scrub(labels.title ?? ""),
              workbench: scrub(owner.config.name),
              reasoning: options?.length
                ? selected && options.includes(selected)
                  ? scrub(selected)
                  : ""
                : null,
              layouts: boundLayouts(this.host.settings.get().settings.terminalStatus, scope.workbenchId, id),
            });
          },
          { scope },
        );
      case "settings":
      case "setSetting":
      case "bypassRules":
        return sessions.run(
          (service) =>
            terminalSettings(call, this.host, workbench, service, id, this.signal, () =>
              this.call({ op: "models" }),
            ),
          { scope },
        );
      case "send": {
        if (this.sending) throw veraError("BUSY");
        const sending = new AbortController();
        this.sending = sending;
        try {
          const { idle } = await sessions.run(
            (s) => {
              this.signal.throwIfAborted();
              if (sending.signal.aborted) return { idle: Promise.resolve({ stopReason: "aborted" }) };
              if (this.host.credentials.containsSecret(call.text)) throw veraError("INVALID");
              this.ownedTurn = s.send(id, call.text, { requireIdle: true }).turnId;
              return { idle: s.waitIdle(id) };
            },
            { purpose: "ordinary", ordinarySessionId: id, scope },
          );
          return await idle;
        } finally {
          this.sending = undefined;
          this.ownedTurn = undefined;
        }
      }
      case "stop":
        this.stop();
        return;
      case "approval":
        return sessions.run(
          (s) =>
            s.decideApproval({
              sessionId: id,
              approvalId: call.id,
              requestSha256: call.hash,
              decision: call.decision,
              ...(call.confirmation === undefined ? {} : { confirmation: call.confirmation }),
            }),
          { scope },
        );
      case "answer":
        if (call.reply.kind === "text" && this.host.credentials.containsSecret(call.reply.text))
          throw veraError("INVALID");
        return sessions.answerQuestion(scope, id, call.id, call.reply);
      case "model":
        return sessions.run(
          async (s) => {
            if (this.host.credentials.containsSecret(call.model)) throw veraError("INVALID");

            await this.host.gateway().api.prepareModel?.(call.model, this.signal);
            this.host.gateway().api.capabilities(call.model);
            s.setModel(id, call.model);
            return call.model;
          },
          { scope },
        );
      case "reasoning":
      case "setReasoning":
        return sessions.run(
          async (s) => {
            if (
              call.op === "setReasoning" &&
              (this.host.credentials.containsSecret(call.model) ||
                this.host.credentials.containsSecret(call.value))
            )
              throw veraError("INVALID");
            const current =
              call.op === "reasoning"
                ? await s.reasoningOptions(id)
                : await s.setReasoning(id, call.value, call.model);
            return {
              modelRef: this.host.credentials.scrub(current.modelRef),
              options: current.options.map((v) => this.host.credentials.scrub(v)),
              selected: current.selected === null ? null : this.host.credentials.scrub(current.selected),
            };
          },
          { scope },
        );
      case "models": {
        const p = await this.host.providers.list();
        const connections = [
          ...(p.openai.configured ? [p.openai] : []),
          ...p.custom.filter((c) => c.configured),
          ...((await this.host.auth().status()).connected ? [p.chatgpt] : []),
        ];
        const catalogs = await Promise.allSettled(
          connections.map(async (c) =>
            offeredModels((await this.host.gateway().models(c.id, this.signal)).models, c.enabledModels).map(
              (m) => m.reference,
            ),
          ),
        );
        return catalogs
          .flatMap((c) => (c.status === "fulfilled" ? c.value : []))
          .filter((ref) => !this.host.credentials.containsSecret(ref));
      }
      case "showSkill":
      case "setCapability":
      case "capabilities": {
        const ordinary = call.op !== "showSkill" && call.kind === "tools";
        return sessions.run(
          (service) =>
            terminalCapabilities(
              call,
              this.host,
              workbench,
              () => {
                const state = service.get(id).snapshot;
                const gateway = this.host.gateway();
                const model = gateway.modelReference(
                  state.modelRef,
                  workbench.getSnapshot().config.agent.model,
                );
                return sessions.capabilities(state.mode, acceptsImages(gateway.api.capabilities(model)), id);
              },
              this.signal,
            ),
          { scope, purpose: ordinary ? "ordinary" : "metadata" },
        );
      }
    }
  }
  stop() {
    this.sending?.abort();
    if (this.ownedTurn && this.id && this.service) {
      try {
        this.service.stop(this.id);
      } catch {}
    }
  }
  async close() {
    this.unsubscribe?.();
    await this.lease?.release();
  }
}
