// REQ-FUNC-3d74b52d REQ-FUNC-bc5072f7 REQ-DATA-4b201b44 REQ-FUNC-c3ab7fe5 REQ-REL-219254cd REQ-SEC-c828aa3b
// REQ-NFR-935d7356 REQ-DATA-c4be21a4 REQ-SEC-e7d03547 REQ-REL-d657bb2b
import { createHash, randomUUID } from "node:crypto";
import { appendFile, lstat, mkdir, open, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  buildDiagnosticBundle,
  CaptureRecorder,
  createSanitizer,
  type DiagnosticEvent,
  DiagnosticProjector,
  type LlmGateway,
  type Logger,
  observeGateway,
  type RunObservation,
  readWorkbenchHistory,
  runDiagnostic,
  zipDiagnosticBundle,
} from "@vera/core";
import {
  DIAGNOSTIC_CAPTURES_KEPT,
  DIAGNOSTIC_EXCERPT_CHARS,
  DIAGNOSTIC_EXCERPTS_MAX,
  type DiagnosticCapture,
  type DiagnosticCaptureStatus,
  type DiagnosticPreview,
  type DiagnosticRun,
  type DiagnosticStopReason,
  diagnosticCaptureSchema,
  type ProgramRunRecord,
  programRunIdSchema,
  programRunRecordSchema,
  type SessionEvent,
  veraError,
} from "@vera/shared";
import type Database from "better-sqlite3";
import { monotonicFactory } from "ulid";

/** The workbench an event or request belongs to: its folder decides, because copies share an id. */
export interface DiagnosticOwner {
  folder: string;
  workbenchId: string;
}

export interface DiagnosticsHubOptions {
  logger: Pick<Logger, "log">;
  now?: () => Date;
  /** Extended logging (Settings > Advanced), read at each event. */
  extended: () => boolean;
  /** Keep output of successful runs (Settings > Advanced), read when a run ends. */
  keepSuccessfulRuns: () => boolean;
  version: string;
  platform: string;
  /** Announces a capture change of a workbench (the `diagnostics.capture` app event). */
  changed: (workbenchId: string) => void;
  /** Stored secrets, replaced in exports. */
  secrets: () => Iterable<string>;
  /** Folders replaced by placeholders in exports. */
  home: string;
  userData: string;
  /** The daily application log folder. */
  logs: string;
  /** Timer seam for deadlines; returns a cancel function. */
  schedule?: (ms: number, run: () => void) => () => void;
  /** Timeline writer seam, for failing disks in tests. */
  append?: (path: string, text: string) => Promise<void>;
  maxBytes?: number;
  maxQueue?: number;
}

interface ActiveCapture {
  owner: DiagnosticOwner;
  state: DiagnosticCapture;
  folder: string;
  recorder: CaptureRecorder;
  cancel: () => void;
}

const key = (folder: string) => {
  const absolute = resolve(folder);
  return process.platform === "win32" ? absolute.toLowerCase() : absolute;
};
/** The folder key log lines carry, so copies of a workbench (which share its id) stay apart. */
const keys = new Map<string, string>();
export function workbenchKey(folder: string): string {
  const folderKey = key(folder);
  let hashed = keys.get(folderKey);
  if (!hashed) {
    hashed = createHash("sha256").update(folderKey).digest("hex").slice(0, 16);
    // Bounded: a session of the app opens a handful of workbenches, never thousands.
    if (keys.size > 256) keys.clear();
    keys.set(folderKey, hashed);
  }
  return hashed;
}
const BASELINE = new Set(["turn.started", "turn.ended", "turn.interrupted", "run.started", "run.ended"]);
/** Session events the baseline log needs: turn boundaries and errors. */
const BASELINE_SESSION = new Set<SessionEvent["type"]>([
  "turn.started",
  "turn.done",
  "session.interrupted",
  "error",
]);
const capturesFolder = (folder: string) => join(folder, ".vera", "diagnostics");

/**
 * Routes the diagnostic events of every open workbench: baseline lifecycle lines and, when Extended logging
 * is on, `diag.*` lines into the daily log; every event into the active capture of its own workbench, and
 * application-wide failures into every active capture with scope global. Event entry points return at once
 * and never throw; captures write through a bounded recorder.
 */
