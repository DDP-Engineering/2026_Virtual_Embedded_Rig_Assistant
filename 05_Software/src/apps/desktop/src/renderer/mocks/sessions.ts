import {
  type ArtifactContent,
  advancedPatchSchema,
  type ChangeDetail,
  channels,
  confirmationMatches,
  foldSessionEvents,
  isLiveSessionEvent,
  type PlanReview,
  type ProgramApproval,
  type PromptRole,
  programPolicy,
  type SessionEvent,
  type SessionSummary,
  type TurnCapacity,
  type TurnConfiguration,
  veraError,
} from "@vera/shared";
import { isFeedbackChannel, mockPlanFeedback } from "./plan-feedback.js";
import { sessionFixtures } from "./session-fixtures.js";

const mockPrograms: Record<"flash" | "burn", ProgramApproval> = {
  flash: {
    pluginId: "esp32-esptool",
    trial: false,
    program: "esptool",
    programVersion: "5.1.0",
    executable: "C:/VERA/plugins/runtime/tools/esptool/esptool.exe",
    args: ["--port", "COM3", "write-flash", "0x10000", "build/app.bin"],
    cwd: ".",
    risk: "device-write",
    confirm: null,
    notes: ["Overwrites firmware or data stored on the chip."],
    files: [{ arg: 4, path: "build/app.bin", sha256: "c".repeat(64) }],
  },
  burn: {
    pluginId: "esp32-efuse",
    trial: false,
    program: "espefuse",
    programVersion: "5.1.0",
    executable: "C:/VERA/plugins/runtime/tools/esptool/espefuse.exe",
    args: ["--port", "COM3", "burn-key", "BLOCK_KEY0", "key.bin", "XTS_AES_128_KEY"],
    cwd: ".",
    risk: "irreversible",
    confirm: "burn-key",
    notes: ["Burns a key into eFuse permanently."],
    files: [{ arg: 4, path: "key.bin", sha256: "d".repeat(64) }],
  },
};

