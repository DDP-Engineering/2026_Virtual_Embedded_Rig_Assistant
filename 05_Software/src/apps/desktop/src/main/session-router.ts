import type { SessionService, WorkbenchService } from "@vera/core";
import {
  type SessionSummary,
  sessionSubscriptionSchema,
  veraError,
  veraErrorSchema,
  type WorkbenchSnapshot,
} from "@vera/shared";
import type { InvokeSender } from "./ipc-router.js";
import type { RunPreparation, SessionsHost } from "./sessions.js";

type Database = ReturnType<WorkbenchService["getDatabase"]>;
type SubscriptionResult = Awaited<ReturnType<SessionsHost["subscription"]>>;

export interface RoutedRuntime {
  readonly workbench: Pick<WorkbenchService, "getSnapshot" | "getDatabase">;
  readonly sessions: Pick<
    SessionsHost,
    "run" | "subscription" | "holdsSubscription" | "authorized" | "activity"
  >;
}

export interface SessionRoute<R extends RoutedRuntime> {
  readonly runtime: R;
  readonly snapshot: WorkbenchSnapshot;
  readonly db: Database;
}

export interface RuntimeActivity {
  readonly snapshot: WorkbenchSnapshot;
  readonly foreground: boolean;
  readonly sessions: SessionSummary[];
}

const membership = new WeakMap<Database, { get(id: string): unknown }>();
export function holdsSession(db: Database, sessionId: string): boolean {
  if (!db.open) return false;
  let statement = membership.get(db);
  if (!statement) {
    statement = db.prepare("SELECT 1 FROM sessions WHERE id=?");
    membership.set(db, statement);
  }
  return statement.get(sessionId) !== undefined;
}

function opened<R extends RoutedRuntime>(runtime: R): SessionRoute<R> | undefined {
  try {
    const db = runtime.workbench.getDatabase();
    if (!db.open) return undefined;
    return { runtime, snapshot: runtime.workbench.getSnapshot(), db };
  } catch {
    return undefined;
  }
}

function failure(error: unknown): SubscriptionResult {
  const known = veraErrorSchema.safeParse(error);
  return { ok: false, error: known.success ? known.data : veraError("INTERNAL") };
}

export class SessionRouter<R extends RoutedRuntime> {
  constructor(private readonly runtimes: () => readonly R[]) {}
  private open(): SessionRoute<R>[] {
    return this.runtimes()
      .map((runtime) => opened(runtime))
      .filter((route) => route !== undefined);
  }
  session(sessionId: string, workbenchId?: string): SessionRoute<R> {
    const open = this.open();
    const holders = open.filter((route) => holdsSession(route.db, sessionId));
    if (workbenchId === undefined) {
      const owner = holders[0];
      if (!owner) throw veraError("NOT_FOUND");
      return owner;
    }
    const named = holders.find((route) => route.snapshot.config.id === workbenchId);
    if (named) return named;
    if (holders.length || (open.length && !open.some((route) => route.snapshot.config.id === workbenchId)))
      throw veraError("CONFLICT");
    throw veraError("NOT_FOUND");
  }
  workbench(workbenchId?: string): SessionRoute<R> {
    const open = this.open();
    if (!open.length) throw veraError("NOT_FOUND");
    if (workbenchId === undefined) {
      const foreground = this.runtimes()[0];
      const shown = open.find((route) => route.runtime === foreground);
      if (!shown) throw veraError("NOT_FOUND");
      return shown;
    }
    const named = open.find((route) => route.snapshot.config.id === workbenchId);
    if (!named) throw veraError("CONFLICT");
    return named;
  }
  verify(route: SessionRoute<R>): WorkbenchSnapshot {
    const now = opened(route.runtime);
    if (
      !now ||
      now.db !== route.db ||
      now.snapshot.config.id !== route.snapshot.config.id ||
      now.snapshot.folder !== route.snapshot.folder
    )
      throw veraError("CONFLICT");
    return now.snapshot;
  }
  run<T>(
    route: SessionRoute<R>,
    operation: (service: SessionService, owner: WorkbenchSnapshot) => T | Promise<T>,
    preparation: RunPreparation = {},
  ): Promise<T> {
    let owner = route.snapshot;
    return route.runtime.sessions.run(
      (service) => operation(service, owner),
      preparation,
      () => {
        owner = this.verify(route);
      },
    );
  }
  async inSession<T>(
    sessionId: string,
    operation: (service: SessionService, owner: WorkbenchSnapshot) => T | Promise<T>,
    preparation: RunPreparation = {},
    workbenchId?: string,
  ): Promise<T> {
    return this.run(this.session(sessionId, workbenchId), operation, preparation);
  }
  async inWorkbench<T>(
    workbenchId: string | undefined,
    operation: (service: SessionService, owner: WorkbenchSnapshot) => T | Promise<T>,
    preparation: RunPreparation = {},
  ): Promise<T> {
    return this.run(this.workbench(workbenchId), operation, preparation);
  }
  async subscription(event: InvokeSender, action: unknown, raw: unknown): Promise<SubscriptionResult> {
    const runtimes = this.runtimes();
    const foreground = runtimes[0];
    if (!foreground?.sessions.authorized(event)) return { ok: false, error: veraError("DENIED") };
    if (action !== "subscribe") {
      const results = await Promise.all(
        runtimes.map((runtime) => runtime.sessions.subscription(event, action, raw)),
      );
      return results.find((result) => !result.ok) ?? results[0] ?? failure(veraError("INTERNAL"));
    }
    const parsed = sessionSubscriptionSchema.safeParse(raw);
    if (!parsed.success) return foreground.sessions.subscription(event, action, raw);
    try {
      const { subscriptionId, sessionId } = parsed.data;
      if (runtimes.some((runtime) => runtime.sessions.holdsSubscription(subscriptionId)))
        throw veraError("CONFLICT");
      const route = this.session(sessionId);
      return await route.runtime.sessions.subscription(event, action, raw, () => {
        this.verify(route);
      });
    } catch (error) {
      return failure(error);
    }
  }
  async activity(): Promise<RuntimeActivity[]> {
    const foreground = this.runtimes()[0];
    return Promise.all(
      this.open().map(async (route) => {
        let sessions: SessionSummary[] = [];
        try {
          sessions = await route.runtime.sessions.activity();
        } catch {}
        return { snapshot: route.snapshot, foreground: route.runtime === foreground, sessions };
      }),
    );
  }
}
