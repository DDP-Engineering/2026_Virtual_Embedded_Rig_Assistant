import { randomUUID } from "node:crypto";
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
  type CompactionReason,
  offeredModels,
  type Release,
  type SessionEvent,
  type TerminalCall,
  type TerminalInvitation,
  type TerminalReply,
  terminalPromptMax,
  terminalRequestSchema,
  veraError,
  veraErrorSchema,
  type WorkbenchSnapshot,
} from "@vera/shared";
import { z } from "zod";
import type { ChatgptAuth } from "./chatgpt-auth.js";
import type { CredentialFile } from "./credentials.js";
import type { ProviderGateway } from "./provider-gateway.js";
import type { ProviderSettings } from "./provider-settings.js";
import type { SessionsHost } from "./sessions.js";
import { terminalCapabilities } from "./terminal-capabilities.js";
import { exportTerminalSession } from "./terminal-export.js";
import { terminalHistory } from "./terminal-history.js";
import { readTranscript } from "./terminal-import.js";
import { type TerminalPluginHost, TerminalPluginSetup } from "./terminal-plugin-setup.js";
import { type TerminalProviderHost, TerminalProviders } from "./terminal-providers.js";
import { terminalSettings } from "./terminal-settings.js";
import { saveLayout, sessionStatus } from "./terminal-status.js";
import { TerminalWeb } from "./terminal-web.js";
import type { WebAccessService } from "./web-access.js";