export class MockSessions {
  private number = 0;
  private changeNumber = 0;
  private readonly sessions = new Map<
    string,
    {
      summary: SessionSummary;
      events: SessionEvent[];
      changes: ChangeDetail[];
      artifacts: ArtifactContent[];
      live?: SessionEvent[];
      active: boolean;
      review?: boolean;
      stop: boolean;
      turnId?: string;
      done?: Promise<void>;
      approval?: {
        id: string;
        digest: string;
        turnId: string;
        resolve: (decision: "approved" | "denied" | "aborted") => void;
        program?: ProgramApproval;
      };
    }
  >();
  private readonly listeners = new Map<string, Set<(event: SessionEvent) => void>>();
  constructor(
    private readonly current: () => {
      id: string;
      readOnly: boolean;
      model: string | null;
      mode: SessionSummary["mode"];
    },
    private readonly reasoningLevels: (model: string) => string[] = () => [],
    private readonly turns: { limit: () => number; changed: () => void; activity?: () => void } = {
      limit: () => Number.MAX_SAFE_INTEGER,
      changed: () => {},
    },
  ) {}
  capacity(): TurnCapacity {
    return {
      active: [...this.sessions.values()].filter((row) => row.active && !row.live).length,
      limit: this.turns.limit(),
    };
  }
  seedFixtures() {
    if ([...this.sessions.keys()].some((key) => key.startsWith(`${this.current().id}/`))) return;
    for (const fixture of sessionFixtures) {
      const summary = this.invoke("session.create", {}) as SessionSummary;
      const row = this.row(summary.id);
      for (const event of fixture.events) this.emit(summary.id, event);
      row.summary.title = fixture.title;
      row.summary.status = fixture.live ? "running" : fixture.title === "Provider error" ? "error" : "idle";
      row.active = !!fixture.live;
      const started = fixture.events.findLast((event) => event.type === "turn.started");
      if (started) row.turnId = started.turnId;
      if (fixture.live) row.live = fixture.live;
      this.emit(summary.id, { type: "session.updated", title: fixture.title, status: row.summary.status });
    }
  }
  reveal(path: string): Record<string, never> {
    for (const [key, row] of this.sessions)
      if (key.startsWith(`${this.current().id}/`) && row.changes.some((c) => c.path === path)) return {};
    throw veraError("NOT_FOUND");
  }
  holds(workbenchId: string, id: string): boolean {
    return this.sessions.has(`${workbenchId}/${id}`);
  }
  private key(id: string) {
    return `${this.current().id}/${id}`;
  }
  private row(id: string) {
    const row = this.sessions.get(this.key(id));
    if (!row) throw veraError("NOT_FOUND");
    return row;
  }
  private writable() {
    if (this.current().readOnly) throw veraError("DENIED");
  }
  private emit(id: string, event: SessionEvent, key = this.key(id)) {
    const row = this.sessions.get(key);
    if (!row) throw veraError("NOT_FOUND");
    if (!isLiveSessionEvent(event)) row.events.push(structuredClone(event));
    for (const on of this.listeners.get(key) ?? [])
      try {
        on(structuredClone(event));
      } catch {}
    if (
      ["turn.started", "turn.done", "session.interrupted", "approval.requested", "approval.decided"].includes(
        event.type,
      ) ||
      (event.type === "session.updated" && (event.title !== undefined || event.status !== undefined))
    )
      this.turns.activity?.();
  }
  private startReview(id: string, review: PlanReview) {
    const row = this.row(id),
      key = this.key(id);
    row.active = true;
    row.review = true;
    row.stop = false;
    row.turnId = review.turnId;
    row.summary.status = "running";
    this.emit(id, { type: "plan.review.submitted", review }, key);
    this.emit(
      id,
      {
        type: "message.user",
        messageId: review.messageId,
        text: `Revise the plan only; do not execute any steps.\n\n${JSON.stringify({ plan: review.plan, comments: review.comments })}`,
      },
      key,
    );
    this.startTurn(id, review.turnId, review.messageId);
    row.done = (async () => {
      await new Promise((done) => setTimeout(done, 100));
      if (!row.stop) {
        const items = [...review.plan].reverse(),
          callId = `todo_${++this.number}`;
        this.emit(id, { type: "tool.started", callId, name: "todo", args: { items } }, key);
        this.emit(id, { type: "todo.updated", items }, key);
        this.emit(
          id,
          { type: "tool.done", callId, ok: true, summary: "Mock plan revised.", durationMs: 0 },
          key,
        );
        this.emit(
          id,
          {
            type: "message.done",
            messageId: `message_${++this.number}`,
            text: "Revised the plan from the feedback. No steps were executed.",
            citations: [],
          },
          key,
        );
      }
      row.active = false;
      delete row.review;
      row.summary.status = "idle";
      this.emit(
        id,
        { type: "turn.done", turnId: review.turnId, stopReason: row.stop ? "aborted" : "end" },
        key,
      );
    })();
  }
  /** `history` counts the items before the message that starts the turn, which is the last one. */
  private startTurn(id: string, turnId: string, messageId: string) {
    const history = foldSessionEvents(this.row(id).events).items.length - 1;
    this.emit(id, { type: "turn.started", turnId, messageId, history });
  }
  private add(summary: SessionSummary, events: SessionEvent[] = []) {
    this.sessions.set(this.key(summary.id), {
      summary,
      events,
      changes: [],
      artifacts: [],
      active: false,
      stop: false,
    });
  }
  private branch(id: string, beforeTurnId: string | null, takeMessage: boolean) {
    this.writable();
    const row = this.row(id);
    if (row.summary.delegation) throw veraError("DENIED");
    if (beforeTurnId === null && row.active) throw veraError("BUSY");
    const { items, turns } = foldSessionEvents(row.events);
    const message = items.find((item) => item.kind === "user" && item.turnId === beforeTurnId);
    let end = row.events.length;
    if (beforeTurnId !== null) {
      if (
        message?.kind !== "user" ||
        turns.find((turn) => turn.turnId === beforeTurnId)?.history === undefined
      )
        throw veraError("NOT_FOUND");
      end = row.events.findIndex((event) => event.type === "message.user" && event.messageId === message.id);
      if (message.reviewId) end--;
    }
    const left = ["change.recorded", "artifact.saved", "session.imported", "session.branched"];
    const events = structuredClone(row.events.slice(0, end).filter((event) => !left.includes(event.type)));
    const { title, mode, modelRef } = row.summary;
    const numbered = row.events.some((event) => event.type === "session.branched");
    // A title has at most 60 characters, the number included.
    const base = (numbered ? title.replace(/ \(\d+\)$/, "") : title).slice(0, 54);
    const taken = new Set((this.invoke("session.list", {}) as SessionSummary[]).map((other) => other.title));
    let number = 2;
    while (taken.has(`${base} (${number})`)) number++;
    const now = new Date().toISOString();
    const summary: SessionSummary = {
      id: `ses_${String(++this.number).padStart(26, "0")}`,
      title: title && `${base} (${number})`,
      createdAt: now,
      updatedAt: now,
      modelRef,
      mode: mode === "bypass" ? "ask" : mode,
      status: "idle",
      archived: false,
    };
    this.add(summary, events);
    const waiting = foldSessionEvents(events).items.filter((item) => item.kind === "user" && item.pending);
    if (waiting.length)
      this.emit(summary.id, { type: "message.withdrawn", messageIds: waiting.map((item) => item.id) });
    this.emit(summary.id, { type: "session.branched", sessionId: id, title, cacheKey: id });
    this.emit(summary.id, {
      type: "session.updated",
      title: summary.title,
      status: "idle",
      mode: summary.mode,
      modelRef,
    });
    const draft =
      takeMessage && message?.kind === "user" ? { text: message.text, images: message.images ?? [] } : null;
    return { session: summary, draft };
  }
  private idle(id: string) {
    this.writable();
    const row = this.row(id);
    if (row.active) throw veraError("BUSY");
    return row;
  }
  invoke(channel: string, raw: unknown): unknown {
    const request = raw as {
      sessionId: string;
      reuseEmpty?: boolean;
      workbenchId?: string;
      authorized: boolean;
      acknowledged?: true;
      text: string;
      images?: string[];
      configuration?: TurnConfiguration;
      title: string;
      modelRef: string | null;
      role: PromptRole | null;
      mode: SessionSummary["mode"];
      approvalId: string;
      requestSha256: string;
      decision: "approved" | "denied";
      switchToAutoEdit?: boolean;
      confirmation?: string;
      query: string;
      archived: boolean;
      reasoning: string | null;
      messageId: string;
      bookmarked: boolean;
      beforeTurnId: string | null;
      takeMessage: boolean;
    };
    if (channel === "session.sizes") {
      this.current();
      return Object.fromEntries(
        [...this.sessions.entries()]
          .filter(([key]) => key.startsWith(`${this.current().id}/`))
          .map(([, row]) => [row.summary.id, new TextEncoder().encode(JSON.stringify(row.events)).length]),
      );
    }
    if (channel === "session.list" || channel === "session.search") {
      this.current();
      return [...this.sessions.entries()]
        .filter(([key]) => key.startsWith(`${this.current().id}/`))
        .filter(
          ([, row]) =>
            channel !== "session.search" ||
            row.summary.title.toLowerCase().includes(request.query.toLowerCase()) ||
            row.events.some(
              (e) =>
                (e.type === "message.user" || e.type === "message.queued" || e.type === "message.done") &&
                e.text.toLowerCase().includes(request.query.toLowerCase()),
            ),
        )
        .map(([, row]) => row.summary);
    }
    if (channel === "session.create") {
      this.writable();
      if (request.mode === "bypass" && request.acknowledged !== true) throw veraError("DENIED");
      if (request.reuseEmpty) {
        const prefix = this.key("");
        const unused = [...this.sessions.entries()]
          .filter(
            ([key, row]) =>
              key.startsWith(prefix) &&
              !row.active &&
              row.summary.status === "idle" &&
              !row.summary.archived &&
              !row.events.some((event) =>
                ["message.user", "message.queued", "session.branched"].includes(event.type),
              ),
          )
          .map(([, row]) => row.summary)
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id))[0];
        if (unused) return structuredClone(unused);
      }
      const id = `ses_${String(++this.number).padStart(26, "0")}`;
      const now = new Date().toISOString();
      const summary: SessionSummary = {
        id,
        title: "",
        createdAt: now,
        updatedAt: now,
        modelRef: request.modelRef ?? null,
        mode: request.mode ?? this.current().mode,
        status: "idle",
        archived: false,
      };
      this.add(summary);
      this.emit(id, {
        type: "session.updated",
        title: "",
        status: "idle",
        mode: summary.mode,
        modelRef: summary.modelRef,
      });
      return summary;
    }
    if (channel === "changes.get") {
      const changeId = (raw as { changeId: number }).changeId;
      for (const [key, row] of this.sessions)
        if (key.startsWith(`${this.current().id}/`)) {
          const value = row.changes.find((c) => c.changeId === changeId);
          if (value) return structuredClone(value);
        }
      throw veraError("NOT_FOUND");
    }
    if (channel === "artifacts.open" || channel === "artifacts.reveal" || channel === "artifacts.export") {
      const artifactId = (raw as { artifactId: string }).artifactId;
      for (const [key, row] of this.sessions)
        if (key.startsWith(`${this.current().id}/`)) {
          const a = row.artifacts.find((a) => a.artifactId === artifactId);
          if (a)
            return channel === "artifacts.open"
              ? structuredClone(a)
              : channel === "artifacts.export"
                ? { exported: true }
                : {};
        }
      throw veraError("NOT_FOUND");
    }
    if (isFeedbackChannel(channel)) {
      const input = channels[channel].request.safeParse(raw);
      if (!input.success) throw veraError("INVALID");
      if (input.data.workbenchId !== this.current().id) throw veraError("CONFLICT");
    }
    const id = request.sessionId;
    const row = this.row(id);
    if (isFeedbackChannel(channel))
      return mockPlanFeedback(channel, raw, {
        workbenchId: this.current().id,
        events: row.events,
        active: row.active,
        archived: row.summary.archived,
        writable: () => this.writable(),
        nextId: () => `feedback_${++this.number}`,
        emit: (event) => this.emit(id, event),
        start: (review) => this.startReview(id, review),
      });
    if (channel === "session.branch") return this.branch(id, request.beforeTurnId, request.takeMessage);
    if (channel === "session.bookmark") {
      this.writable();
      if (row.summary.archived) throw veraError("DENIED");
      if (
        !foldSessionEvents(row.events).items.some(
          (item) => item.kind === "user" && item.id === request.messageId,
        )
      )
        throw veraError("INVALID");
      this.emit(id, {
        type: "message.bookmarked",
        messageId: request.messageId,
        bookmarked: request.bookmarked,
      });
      return {};
    }
    if (channel === "session.advanced.set") {
      this.writable();
      if (row.summary.archived) throw veraError("DENIED");
      const { key, value } = request as unknown as { key: string; value: number | boolean | null };
      const patch = advancedPatchSchema("session").safeParse({ [key]: value });
      if (!patch.success || !Object.hasOwn(patch.data, key)) throw veraError("INVALID");
      this.emit(id, { type: "session.updated", advanced: { [key]: value } });
      return {};
    }
    if (channel === "session.context.prompt") {
      if (!foldSessionEvents(row.events).items.some((item) => item.kind === "assistant")) return null;
      const rules = ["Rules:", "- Answer in the user's language."].join("\n");
      const workbench = ["<workbench>", "# Demo board", "</workbench>"].join("\n");
      const environment = ["Environment:", "- OS family: windows"].join("\n");
      const blank = "\n\n";
      const system = [
        'You are VERA, an engineering assistant for electronics and embedded work on the workbench "Demo".',
        rules,
        workbench,
        environment,
      ].join(blank);
      const block = (text: string) => ({
        start: system.indexOf(text),
        end: system.indexOf(text) + text.length,
      });
      return {
        system,
        sections: [
          { kind: "rules", ...block(rules) },
          { kind: "workbench", ...block(workbench) },
          { kind: "environment", ...block(environment) },
        ],
        tools: [
          {
            name: "read",
            description: "Read a workbench file.",
            parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
          },
        ],
      };
    }
    if (channel === "session.compact") {
      this.writable();
      if (row.summary.archived) throw veraError("DENIED");
      if (foldSessionEvents(row.events).activeTurnId) throw veraError("BUSY");
      const history = foldSessionEvents(row.events).items.some((item) => item.kind === "assistant");
      return { status: history ? "completed" : "unavailable" };
    }
    if (channel === "session.bookmarks.remove") {
      this.writable();
      if (row.summary.archived) throw veraError("DENIED");
      const state = foldSessionEvents(row.events);
      const target = request as { all?: true; messageIds?: string[] };
      const ids = target.all ? [...state.bookmarkedMessageIds] : [...new Set(target.messageIds ?? [])];
      if (
        !ids.every((messageId) => state.items.some((item) => item.kind === "user" && item.id === messageId))
      )
        throw veraError("INVALID");
      for (const messageId of ids)
        this.emit(id, { type: "message.bookmarked", messageId, bookmarked: false });
      return {};
    }
    if (channel === "session.reasoning.get" || channel === "session.reasoning.set") {
      const draftModel = channel === "session.reasoning.get" ? request.modelRef : undefined;
      const modelRef = (draftModel === undefined ? row.summary.modelRef : draftModel) ?? this.current().model;
      if (!modelRef) throw veraError("INVALID");
      const options = this.reasoningLevels(modelRef);
      if (channel === "session.reasoning.set") {
        this.writable();
        if (modelRef !== request.modelRef) throw veraError("CONFLICT");
        if (request.reasoning !== null && !options.includes(request.reasoning)) throw veraError("INVALID");
        this.emit(id, { type: "session.updated", reasoning: request.reasoning });
      }
      const saved = foldSessionEvents(row.events).reasoning;
      return { modelRef, options, selected: saved && options.includes(saved) ? saved : null };
    }
    if (channel === "session.export") return { exported: true };
    if (channel === "artifacts.list")
      return row.artifacts.map(({ content: _, ...summary }) => structuredClone(summary));
    if (channel === "changes.list")
      return row.changes.map(({ diff: _, ...summary }) => structuredClone(summary));
    if (channel === "session.revision") return { seq: row.events.length };
    if (channel === "session.item.detail") {
      const { itemId, field } = raw as { itemId: string; field: "preview" | "args" | "diff" };
      for (const event of [...row.events].reverse()) {
        if (field === "diff" && event.type === "approval.requested" && event.approvalId === itemId)
          return { text: event.diff };
        if (field === "preview" && event.type === "tool.done" && event.callId === itemId && event.preview)
          return { text: event.preview };
        if (field === "args" && event.type === "tool.started" && event.callId === itemId)
          return { text: JSON.stringify(event.args, null, 2) };
      }
      throw veraError("NOT_FOUND");
    }
    if (channel === "session.get") return { snapshot: foldSessionEvents(row.events), seq: row.events.length };
    if (channel === "session.stop") {
      this.writable();
      row.stop = true;
      if (row.approval) this.decide(id, "aborted", "user");
      if (row.active && row.live) {
        row.active = false;
        delete row.live;
        row.summary.status = "idle";
        const waiting = foldSessionEvents(row.events).items.filter(
          (item) => item.kind === "user" && item.pending && !item.parentSessionId,
        );
        if (waiting.length)
          this.emit(id, { type: "message.withdrawn", messageIds: waiting.map((item) => item.id) });
        this.emit(id, { type: "turn.done", turnId: "stream-turn", stopReason: "aborted" });
        this.turns.changed();
        return { stopped: true };
      }
      return { stopped: row.active };
    }
    if (channel === "session.approval.decide") {
      this.writable();
      if (
        !row.active ||
        !row.approval ||
        row.approval.id !== request.approvalId ||
        row.approval.digest !== request.requestSha256
      )
        throw veraError("CONFLICT");
      if (request.switchToAutoEdit && request.decision !== "approved") throw veraError("INVALID");
      const program = row.approval.program;
      if (
        program &&
        request.decision === "approved" &&
        programPolicy(row.summary.mode, program.risk, program.trial) === "confirm"
      ) {
        if (request.switchToAutoEdit) throw veraError("INVALID");
        if (!confirmationMatches(program.confirm, request.confirmation))
          throw { ...veraError("INVALID"), messageKey: "approval.confirmMismatch" };
      }
      this.decide(id, request.decision, "user");
      if (request.switchToAutoEdit) {
        row.summary.mode = "auto-edit";
        this.emit(id, { type: "session.updated", mode: "auto-edit" });
      }
      return {};
    }
    if (channel === "session.mode.set") {
      this.writable();
      const previous = row.summary.mode;
      if (
        row.summary.archived ||
        (request.mode === "bypass" && previous !== "bypass" && request.acknowledged !== true)
      )
        throw veraError("DENIED");
      row.summary.mode = request.mode;
      this.emit(id, { type: "session.updated", mode: request.mode });
      if (
        (request.mode === "read-only" || (previous === "bypass" && request.mode !== previous)) &&
        row.approval
      )
        this.decide(id, "aborted", "mode");
      const program = row.approval?.program;
      if (
        request.mode === "bypass" &&
        row.approval &&
        (!program || programPolicy("bypass", program.risk, program.trial) === "mode")
      )
        this.decide(id, "approved", "mode");
      return row.summary;
    }
    if (channel === "session.send" && row.active) {
      this.writable();
      if (request.configuration || row.review || row.stop || row.approval || !row.turnId)
        throw veraError("BUSY");
      if (!request.text.trim() && !request.images?.length) throw veraError("INVALID");
      const messageId = `message_${++this.number}`;
      this.emit(id, {
        type: "message.queued",
        messageId,
        text: request.text,
        ...(request.images?.length && { images: request.images }),
        timestamp: Date.now(),
      });
      return { turnId: row.turnId, messageId };
    }
    this.idle(id);
    if (channel === "session.send") {
      const { active, limit } = this.capacity();
      if (active >= limit) throw { code: "TURN_LIMIT", messageKey: "errors.TURN_LIMIT", params: { limit } };
    }
    row.summary.updatedAt = new Date().toISOString();
    if (channel === "session.archive.set") {
      row.summary.archived = request.archived;
      this.emit(id, { type: "session.updated", status: row.summary.status });
      return row.summary;
    }
    if (channel === "session.delete") {
      this.sessions.delete(this.key(id));
      this.listeners.delete(this.key(id));
      return {};
    }
    if (channel === "session.rename") {
      row.summary.title = request.title;
      this.emit(id, { type: "session.updated", title: request.title });
      return row.summary;
    }
    if (channel === "session.model.set") {
      row.summary.modelRef = request.modelRef;
      const saved = foldSessionEvents(row.events).reasoning;
      const model = request.modelRef ?? this.current().model;
      this.emit(id, {
        type: "session.updated",
        modelRef: request.modelRef,
        ...(saved && (!model || !this.reasoningLevels(model).includes(saved)) ? { reasoning: null } : {}),
      });
      return row.summary;
    }
    if (channel === "session.role.set") {
      this.emit(id, { type: "session.updated", promptRoles: request.role ? [request.role] : [] });
      return row.summary;
    }
    if (channel === "session.send") {
      const key = this.key(id);
      if (request.configuration) {
        const { modelRef, reasoning, role } = request.configuration;
        const model = modelRef ?? this.current().model;
        const options = model ? this.reasoningLevels(model) : [];
        if (reasoning != null && !options.includes(reasoning)) throw veraError("INVALID");
        const saved = foldSessionEvents(row.events).reasoning;
        row.summary.modelRef = modelRef;
        this.emit(id, {
          type: "session.updated",
          modelRef,
          reasoning:
            reasoning === undefined && saved && options.includes(saved) ? saved : (reasoning ?? null),
          ...(role !== undefined && { promptRoles: role ? [role] : [] }),
        });
      }
      row.active = true;
      this.turns.changed();
      row.stop = false;
      const turnId = `turn_${++this.number}`,
        messageId = `message_${++this.number}`;
      row.turnId = turnId;
      if (!row.summary.title) {
        row.summary.title = request.text.slice(0, 60);
        this.emit(id, { type: "session.updated", title: row.summary.title });
      }
      this.emit(id, {
        type: "message.user",
        messageId,
        text: request.text,
        ...(request.images?.length && { images: request.images }),
        timestamp: Date.now(),
      });
      row.summary.status = "running";
      this.startTurn(id, turnId, messageId);
      row.done = Promise.resolve()
        .then(() => Promise.resolve())
        .then(async () => {
          if (/edit/i.test(request.text) && row.summary.mode !== "read-only" && !row.stop) {
            const callId = `edit_${++this.number}`;
            this.emit(
              id,
              {
                type: "tool.started",
                callId,
                name: "edit",
                args: { path: "docs/notes/bringup.md", oldString: "old", newString: "new" },
              },
              key,
            );
            const approvalId = `apv_${String(++this.number).padStart(26, "0")}`,
              digest = "a".repeat(64);
            const decision = new Promise<"approved" | "denied" | "aborted">((resolve) => {
              row.approval = { id: approvalId, digest, turnId, resolve };
            });
            row.summary.status = "awaiting_approval";
            this.emit(
              id,
              {
                type: "approval.requested",
                approvalId,
                callId,
                requestSha256: digest,
                tool: "edit",
                path: "docs/notes/bringup.md",
                diff: "--- docs/notes/bringup.md\n+++ docs/notes/bringup.md\n@@ -1 +1 @@\n-old\n+new\n",
                bytes: 4,
              },
              key,
            );
            if (["auto-edit", "bypass"].includes(row.summary.mode) && row.approval)
              this.decide(id, "approved", "mode");
            const outcome = await decision;
            if (outcome === "approved") {
              const change: ChangeDetail = {
                changeId: ++this.changeNumber,
                sessionId: id,
                path: "docs/notes/bringup.md",
                createdAt: new Date().toISOString(),
                added: 1,
                removed: 1,
                diff: "--- docs/notes/bringup.md\n+++ docs/notes/bringup.md\n@@ -1 +1 @@\n-old\n+new\n",
              };
              row.changes.push(change);
              this.emit(
                id,
                {
                  type: "change.recorded",
                  changeId: change.changeId,
                  path: change.path,
                  added: change.added,
                  removed: change.removed,
                },
                key,
              );
            }
            this.emit(
              id,
              {
                type: "tool.done",
                callId,
                ok: outcome === "approved",
                summary:
                  outcome === "approved"
                    ? "Mock change applied."
                    : outcome === "denied"
                      ? "The user denied this change."
                      : "Aborted.",
                durationMs: 0,
              },
              key,
            );
          }
          const command = /^(flash|burn)\b/i.exec(request.text)?.[1]?.toLowerCase() as
            | "flash"
            | "burn"
            | undefined;
          if (command && !row.stop) {
            const program = mockPrograms[command];
            const callId = `run_${++this.number}`;
            this.emit(
              id,
              {
                type: "tool.started",
                callId,
                name: "run_program",
                args: { program: program.program, args: program.args },
              },
              key,
            );
            const policy = programPolicy(row.summary.mode, program.risk, program.trial);
            let outcome: "approved" | "denied" | "aborted" = policy === "refuse" ? "aborted" : "approved";
            if (policy !== "run" && policy !== "refuse") {
              const approvalId = `apv_${String(++this.number).padStart(26, "0")}`,
                digest = "b".repeat(64);
              const decision = new Promise<"approved" | "denied" | "aborted">((resolve) => {
                row.approval = { id: approvalId, digest, turnId, resolve, program };
              });
              row.summary.status = "awaiting_approval";
              this.emit(
                id,
                {
                  type: "approval.requested",
                  approvalId,
                  callId,
                  requestSha256: digest,
                  tool: "run_program",
                  path: program.program,
                  diff: "",
                  bytes: 0,
                  program,
                },
                key,
              );
              if (policy === "mode" && row.approval) this.decide(id, "approved", "mode");
              outcome = await decision;
            }
            this.emit(
              id,
              {
                type: "tool.done",
                callId,
                ok: outcome === "approved",
                summary:
                  outcome === "approved"
                    ? "Mock program finished."
                    : outcome === "denied"
                      ? "The user denied this command."
                      : "Refused or aborted.",
                durationMs: 0,
              },
              key,
            );
          }
          if (/^update the plan(?:\s|$)/i.test(request.text)) {
            for (const items of [
              [
                { id: "inspect", text: "Inspect the board", status: "in_progress" as const },
                { text: "Verify the pins", status: "pending" as const },
              ],
              [
                { text: "Verify the pins", status: "in_progress" as const },
                { id: "inspect", text: "Inspect the board", status: "done" as const },
              ],
              [{ id: "summary", text: "Board verification complete", status: "done" as const }],
            ]) {
              if (row.stop) break;
              this.emit(id, { type: "todo.updated", items }, key);
              await new Promise((done) => setTimeout(done, 300));
            }
          }
          const seeded = /^seed (\d+) messages(?:\s|$)/i.exec(request.text);
          if (seeded && !row.stop)
            for (let index = 1; index <= Math.min(1000, Number(seeded[1])); index += 1) {
              this.emit(
                id,
                {
                  type: "message.user",
                  messageId: `message_${++this.number}`,
                  text: `Seeded question ${index}. ${"Context words. ".repeat(index % 5)}`,
                },
                key,
              );
              this.emit(
                id,
                {
                  type: "message.done",
                  messageId: `message_${++this.number}`,
                  text: `Seeded answer ${index}.\n\n${"A line of explanation.\n\n".repeat(1 + (index % 4))}`,
                  citations: [],
                },
                key,
              );
            }
          if (!row.stop) {
            const pending = foldSessionEvents(row.events).items.filter(
              (item) => item.kind === "user" && item.pending,
            );
            if (pending.length)
              this.emit(id, { type: "message.delivered", messageIds: pending.map((item) => item.id) }, key);
            if (/artifact/i.test(request.text)) {
              const artifact: ArtifactContent = {
                artifactId: `art_${String(++this.number).padStart(26, "0")}`,
                sessionId: id,
                name: "summary.md",
                mime: "text/markdown",
                bytes: 16,
                sha256: "a".repeat(64),
                description: "Mock summary",
                createdAt: new Date().toISOString(),
                content: "# Mock artifact\n",
              };
              row.artifacts.push(artifact);
              this.emit(
                id,
                {
                  type: "artifact.saved",
                  artifactId: artifact.artifactId,
                  name: artifact.name,
                  bytes: artifact.bytes,
                },
                key,
              );
            }
            const messageId = `message_${++this.number}`;
            if (/^stream slowly(?:\s|$)/i.test(request.text)) {
              let text = "";
              for (let index = 1; index <= 40 && !row.stop; index += 1) {
                const delta = `Streaming line ${index} of a slow mock answer.\n\n`;
                text += delta;
                this.emit(id, { type: "message.delta", messageId, text: delta }, key);
                await new Promise((done) => setTimeout(done, 150));
              }
              this.emit(id, { type: "message.done", messageId, text, citations: [] }, key);
            } else {
              this.emit(id, { type: "message.delta", messageId, text: "Mock response." }, key);
              this.emit(id, { type: "message.done", messageId, text: "Mock response.", citations: [] }, key);
            }
          }
          row.active = false;
          row.summary.status = "idle";
          this.emit(id, { type: "turn.done", turnId, stopReason: row.stop ? "aborted" : "end" }, key);
          this.turns.changed();
        });
      return { turnId, messageId };
    }
    throw veraError("NOT_FOUND");
  }
  private decide(id: string, decision: "approved" | "denied" | "aborted", by: "user" | "mode") {
    const row = this.row(id),
      pending = row.approval;
    if (!pending) throw veraError("CONFLICT");
    delete row.approval;
    row.summary.status = "running";
    this.emit(id, { type: "approval.decided", approvalId: pending.id, decision, by });
    pending.resolve(decision);
  }
  subscribe(id: string, sinceSeq: number, on: (event: SessionEvent) => void) {
    const row = this.row(id);
    const key = this.key(id);
    const listeners = this.listeners.get(key) ?? new Set();
    const queued: SessionEvent[] = [];
    let replay = true;
    const forward = (e: SessionEvent) => {
      if (replay) queued.push(e);
      else on(e);
    };
    listeners.add(forward);
    this.listeners.set(key, listeners);
    for (const e of row.events.slice(sinceSeq)) on(structuredClone(e));
    for (const e of row.live ?? []) on(structuredClone(e));
    replay = false;
    for (const e of queued) on(e);
    return () => listeners.delete(forward);
  }
  async close(): Promise<void> {
    this.listeners.clear();
    const pending: Promise<void>[] = [];
    for (const [key, row] of this.sessions)
      if (row.active) {
        row.stop = true;
        if (row.approval) {
          const pending = row.approval;
          delete row.approval;
          this.emit(
            row.summary.id,
            {
              type: "approval.decided",
              approvalId: pending.id,
              decision: "aborted",
              by: "user",
            },
            key,
          );
          pending.resolve("aborted");
        }
        if (row.done) pending.push(row.done);
      }
    await Promise.all(pending);
  }
}