export class DiagnosticsHub {
  private readonly captures = new Map<string, ActiveCapture>();
  /** Folders whose capture is being created, so a second start cannot pass the checks meanwhile. */
  private readonly starting = new Set<string>();
  /** Captures being stopped, until their final state is written. */
  private readonly stopping = new Map<string, Promise<DiagnosticCaptureStatus | null>>();
  private readonly projectors = new Map<string, DiagnosticProjector>();
  private readonly ids = new Map<string, string>();
  private readonly now: () => Date;
  private readonly nextId = monotonicFactory();
  private readonly schedule: NonNullable<DiagnosticsHubOptions["schedule"]>;
  private closed = false;

  constructor(private readonly options: DiagnosticsHubOptions) {
    this.now = options.now ?? (() => new Date());
    this.schedule =
      options.schedule ??
      ((ms, run) => {
        // setTimeout holds at most 2^31-1 ms; a capture lasts four hours at most.
        const timer = setTimeout(run, Math.max(0, Math.min(ms, 2 ** 31 - 1)));
        timer.unref?.();
        return () => clearTimeout(timer);
      });
  }

  private projector(owner: DiagnosticOwner): DiagnosticProjector {
    const id = key(owner.folder);
    this.ids.set(id, owner.workbenchId);
    let projector = this.projectors.get(id);
    if (!projector) {
      projector = new DiagnosticProjector(() => this.now().getTime());
      this.projectors.set(id, projector);
    }
    return projector;
  }

  /** Writes the log lines of one workbench event and records it in that workbench's capture. */
  private dispatch(folderKey: string, event: DiagnosticEvent): void {
    try {
      const workbenchId = this.ids.get(folderKey);
      const { type, data, scope: _, ...ids } = event;
      const fields = { workbenchId, workbenchKey: workbenchKey(folderKey), ...ids, ...data };
      if (BASELINE.has(type)) {
        const failed =
          type === "turn.interrupted" ||
          (type === "run.ended" && typeof data?.error === "string" && data.end !== "stopped");
        this.options.logger.log(failed ? "warn" : "info", type, fields);
      } else if (
        type === "session.error" ||
        (type === "model.request.ended" && !["done", "cancelled", "aborted"].includes(String(data?.outcome)))
      )
        this.options.logger.log(
          "warn",
          type === "session.error" ? "session.error" : "model.request.failed",
          fields,
        );
      else if (this.extended()) this.options.logger.log("debug", `diag.${type}`, fields);
      this.captures.get(folderKey)?.recorder.push(event);
    } catch {
      /* diagnostics never affect the work they observe */
    }
  }

  private extended(): boolean {
    try {
      return this.options.extended();
    } catch {
      return false;
    }
  }

  /** A published session event of an open workbench (SessionHost.observeEvent). */
  sessionEvent(owner: DiagnosticOwner, sessionId: string, event: SessionEvent): void {
    try {
      // Without a capture or Extended logging only the baseline turn lines and errors are written, so
      // other events (tool results above all) are not even measured.
      if (!BASELINE_SESSION.has(event.type) && !this.captures.has(key(owner.folder)) && !this.extended())
        return;
      const projected = this.projector(owner).project(sessionId, event);
      if (projected) this.dispatch(key(owner.folder), projected);
    } catch {}
  }

  /** The workbench's model gateway, with one start and end event per request under a new request id. */
  gateway(owner: DiagnosticOwner, gateway: LlmGateway): LlmGateway {
    const projector = this.projector(owner);
    const folderKey = key(owner.folder);
    return observeGateway(gateway, (event) => {
      const turnId = event.sessionId ? projector.activeTurn(event.sessionId) : undefined;
      this.dispatch(folderKey, turnId ? { ...event, turnId } : event);
    });
  }

  /** A program or command run's start or end (ProgramRunner observe). */
  run(observation: RunObservation): void {
    try {
      this.dispatch(key(observation.workbench), runDiagnostic(observation));
    } catch {}
  }