type Runtime = { workbench: WorkbenchService; sessions: SessionsHost };
type Lease = { runtime: Runtime; release: () => Promise<void> };
interface Host extends TerminalPluginHost, TerminalProviderHost {
  webAccess: WebAccessService;
  applyTheme(theme: import("@vera/shared").Settings["theme"]): void;
  releases(language: string): Release[];
  update(): Promise<string | null>;
  userData: string;
  maskExports(owner: WorkbenchSnapshot): boolean;
  afterArchive?(s: SessionService, snapshot: WorkbenchSnapshot, id: string): Promise<void>;
  acquire(folder: string): Promise<Lease>;
  gateway: () => ProviderGateway;
  providers: ProviderSettings;
  credentials: CredentialFile;
  auth: () => ChatgptAuth;
  project(owner: WorkbenchSnapshot, id: string, event: SessionEvent): SessionEvent;
}
/** Requests one terminal may have running at once. */
const maxPending = 32;
const promptTooLong = {
  ...veraError("INVALID"),
  messageKey: "terminal.promptTooLong",
  params: { limit: terminalPromptMax },
};
const sendShape = z.strictObject({
  n: z.int().positive(),
  call: z.strictObject({ op: z.literal("send"), text: z.string() }),
});
/** The number of an otherwise well-formed send request whose text is over the limit. */
function oversizedPrompt(value: unknown) {
  const request = sendShape.safeParse(value).data;
  return request && request.call.text.length > terminalPromptMax ? request.n : undefined;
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
    const request = terminalRequestSchema.safeParse(value);
    if (!request.success) {
      // An over-long prompt is the user's mistake, not a protocol violation: refuse it and keep the chat.
      const n = oversizedPrompt(value);
      if (n === undefined || n <= last) throw veraError("INVALID");
      last = n;
      emit({ type: "error", n, error: promptTooLong });
      return;
    }
    const { n, call } = request.data;
    if (n <= last) throw veraError("BUSY");
    last = n;
    // Too much work in flight: refuse this request, not the connection, so the chat and its turn go on.
    if (pending.size >= maxPending) {
      emit({ type: "error", n, error: veraError("BUSY") });
      return;
    }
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
              "plugins.catalogError.sha256",
              "plugins.catalogError.mismatch",
              "plugins.catalogError.downgrade",
              "plugins.catalogError.download",
              "plugins.installCancelled",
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
  private web = new TerminalWeb();
  private pluginSetup = new TerminalPluginSetup();
  private readonly connections: TerminalProviders;
  private switching = false;
  private review: { token: string; path: string; digest: string; id: string } | undefined;
  private opened = false;
  private lease: Lease | undefined;
  private id: string | undefined;
  private service: SessionService | undefined;
  private unsubscribe: (() => void) | undefined;
  private sending: AbortController | undefined;
  private ownedTurn: string | undefined;
  private promptId: string | undefined;
  private readonly loginOwner = Symbol("initial terminal login");
  constructor(
    private host: Host,
    private emit: (reply: TerminalReply) => void,
    private signal: AbortSignal,
  ) {
    this.connections = new TerminalProviders(host, signal);
  }
  private async signIn() {
    const auth = this.host.auth();
    if ((await auth.status()).connected) return;
    this.signal.throwIfAborted();
    const start = await auth.login(
      this.host.credentials.secureStorage ? {} : { storageConsent: false },
      this.loginOwner,
    );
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
      if (this.signal.aborted) await auth.cancel(this.loginOwner);
      this.promptId = undefined;
    }
  }
  private selected(existing: string | null, workbench: string | null) {
    try {
      return this.host.gateway().modelReference(existing, workbench);
    } catch (e) {
      if (e && typeof e === "object" && "messageKey" in e && e.messageKey === "provider.noModel") return "";
      throw e;
    }
  }
  private requireIdle() {
    if (this.service && this.id) {
      const state = this.service.get(this.id).snapshot;
      if (
        this.sending ||
        state.activeTurnId ||
        state.approvals.some((r) => r.decision === null) ||
        state.questions.some((q) => q.outcome === null)
      )
        throw veraError("BUSY");
    }
  }
  private bind(next: Lease, s: SessionService, id: string, model: string, resume: boolean) {
    const { workbench } = next.runtime;
    const owner = workbench.getSnapshot();
    const previous = this.lease;
    const current = s.get(id);
    const history = resume
      ? terminalHistory(
          current.snapshot.items,
          (event) => this.host.project(owner, id, event),
          (text) => this.host.credentials.scrub(text),
        )
      : [];
    const ready = { id, model, ...(history?.length && { history }) };
    const publish = (seq: number | undefined, event: SessionEvent) => {
      if (event.type === "turn.done" && event.turnId === this.ownedTurn) this.ownedTurn = undefined;
      if (!this.signal.aborted)
        this.emit({
          type: "event",
          ...(seq === undefined ? {} : { seq }),
          event: this.host.project(workbench.getSnapshot(), id, event),
        });
    };
    const unsubscribe = s.subscribe(id, current.seq, publish);
    this.unsubscribe?.();
    this.unsubscribe = unsubscribe;
    this.review = undefined;
    this.lease = next;
    this.id = id;
    this.service = s;
    this.pluginSetup = new TerminalPluginSetup();
    if (previous) this.emit({ type: "binding", folder: owner.folder, ...ready });
    if (resume) {
      for (const { decision, by: _by, ...request } of current.snapshot.approvals)
        if (decision === null) publish(undefined, { type: "approval.requested", ...request });
      for (const { outcome, ...question } of current.snapshot.questions)
        if (outcome === null) publish(undefined, { type: "question.requested", question });
    }
    return ready;
  }
  private async open(call: Extract<TerminalCall, { op: "open" }>) {
    if (this.host.credentials.containsSecret(call.folder)) throw veraError("INVALID");
    const previous = this.lease;
    this.requireIdle();
    const next = await this.host.acquire(call.folder);
    try {
      this.signal.throwIfAborted();
      const { workbench, sessions } = next.runtime;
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
      } else model = call.model ?? this.selected(existing, owner.config.agent.model);
      if (!previous && !call.subscription && model.startsWith("chatgpt/")) await this.signIn();
      if (this.host.credentials.containsSecret(model)) throw veraError("INVALID");
      if (model) {
        await gateway.api.prepareModel?.(model, this.signal);
        gateway.api.capabilities(model);
      }
      return await sessions.run((s) => {
        this.signal.throwIfAborted();
        this.requireIdle();
        const id = call.session ?? s.create(model || null).id;
        if (call.session && (call.model || call.subscription)) s.setModel(id, model);
        return this.bind(next, s, id, model, !!call.session);
      });
    } finally {
      if (this.lease === next) await previous?.release();
      else await next.release();
    }
  }
  async call(call: TerminalCall): Promise<unknown> {
    this.signal.throwIfAborted();
    if (this.switching && call.op !== "redirect" && call.op !== "status") throw veraError("BUSY");
    if (call.op === "open" || call.op === "navigate") {
      if ((call.op === "open" && this.opened) || (call.op === "navigate" && !this.id))
        throw veraError("CONFLICT");
      const folder = call.folder ?? this.lease?.runtime.workbench.getSnapshot().folder;
      if (!folder) throw veraError("INVALID");
      this.opened = true;
      this.switching = true;
      try {
        return await this.open(
          call.op === "open" ? call : { op: "open", folder, session: call.session, subscription: false },
        );
      } finally {
        this.switching = false;
      }
    }
    if (call.op === "redirect") {
      if (!this.promptId || this.promptId !== call.id) throw veraError("CONFLICT");
      await this.host.auth().login({ promptId: call.id, manualCode: call.text }, this.loginOwner);
      return;
    }
    const { runtime } = this.lease ?? {};
    const id = this.id;
    if (!runtime || !id) throw veraError("CONFLICT");
    const { workbench, sessions } = runtime;
    const scope = { workbenchId: workbench.getSnapshot().config.id, db: workbench.getDatabase() };
    switch (call.op) {
      case "web":
        return this.web.call(call.request, this.host, workbench, this.signal);
      case "releases":
        return this.host.releases(call.language);
      case "update":
        // A slow feed must never keep the terminal session alive after disconnection.
        return new Promise<string | null>((resolve) => {
          const end = () => resolve(null);
          this.signal.addEventListener("abort", end, { once: true });
          void this.host
            .update()
            .then(resolve, end)
            .finally(() => this.signal.removeEventListener("abort", end));
        });
      case "reload": {
        const { folder } = workbench.getSnapshot();
        const config = await workbench.readConfig();
        const plugins = await this.host.pluginListings.list(folder, true);
        const skills = await workbench.listSkills(config.id);
        return { skills: skills.length, plugins: plugins.length };
      }
      case "reviewImport":
      case "import": {
        const lease = this.lease;
        const review = this.review;
        this.review = undefined;
        if (!lease) throw veraError("CONFLICT");
        this.requireIdle();
        this.switching = true;
        try {
          const owner = workbench.getSnapshot();
          const scrub = (text: string) => this.host.credentials.scrub(text);
          if (call.op === "reviewImport") {
            const { digest, title, messages } = await readTranscript(
              call.path,
              owner.folder,
              this.host.userData,
              scrub,
            );
            this.signal.throwIfAborted();
            const token = randomUUID();
            this.review = { token, path: call.path, digest, id };
            return { token, count: messages.length, title, workbench: scrub(owner.folder), digest };
          }
          if (!review || review.token !== call.token || review.id !== id) throw veraError("CONFLICT");
          const source = await readTranscript(
            review.path,
            owner.folder,
            this.host.userData,
            scrub,
            review.digest,
          );
          return await sessions.run(
            (service) => {
              this.signal.throwIfAborted();
              this.requireIdle();
              const model = this.selected(service.get(id).snapshot.modelRef, owner.config.agent.model);
              const created = service.importTranscript(id, source.title, source.messages);
              this.bind(lease, service, created.id, model, true);
            },
            { scope },
          );
        } finally {
          this.switching = false;
        }
      }
      case "compact": {
        let reason: CompactionReason | "model" | undefined;
        // The summary calls the provider. Keep only admission on the workbench queue, as in Desktop.
        const { completion } = await sessions.run(
          (service) => {
            if (
              !this.selected(service.get(id).snapshot.modelRef, workbench.getSnapshot().config.agent.model)
            ) {
              reason = "model";
              return { completion: Promise.resolve("unavailable") };
            }
            return {
              completion: service.compactNow(id, (value) => {
                reason = value;
              }),
            };
          },
          { scope },
        );
        const status = await completion;
        return { status, reason };
      }
      case "exportOptions":
        return { masking: this.host.maskExports(workbench.getSnapshot()) };
      case "export":
        return sessions.run(
          (service) =>
            exportTerminalSession(service, id, call, {
              root: workbench.getSnapshot().folder,
              userData: this.host.userData,
              masking: () => this.host.maskExports(workbench.getSnapshot()),
              scrub: (text) => this.host.credentials.scrub(text),
              signal: this.signal,
            }),
          { scope },
        );
      case "providers": {
        const result = await this.connections.handle(call.request);
        if (
          call.request.action === "save" ||
          ((call.request.action === "login" || call.request.action === "wait") &&
            result &&
            !("prompt" in result))
        ) {
          await sessions.run(
            (s) => {
              const state = s.get(id).snapshot;
              if (state.modelRef === null) {
                const model = this.selected(null, workbench.getSnapshot().config.agent.model);
                if (model) s.setModel(id, model);
              }
            },
            { scope },
          );
        }
        return result;
      }
      case "workbenches":
        return this.host.settings
          .get()
          .settings.recentWorkbenches.filter((r) => !this.host.credentials.containsSecret(r.folder))
          .map(({ folder, name }) => ({ folder, name: this.host.credentials.scrub(name) }));
      case "sessions":
        return sessions.run(
          (s) =>
            s
              .list()
              .filter((row) => !row.archived)
              .map(({ id, title }) => {
                const safe = this.host.project(workbench.getSnapshot(), id, {
                  type: "session.updated",
                  title,
                });
                return {
                  id,
                  title: safe.type === "session.updated" ? this.host.credentials.scrub(safe.title ?? "") : "",
                };
              }),
          { scope },
        );
      case "rename":
        if (this.host.credentials.containsSecret(call.title)) throw veraError("INVALID");
        return sessions.run(
          (s) => {
            s.rename(id, call.title);
          },
          { scope },
        );
      case "archive":
        return sessions.run(
          async (s) => {
            this.requireIdle();
            s.setArchived(id, true);
            await this.host.afterArchive?.(s, workbench.getSnapshot(), id);
          },
          { scope },
        );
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
            const model = this.selected(state.modelRef, owner.config.agent.model);
            const options = model ? gateway.api.capabilities(model).reasoningOptions : undefined;
            const selected = state.reasoning;
            const labels = this.host.project(owner, id, {
              type: "session.updated",
              title: state.title,
              modelRef: model || null,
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
    await this.connections.cancel();
    await this.lease?.release();
  }
}
