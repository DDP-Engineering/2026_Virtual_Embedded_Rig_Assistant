import {
  boundSessionEvent,
  boundSessionState,
  commandPrefixSchema,
  type DocumentGuard,
  type EventEnvelope,
  eventEnvelopeSchema,
  mapPlanCommentContent,
  mapPlanFeedbackEventContent,
  mapPlanReviewContent,
  maskQuestionOutcome,
  maskQuestionRequest,
  modelReferenceSchema,
  type ProgramApproval,
  projectNextSteps,
  projectPlan,
  type SessionState,
  type SessionSummary,
  type WorkbenchConfig,
  type WorkbenchWarning,
} from "@vera/shared";

/** Redacts a program approval's displayed strings; the confirmation word stays what core compares. */
function scrubProgram(program: ProgramApproval, scrub: (text: string) => string): ProgramApproval {
  return {
    ...program,
    executable: scrub(program.executable),
    args: program.args.map(scrub),
    cwd: scrub(program.cwd),
    notes: program.notes.map(scrub),
    files: program.files.map((file) => ({ ...file, path: scrub(file.path) })),
    ...(program.directories
      ? {
          directories: program.directories.map((directory) => ({
            ...directory,
            path: scrub(directory.path),
          })),
        }
      : {}),
  };
}
function scrubExtra(value: unknown, scrub: (text: string) => string): unknown {
  if (typeof value === "string") return scrub(value);
  if (Array.isArray(value)) return value.map((item) => scrubExtra(item, scrub));
  if (value !== null && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [scrub(key), scrubExtra(item, scrub)]),
    );
  return value;
}
function scrubModel(model: string | null, scrub: (text: string) => string): string | null {
  if (model === null) return null;
  const value = scrub(model);
  return modelReferenceSchema.safeParse(value).success ? value : "[REDACTED]/[REDACTED]";
}
/** The count guard with its folder paths redacted, for the guard event and docs.volume. */
export function publicGuard(
  guard: DocumentGuard | null,
  scrub: (text: string) => string,
): DocumentGuard | null {
  return (
    guard && { ...guard, folders: guard.folders.map((folder) => ({ ...folder, path: scrub(folder.path) })) }
  );
}
export function sanitizeSessionSummary(
  summary: SessionSummary,
  scrub: (text: string) => string,
): SessionSummary {
  return {
    ...summary,
    title: scrub(summary.title).slice(0, 60),
    modelRef: scrubModel(summary.modelRef, scrub),
  };
}
type SessionItem = SessionState["items"][number];
function sanitizeItem(
  item: SessionItem,
  scrub: (text: string) => string,
  imagePath: (path: string) => string,
  protect: (text: string) => string,
): SessionItem {
  if (item.kind === "user")
    return { ...item, text: scrub(item.text), ...(item.images && { images: item.images.map(imagePath) }) };
  if (item.kind === "assistant")
    return {
      ...item,
      text: scrub(item.text),
      citations: item.citations.map((c) => ({ ...c, ref: scrub(c.ref) })),
      ...(item.nextSteps && { nextSteps: projectNextSteps(item.nextSteps, scrub) }),
    };
  if (item.kind === "tool") {
    const tool = { ...item, name: scrub(item.name), args: scrubExtra(item.args, scrub) };
    if (tool.summary !== undefined) tool.summary = scrub(tool.summary);
    if (tool.preview !== undefined) tool.preview = scrub(tool.preview);
    return tool;
  }
  if (item.kind === "error" && item.retryAfter && protect(item.retryAfter) !== item.retryAfter) {
    const { retryAfter: _, ...error } = item;
    return error;
  }
  return item;
}
/**
 * Builds the scrubbed copy in one pass (PERF-05): only objects holding a scrubbed string are copied,
 * everything else is shared with the input, which is never written to. No full structuredClone.
 */
export function sanitizeSessionSnapshot(
  snapshot: SessionState,
  scrub: (text: string) => string,
  imagePath = scrub,
  protect = scrub,
): SessionState {
  return {
    ...snapshot,
    title: scrub(snapshot.title).slice(0, 60),
    modelRef: scrubModel(snapshot.modelRef, scrub),
    items: snapshot.items.map((item) => sanitizeItem(item, scrub, imagePath, protect)),
    questions: snapshot.questions.map(({ outcome, ...request }) => ({
      ...maskQuestionRequest(request, scrub),
      outcome: outcome === null ? null : maskQuestionOutcome(outcome, scrub),
    })),
    approvals: snapshot.approvals.map((a) => ({
      ...a,
      path: scrub(a.path),
      diff: scrub(a.diff),
      ...(a.program ? { program: scrubProgram(a.program, scrub) } : {}),
    })),
    changes: snapshot.changes.map((c) => ({ ...c, path: scrub(c.path) })),
    artifacts: snapshot.artifacts.map((a) => ({ ...a, name: scrub(a.name) })),
    todos: projectPlan(snapshot.todos, scrub),
    planComments: snapshot.planComments.map((comment) => mapPlanCommentContent(comment, scrub)),
    planReviews: snapshot.planReviews.map((review) => mapPlanReviewContent(review, scrub)),
  };
}