  /** Whether a run of this workbench that exits with code 0 keeps its log: the setting, or an active capture. */
  keepRunLog(folder: string): boolean {
    if (this.captures.has(key(folder))) return true;
    try {
      return this.options.keepSuccessfulRuns();
    } catch {
      return true;
    }
  }

  /** A swallowed agent failure of a workbench, already scrubbed. */
  agentFailure(owner: DiagnosticOwner | undefined, message: string): void {
    this.options.logger.log("error", "agent.turn.failed", {
      ...(owner ? { workbenchId: owner.workbenchId, workbenchKey: workbenchKey(owner.folder) } : {}),
      message,
    });
    if (owner) this.dispatch(key(owner.folder), { type: "agent.failed", data: { chars: message.length } });
  }

  /**
   * An application-wide failure: an error line in the daily log and a global entry in every active capture.
   * `data` holds names and reasons only, never stack text.
   */
  global(
    message: string,
    type: string,
    data: Record<string, string | number | boolean | null> = {},
    level: "info" | "error" = "error",
  ): void {
    try {
      this.options.logger.log(level, message, data);
      for (const capture of this.captures.values()) capture.recorder.push({ type, scope: "global", data });
    } catch {}
  }

  // Capture lifecycle (Edit workbench > Advanced).

  private status(capture: DiagnosticCapture, active: boolean): DiagnosticCaptureStatus {
    const { format: _, ...rest } = capture;
    return { ...rest, active };
  }

  private async writeState(folder: string, state: DiagnosticCapture): Promise<void> {
    const path = join(folder, "capture.json");
    const temporary = `${path}.${randomUUID()}.tmp`;
    await writeFile(temporary, `${JSON.stringify(state, null, 2)}\n`);
    await rename(temporary, path);
  }

  private async latest(
    owner: DiagnosticOwner,
  ): Promise<{ folder: string; state: DiagnosticCapture } | undefined> {
    const root = capturesFolder(owner.folder);
    let names: string[];
    try {
      names = (await readdir(root))
        .filter((name) => /^[0-9A-HJKMNP-TV-Z]{26}$/.test(name))
        .sort()
        .reverse();
    } catch {
      return undefined;
    }
    for (const name of names) {
      const folder = join(root, name);
      try {
        const state = diagnosticCaptureSchema.parse(
          JSON.parse(await readFile(join(folder, "capture.json"), "utf8")),
        );
        if (state.workbenchId !== owner.workbenchId) continue;
        return { folder, state };
      } catch {}
    }
    return undefined;
  }

  private async find(owner: DiagnosticOwner, id: string) {
    const folder = join(capturesFolder(owner.folder), id);
    try {
      if ((await lstat(folder)).isSymbolicLink()) throw veraError("NOT_FOUND");
      const state = diagnosticCaptureSchema.parse(
        JSON.parse(await readFile(join(folder, "capture.json"), "utf8")),
      );
      if (state.workbenchId !== owner.workbenchId || state.id !== id) throw veraError("NOT_FOUND");
      return { folder, state };
    } catch {
      throw veraError("NOT_FOUND");
    }
  }

  /**
   * The active capture, or the latest stopped one. A capture still marked active on disk without a recorder
   * in this process was cut by a restart or a crash: it is closed as interrupted and incomplete first.
   */
  async captureStatus(owner: DiagnosticOwner): Promise<DiagnosticCaptureStatus | null> {
    await this.stopping.get(key(owner.folder))?.catch(() => {});
    const active = this.captures.get(key(owner.folder));
    if (active && active.owner.workbenchId === owner.workbenchId)
      return this.status(
        { ...active.state, counts: { ...active.recorder.counts }, incomplete: active.recorder.incomplete },
        true,
      );
    const found = await this.latest(owner);
    if (!found) return null;
    if (!found.state.stoppedAt) {
      const deadline = Date.parse(found.state.deadline);
      const stoppedAt = new Date(
        Math.min(this.now().getTime(), Number.isFinite(deadline) ? deadline : Infinity),
      );
      found.state = {
        ...found.state,
        stoppedAt: stoppedAt.toISOString(),
        stopReason: "interrupted",
        incomplete: true,
      };
      await this.writeState(found.folder, found.state).catch(() => {});
    }
    return this.status(found.state, false);
  }

