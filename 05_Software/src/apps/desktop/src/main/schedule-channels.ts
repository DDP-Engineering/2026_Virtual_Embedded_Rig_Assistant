import type { ScheduledTaskStore } from "@vera/core";
import {
  dueTime,
  irreversibleRules,
  nextTime,
  type PluginInstalled,
  resolvePromptRoles,
  type ScheduledTask,
  type Settings,
  veraError,
  type WorkbenchConfig,
} from "@vera/shared";
import type { ChannelHandlers } from "./ipc-router.js";
import { folderError } from "./scheduled-runs.js";
import type { TaskScheduler } from "./task-scheduler.js";

type ScheduleChannel = Extract<keyof ChannelHandlers, `schedule.${string}`>;

/** A due time that still waits for its run counts as the next one. */
function upcoming({ enabled, when, handledUntil }: ScheduledTask, now: Date): string | null {
  const next = enabled ? (dueTime(when, new Date(handledUntil), now) ?? nextTime(when, now)) : undefined;
  return next?.toISOString() ?? null;
}

/** The IPC handlers of the Scheduled tasks page. */
export function scheduleChannels(host: {
  store: Pick<ScheduledTaskStore, "list" | "save" | "delete">;
  scheduler: Pick<TaskScheduler, "check" | "runNow">;
  now: () => Date;
  settings: () => Pick<Settings, "customRoles" | "defaultModel">;
  configuration: (folder: string) => Promise<WorkbenchConfig>;
  plugins: (folder: string) => Promise<PluginInstalled[]>;
  reasoning: (modelRef: string) => Promise<string[]>;
}): Pick<ChannelHandlers, ScheduleChannel> {
  return {
    "schedule.list": async () => {
      const now = host.now();
      return (await host.store.list()).map((task) => ({ ...task, next: upcoming(task, now) }));
    },
    "schedule.save": async ({ acknowledged, ...input }) => {
      if (input.mode === "bypass" && !acknowledged) throw veraError("DENIED");
      const task = await host.store.save(input);
      host.scheduler.check();
      return task;
    },
    "schedule.delete": async ({ id }) => {
      await host.store.delete(id);
      return {};
    },
    "schedule.run": async ({ id }) => {
      await host.scheduler.runNow(id);
      return {};
    },
    // Without a model that can be used there is no level to choose, and the task can still be edited.
    "schedule.reasoning": ({ modelRef }) => host.reasoning(modelRef).catch(() => []),
    "schedule.workbench": async ({ folder, workbenchId }) => {
      const config = await host
        .configuration(folder)
        .then((found) => {
          if (found.id !== workbenchId) throw veraError("NOT_FOUND");
          return found;
        })
        .catch((error) => {
          throw folderError(error);
        });
      const { customRoles, defaultModel } = host.settings();
      const { model, permission_mode: mode } = config.agent;
      return {
        role: resolvePromptRoles(config, customRoles)[0] ?? null,
        modelRef: model ?? defaultModel ?? null,
        mode,
        irreversible: irreversibleRules(await host.plugins(folder), config.plugins.enabled),
      };
    },
  };
}
