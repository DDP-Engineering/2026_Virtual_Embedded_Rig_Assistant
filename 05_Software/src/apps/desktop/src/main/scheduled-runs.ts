import type { SessionService, WorkbenchOpenGuard } from "@vera/core";
import {
  type CustomRole,
  isBuiltinRole,
  type ScheduledTask,
  type VeraError,
  veraError,
  veraErrorSchema,
  type WorkbenchSnapshot,
} from "@vera/shared";
import type { SessionsHost } from "./sessions.js";
import type { RunEnd, TaskWorkbench } from "./task-scheduler.js";
import { sameWorkbench } from "./workbench-runtimes.js";

interface Lease {
  runtime: {
    workbench: { getSnapshot(): WorkbenchSnapshot };
    sessions: Pick<SessionsHost, "run">;
  };
  release(): Promise<void>;
}

interface Host {
  acquire(folder: string, guard: WorkbenchOpenGuard): Promise<Lease>;
  customRoles(): readonly Pick<CustomRole, "id">[];
  /** Runs after a session was archived, in the same operation. */
  archived(service: SessionService, workbench: WorkbenchSnapshot, sessionId: string): Promise<void>;
}

/** These two say what is wrong with the folder of the task. The general texts would not. */
const folderErrors: Partial<Record<VeraError["code"], string>> = {
  NOT_FOUND: "workbench.missing",
  DENIED: "workbench.readOnly",
};

export function folderError(error: unknown): unknown {
  const { data } = veraErrorSchema.safeParse(error);
  const messageKey = data && folderErrors[data.code];
  return messageKey && data.messageKey === `errors.${data.code}` ? { ...data, messageKey } : error;
}

/** Gives the workbench of a task through the leases that keep it open beside the window. */
export function taskWorkbenches(
  host: Host,
): (workbench: ScheduledTask["workbench"]) => Promise<TaskWorkbench> {
  /** The model and, where they still exist, the reasoning and the role of the task. */
  async function configuration(service: SessionService, id: string, task: ScheduledTask) {
    const { reasoning, role } = task;
    const { modelRef, options } = await service.reasoningOptions(id, task.modelRef);
    const defined = role && (isBuiltinRole(role) || host.customRoles().some((custom) => custom.id === role));
    return {
      modelRef,
      ...(reasoning && options.includes(reasoning) && { reasoning }),
      // Without the field the session takes the role of its workbench. Null would mean no role.
      ...(defined && { role }),
    };
  }

  return async (target) => {
    const verify = sameWorkbench(target);
    const lease = await host.acquire(target.folder, verify).catch((error) => {
      throw folderError(error);
    });
    const { sessions, workbench } = lease.runtime;
    const guard = () => verify(workbench.getSnapshot());

    async function turnEnd(id: string, turn: ReturnType<SessionService["waitIdle"]>): Promise<RunEnd> {
      try {
        const reason = (await turn)?.stopReason;
        if (reason === "end") return { result: "completed" };
        if (reason === "limit") return { result: "limit" };
        if (reason !== "error") return { result: "stopped" };
        const items = await sessions.run((service) => service.get(id).snapshot.items);
        const { code, messageKey, params } = items.findLast((item) => item.kind === "error") ?? {};
        return { result: "failed", error: veraErrorSchema.parse({ code, messageKey, params }) };
      } catch (error) {
        const { data } = veraErrorSchema.safeParse(error);
        // The user already deleted the session.
        if (data?.code === "NOT_FOUND") return { result: "stopped" };
        return { result: "failed", error: data ?? veraError("INTERNAL") };
      }
    }

    return {
      start: (task, title) =>
        sessions.run(
          async (service) => {
            const { id } = service.create(task.modelRef, task.mode);
            try {
              service.rename(id, title);
              await service.prepareEnvironment(id);
              await service.sendConfigured(id, task.prompt, await configuration(service, id, task));
            } catch (error) {
              await service.delete(id).catch(() => {});
              throw error;
            }
            // Not awaited: this operation would keep the user out of the workbench until the turn ends.
            return { sessionId: id, end: turnEnd(id, service.waitIdle(id)) };
          },
          { purpose: "ordinary" },
          guard,
        ),
      async archive(sessionIds) {
        for (const id of sessionIds)
          try {
            await sessions.run(async (service) => {
              if (service.browserSession(id).archived) return;
              const prompts = service.get(id).snapshot.items.filter(({ kind }) => kind === "user");
              if (prompts.length > 1) return;
              service.setArchived(id, true);
              await host.archived(service, workbench.getSnapshot(), id);
            });
          } catch {
            // The user deleted the session or works in it, so it stays as it is.
          }
      },
      release: () => lease.release(),
    };
  };
}