  async start(owner: DiagnosticOwner & { readOnly?: boolean }, minutes: DiagnosticCapture["minutes"]) {
    if (this.closed || owner.readOnly) throw veraError("CONFLICT");
    const folderKey = key(owner.folder);
    if (this.captures.has(folderKey) || this.starting.has(folderKey) || this.stopping.has(folderKey))
      throw veraError("CONFLICT");
    this.starting.add(folderKey);
    try {
      return await this.create(owner, minutes);
    } finally {
      this.starting.delete(folderKey);
    }
  }

  private async create(owner: DiagnosticOwner, minutes: DiagnosticCapture["minutes"]) {
    const folderKey = key(owner.folder);
    // Close an interrupted predecessor before the new one becomes the latest.
    await this.captureStatus(owner);
    this.projector(owner);
    const started = this.now();
    const id = this.nextId(started.getTime());
    const root = capturesFolder(owner.folder);
    const folder = join(root, id);
    await mkdir(folder, { recursive: true });
    const state: DiagnosticCapture = {
      format: 1,
      id,
      workbenchId: owner.workbenchId,
      veraVersion: this.options.version,
      minutes,
      startedAt: started.toISOString(),
      deadline: new Date(started.getTime() + minutes * 60_000).toISOString(),
      incomplete: false,
      counts: { events: 0, global: 0, lost: 0, bytes: 0, writeErrors: 0 },
    };
    await this.writeState(folder, state);
    const timeline = join(folder, "timeline.jsonl");
    const append = this.options.append ?? ((path: string, text: string) => appendFile(path, text));
    const recorder = new CaptureRecorder({
      append: (text) => append(timeline, text),
      now: this.now,
      ...(this.options.maxBytes ? { maxBytes: this.options.maxBytes } : {}),
      ...(this.options.maxQueue ? { maxQueue: this.options.maxQueue } : {}),
      onLimit: () => void this.stop(owner, "limit").catch(() => {}),
    });
    const cancel = this.schedule(minutes * 60_000, () => void this.stop(owner, "expired").catch(() => {}));
    this.captures.set(folderKey, { owner, state, folder, recorder, cancel });
    recorder.push({ type: "capture.started", data: { minutes } });
    this.options.logger.log("info", "diagnostics.capture.started", {
      workbenchId: owner.workbenchId,
      captureId: id,
      minutes,
    });
    await this.prune(root, id);
    this.options.changed(owner.workbenchId);
    return this.status(state, true);
  }

  private async prune(root: string, keep: string): Promise<void> {
    try {
      const names = (await readdir(root))
        .filter((name) => /^[0-9A-HJKMNP-TV-Z]{26}$/.test(name))
        .sort()
        .reverse();
      for (const name of names.slice(DIAGNOSTIC_CAPTURES_KEPT))
        if (name !== keep) await rm(join(root, name), { recursive: true, force: true }).catch(() => {});
    } catch {}
  }

  async stop(
    owner: DiagnosticOwner,
    reason: DiagnosticStopReason = "user",
  ): Promise<DiagnosticCaptureStatus | null> {
    const folderKey = key(owner.folder);
    const pending = this.stopping.get(folderKey);
    if (pending) return pending;
    const active = this.captures.get(folderKey);
    if (!active || active.owner.workbenchId !== owner.workbenchId) return this.captureStatus(owner);
    const finished = this.finish(active, reason);
    this.stopping.set(folderKey, finished);
    try {
      return await finished;
    } finally {
      this.stopping.delete(folderKey);
    }
  }