/**
 * Session text masking for one projection: `masked` is read once, not per string, because reading the
 * masking setting copies the whole settings object and a session holds thousands of strings (V2).
 */
export function sessionMasker(
  masked: () => boolean,
  scrub: (text: string) => string,
): (text: string) => string {
  return masked() ? scrub : (text) => text;
}

/** The snapshot main sends to the renderer: scrubbed first, then bounded (PERF-06), so no cut splits a secret. */
export function rendererSessionSnapshot(
  snapshot: SessionState,
  scrub: (text: string) => string,
  imagePath = scrub,
  protect = scrub,
): SessionState {
  return boundSessionState(sanitizeSessionSnapshot(snapshot, scrub, imagePath, protect));
}

/** Preserve schema fields/identities; redact user text and arbitrary extension keys/values. */
export function sanitizeEvent(
  envelope: EventEnvelope,
  scrub: (text: string) => string,
  protect = scrub,
  imagePath = scrub,
): EventEnvelope {
  const extra = (value: unknown): unknown => scrubExtra(value, scrub);
  const warnings = (items: WorkbenchWarning[]) =>
    items.map(({ code, path }) => ({ code, ...(path === undefined ? {} : { path: scrub(path) }) }));
  const configuration = (config: WorkbenchConfig): WorkbenchConfig => {
    const {
      format,
      privacy,
      id,
      name,
      description,
      additional_folders,
      docs,
      retrieval,
      skills,
      tools,
      plugins,
      chat,
      interface: panelInterface,
      agent,
      embeddings,
      ...extensions
    } = config;
    const { include, exclude, gitignore, maxFileMB, maxFiles, ...docExtensions } = docs;
    const { results, mode, ...retrievalExtensions } = retrieval;
    const { disabled: disabledSkills, ...skillExtensions } = skills;
    const { disabled: disabledTools, ...toolExtensions } = tools;
    const { enabled: enabledPlugins, ...pluginExtensions } = plugins;
    const { detail, suggest_next_steps, ...chatExtensions } = chat;
    const { right_panel_tabs, git_status, file_open_mode, ...interfaceExtensions } = panelInterface;
    const { permission_mode, model, allowed_commands, question_timeout_minutes, ...agentExtensions } = agent;
    const scrubbedModel = model === null ? null : scrub(model);
    return {
      ...(extra(extensions) as Record<string, unknown>),
      format,
      ...(privacy === undefined ? {} : { privacy }),
      id,
      name: scrub(name).slice(0, 80),
      additional_folders: additional_folders.filter((path) => scrub(path) === path),
      embeddings: { ...embeddings },
      ...(description === undefined ? {} : { description: scrub(description) }),
      docs: {
        ...(extra(docExtensions) as object),
        include: include.map(scrub),
        exclude: exclude.map(scrub),
        gitignore,
        ...(maxFileMB === undefined ? {} : { maxFileMB }),
        maxFiles,
      },
      retrieval: { ...(extra(retrievalExtensions) as object), results, mode },
      skills: { ...(extra(skillExtensions) as object), disabled: disabledSkills.map(scrub) },
      tools: { ...(extra(toolExtensions) as object), disabled: disabledTools.map(scrub) },
      plugins: { ...(extra(pluginExtensions) as object), enabled: enabledPlugins.map(scrub) },
      chat: {
        ...(extra(chatExtensions) as object),
        detail,
        ...(suggest_next_steps === undefined ? {} : { suggest_next_steps }),
      },
      interface: {
        ...(extra(interfaceExtensions) as object),
        right_panel_tabs,
        git_status,
        ...(file_open_mode === undefined ? {} : { file_open_mode }),
      },
      agent: {
        ...(extra(agentExtensions) as object),
        permission_mode,
        ...(question_timeout_minutes === undefined ? {} : { question_timeout_minutes }),
        allowed_commands: allowed_commands
          .map(scrub)
          .filter((prefix) => commandPrefixSchema.safeParse(prefix).success),
        model:
          scrubbedModel === null || /^[^/]+\/.+$/.test(scrubbedModel)
            ? scrubbedModel
            : "[REDACTED]/[REDACTED]",
      },
    };
  };
  if (envelope.topic === "session") {
    const event = envelope.event;
    if (event.type === "question.requested")
      return { ...envelope, event: { ...event, question: maskQuestionRequest(event.question, scrub) } };
    if (event.type === "question.settled")
      return { ...envelope, event: { ...event, outcome: maskQuestionOutcome(event.outcome, scrub) } };
    const result = { ...event };
    if (event.type === "error") {
      if (event.retryAfter && protect(event.retryAfter) !== event.retryAfter)
        Reflect.deleteProperty(result, "retryAfter");
      Reflect.set(
        result,
        "messageKey",
        protect(event.messageKey) === event.messageKey ? event.messageKey : `errors.${event.code}`,
      );
    }
    for (const key of ["text", "title", "summary", "preview", "diff", "path", "name"]) {
      if (key in result && typeof Reflect.get(result, key) === "string")
        Reflect.set(result, key, scrub(Reflect.get(result, key)));
    }
    if (event.type === "session.updated") {
      if (event.title !== undefined) Reflect.set(result, "title", scrub(event.title).slice(0, 60));
      if (event.modelRef !== undefined) Reflect.set(result, "modelRef", scrubModel(event.modelRef, scrub));
    }
    if ((event.type === "message.user" || event.type === "message.queued") && event.images)
      Reflect.set(result, "images", event.images.map(imagePath));
    if (event.type === "tool.started") Reflect.set(result, "args", extra(event.args));
    if ((event.type === "approval.requested" || event.type === "tool.done") && event.program)
      Reflect.set(result, "program", scrubProgram(event.program, scrub));
    if (event.type === "message.done") {
      Reflect.set(
        result,
        "citations",
        event.citations.map((c) => ({ ...c, ref: scrub(c.ref) })),
      );
      if (event.nextSteps) Reflect.set(result, "nextSteps", projectNextSteps(event.nextSteps, scrub));
    }
    if (event.type === "todo.updated") Reflect.set(result, "items", projectPlan(event.items, scrub));
    return { ...envelope, event: mapPlanFeedbackEventContent(result, scrub) };
  }
  if (envelope.topic === "app") {
    const event = envelope.event;
    if (event.type === "provider.openaiRateLimits.changed" && event.modelRef !== undefined) {
      const modelRef = scrubModel(event.modelRef, protect);
      return {
        ...envelope,
        event: { ...event, modelRef: modelRef?.startsWith("openai/") ? modelRef : "openai/[REDACTED]" },
      };
    }
    if (event.type === "update.available")
      return { ...envelope, event: { ...event, notes: scrub(event.notes) } };
    if (event.type === "update.changed")
      return {
        ...envelope,
        event: {
          ...event,
          snapshot: {
            ...event.snapshot,
            offer: event.snapshot.offer
              ? { ...event.snapshot.offer, notes: scrub(event.snapshot.offer.notes) }
              : null,
          },
        },
      };
    return envelope;
  }
  if (envelope.event.type === "closed" || envelope.event.type === "session.delegations.changed")
    return envelope;
  const event = envelope.event;
  // Counters and routing identities carry no user text.
  if (
    event.type === "index.progress" ||
    event.type === "index.volume" ||
    event.type === "terminal.output.changed"
  )
    return envelope;
  if (event.type === "git.status" || event.type === "git.status.checked") return envelope;
  if (event.type === "index.status")
    return {
      ...envelope,
      event: {
        ...event,
        status: {
          ...event.status,
          guard: publicGuard(event.status.guard, scrub),
        },
      },
    };
  if (event.type === "index.guard")
    return { ...envelope, event: { ...event, guard: publicGuard(event.guard, scrub) } };
  if (event.type === "index.document")
    return {
      ...envelope,
      event: {
        ...event,
        path: scrub(event.path),
        document: event.document ? { ...event.document, path: scrub(event.document.path) } : null,
      },
    };
  return {
    ...envelope,
    event:
      event.type === "opened"
        ? {
            type: event.type,
            workbench: {
              ...event.workbench,
              folder: scrub(event.workbench.folder),
              config: configuration(event.workbench.config),
              warnings: warnings(event.workbench.warnings),
            },
          }
        : { type: event.type, config: configuration(event.config), warnings: warnings(event.warnings) },
  };
}

interface EventTarget {
  isDestroyed(): boolean;
  send(channel: string, envelope: EventEnvelope): void;
}

export function createEventEmitter(
  target: () => EventTarget | undefined,
  scrub?: (text: string) => string,
  project?: (envelope: EventEnvelope) => EventEnvelope,
) {
  return (envelope: EventEnvelope): boolean => {
    const input = eventEnvelopeSchema.parse(envelope);
    const parsed = eventEnvelopeSchema.parse(
      project ? project(input) : scrub ? sanitizeEvent(input, scrub) : input,
    );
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