  /** Ends a capture: its recorder is flushed and its final state written before it leaves `stopping`. */
  private async finish(
    active: ActiveCapture,
    reason: DiagnosticStopReason,
  ): Promise<DiagnosticCaptureStatus> {
    const { owner } = active;
    this.captures.delete(key(owner.folder));
    active.cancel();
    const { recorder } = active;
    recorder.push({ type: "capture.stopped", data: { reason } });
    recorder.close();
    await recorder.flush();
    const state: DiagnosticCapture = {
      ...active.state,
      stoppedAt: this.now().toISOString(),
      stopReason: recorder.stoppedAtLimit ? "limit" : reason,
      counts: { ...recorder.counts },
      incomplete: recorder.incomplete || reason === "interrupted",
    };
    try {
      await this.writeState(active.folder, state);
    } catch {
      state.counts.writeErrors++;
      state.incomplete = true;
    }
    this.options.logger.log(state.incomplete ? "warn" : "info", "diagnostics.capture.stopped", {
      workbenchId: owner.workbenchId,
      captureId: state.id,
      reason: state.stopReason ?? reason,
      events: state.counts.events,
      lost: state.counts.lost,
    });
    this.options.changed(owner.workbenchId);
    return this.status(state, false);
  }

  /** Stops every capture as the application quits. */
  async close(): Promise<void> {
    this.closed = true;
    await Promise.all(
      [...this.captures.values()].map((capture) => this.stop(capture.owner, "shutdown").catch(() => {})),
    );
  }

  /** Every active capture, for the sidebar marker. */
  activeCaptures(): { workbenchId: string; folder: string; deadline: string }[] {
    return [...this.captures.values()].map(({ owner, state }) => ({
      workbenchId: owner.workbenchId,
      folder: owner.folder,
      deadline: state.deadline,
    }));
  }

  /** Whether a workbench folder has an active capture. */
  active(folder: string): boolean {
    return this.captures.has(key(folder));
  }

  private async records(
    owner: DiagnosticOwner,
  ): Promise<{ records: ProgramRunRecord[]; unreadable: number }> {
    const folder = join(owner.folder, ".vera", "runs");
    let names: string[] = [];
    try {
      names = (await readdir(folder)).filter((name) => /^[0-9A-HJKMNP-TV-Z]{26}\.json$/.test(name));
    } catch {}
    const records: ProgramRunRecord[] = [];
    let unreadable = 0;
    for (const name of names) {
      try {
        records.push(programRunRecordSchema.parse(JSON.parse(await readFile(join(folder, name), "utf8"))));
      } catch {
        unreadable++;
      }
    }
    return { records, unreadable };
  }

  private async stopped(owner: DiagnosticOwner, captureId: string) {
    await this.stopping.get(key(owner.folder))?.catch(() => {});
    const found = await this.find(owner, captureId);
    if (!found.state.stoppedAt) {
      if (this.captures.has(key(owner.folder))) throw veraError("CONFLICT");
      await this.captureStatus(owner);
      return this.find(owner, captureId);
    }
    return found;
  }

  private sanitizer(owner: DiagnosticOwner) {
    return createSanitizer({
      secrets: this.options.secrets(),
      folders: [
        { path: owner.folder, name: "<workbench>" },
        { path: this.options.userData, name: "<userData>" },
        { path: this.options.home, name: "~" },
      ],
      windows: this.options.platform === "win32",
    });
  }

  private inCapture(run: ProgramRunRecord, state: DiagnosticCapture): boolean {
    return run.startedAt >= state.startedAt && run.startedAt <= (state.stoppedAt ?? state.startedAt);
  }

  /** The runs of a stopped capture's interval, newest first. */
  async runs(owner: DiagnosticOwner, captureId: string): Promise<DiagnosticRun[]> {
    const { state } = await this.stopped(owner, captureId);
    const sanitizer = this.sanitizer(owner);
    const { records } = await this.records(owner);
    return records
      .filter((run) => this.inCapture(run, state))
      .sort((a, b) => (a.id < b.id ? 1 : -1))
      .slice(0, DIAGNOSTIC_EXCERPTS_MAX)
      .map((run) => ({
        id: run.id,
        label: (run.command
          ? sanitizer.text(run.command.text).text
          : `${run.plugin ?? "?"}/${run.program ?? "?"}`
        ).slice(0, 160),
        startedAt: run.startedAt,
        end: run.end ?? "running",
        exitCode: run.exitCode ?? null,
      }));
  }

  /** The masked end of one run's output, as an export would carry it. */
  async preview(owner: DiagnosticOwner, captureId: string, runId: string): Promise<DiagnosticPreview> {
    const { state } = await this.stopped(owner, captureId);
    if (!programRunIdSchema.safeParse(runId).success) throw veraError("NOT_FOUND");
    const run = await readFile(join(owner.folder, ".vera", "runs", `${runId}.json`), "utf8")
      .then((text) => programRunRecordSchema.parse(JSON.parse(text)))
      .catch(() => undefined);
    if (!run?.end || run.id !== runId || !this.inCapture(run, state)) throw veraError("NOT_FOUND");
    return this.readExcerpt(owner, runId);
  }

  private async readExcerpt(owner: DiagnosticOwner, runId: string): Promise<DiagnosticPreview> {
    const path = join(owner.folder, ".vera", "runs", `${runId}.log`);
    let text = "";
    let longer = false;
    try {
      const info = await lstat(path);
      if (!info.isFile()) throw veraError("NOT_FOUND");
      const window = Math.min(info.size, DIAGNOSTIC_EXCERPT_CHARS * 4);
      const handle = await open(path, "r");
      try {
        const buffer = Buffer.alloc(window);
        await handle.read(buffer, 0, window, info.size - window);
        text = buffer.toString("utf8");
      } finally {
        await handle.close();
      }
      longer = info.size > window || text.length > DIAGNOSTIC_EXCERPT_CHARS;
      text = text.slice(-DIAGNOSTIC_EXCERPT_CHARS);
    } catch {
      throw veraError("NOT_FOUND");
    }
    const cleaned = this.sanitizer(owner).text(text);
    return {
      text: cleaned.text.slice(-(DIAGNOSTIC_EXCERPT_CHARS + 100)),
      truncated: longer,
      masked: cleaned.masked,
    };
  }

  /** The bundle of a stopped capture, as ZIP bytes, and the capture marked exported. */
  async exportBundle(
    owner: DiagnosticOwner & { db: Database.Database },
    captureId: string,
    excerptIds: readonly string[],
  ): Promise<{ bytes: Uint8Array; name: string; finish: () => Promise<void> }> {
    const { folder, state } = await this.stopped(owner, captureId);
    const stoppedAt = state.stoppedAt ?? this.now().toISOString();
    const timeline = await readFile(join(folder, "timeline.jsonl"), "utf8").catch(() => "");
    const { records, unreadable } = await this.records(owner);
    const eligible = new Set(
      records.filter((run) => run.end && this.inCapture(run, state)).map((run) => run.id),
    );
    const excerpts = [];
    for (const runId of new Set(excerptIds)) {
      if (!eligible.has(runId)) throw veraError("NOT_FOUND");
      excerpts.push({ runId, ...(await this.readExcerpt(owner, runId)) });
    }
    const appLog: string[] = [];
    const first = state.startedAt.slice(0, 10);
    const last = stoppedAt.slice(0, 10);
    try {
      for (const name of (await readdir(this.options.logs)).sort()) {
        const day = /^vera-(\d{4}-\d{2}-\d{2})\.log$/.exec(name)?.[1];
        if (!day || day < first || day > last) continue;
        appLog.push(...(await readFile(join(this.options.logs, name), "utf8")).split("\n").filter(Boolean));
      }
    } catch {}
    const exportedAt = this.now().toISOString();
    const { files } = buildDiagnosticBundle({
      capture: state,
      workbenchKey: workbenchKey(owner.folder),
      stoppedAt,
      timeline,
      history: readWorkbenchHistory(owner.db, state.startedAt, stoppedAt),
      runs: records,
      unreadableRuns: unreadable,
      appLog,
      excerpts,
      sanitizer: this.sanitizer(owner),
      platform: this.options.platform,
      exportedAt,
    });
    const name = `vera-diagnostics-${state.id}`;
    return {
      bytes: zipDiagnosticBundle(files, name),
      name: `${name}.zip`,
      finish: () => this.writeState(folder, { ...state, exportedAt }).catch(() => {}),
    };
  }
}
