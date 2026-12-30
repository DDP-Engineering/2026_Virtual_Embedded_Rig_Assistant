import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  type IrreversibleRule,
  nextTime,
  type PermissionMode,
  type PromptRole,
  type RecentWorkbenchState,
  type ScheduledTask,
  type ScheduledTaskInput,
  scheduledTaskInputSchema,
  scheduledTaskLimits,
} from "@vera/shared";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../api/index.js";
import { formatMoment } from "../lib/schedule-format.js";
import { ErrorMessage } from "./error-message.js";
import { modelName, useModelCatalog } from "./model-catalog.js";
import { ModelSelect } from "./model-select.js";
import { BypassWarning, PermissionPicker } from "./permission-picker.js";
import { roleDefined, roleName, useCustomRoles } from "./prompt-role-labels.js";
import { type OpenSession, type SessionNeeds, TaskRunResult } from "./scheduled-task-run.js";
import {
  draftWhen,
  newWhenDraft,
  storedWhenDraft,
  type WhenDraft,
  WhenFields,
} from "./scheduled-task-when.js";
import { useReasoningNames } from "./session/reasoning-picker.js";
import { RoleOptions } from "./session/role-picker.js";
import { SettingsPageHeader, useSettingsDraft } from "./settings-page-header.js";

type Workbench = ScheduledTask["workbench"];
type Draft = WhenDraft & {
  name: string;
  workbench: Workbench | null;
  prompt: string;
  modelRef: string | null;
  reasoning: ScheduledTask["reasoning"];
  role: PromptRole | null;
  /** Null for a new task until the user chooses one: it follows the workbench. */
  mode: PermissionMode | null;
  runMissed: boolean;
};

const newDraft = (workbench: Workbench | null): Draft => ({
  ...newWhenDraft(),
  name: "",
  workbench,
  prompt: "",
  modelRef: null,
  reasoning: null,
  role: null,
  mode: null,
  runMissed: true,
});

function storedDraft(defaults: Draft, task: ScheduledTask): Draft {
  const { name, workbench, prompt, modelRef, reasoning, role, mode, runMissed, when } = task;
  return {
    ...defaults,
    ...storedWhenDraft(when),
    name,
    workbench,
    prompt,
    modelRef,
    reasoning,
    role,
    mode,
    runMissed,
  };
}

/** A folder can hold another workbench than before, so both name one. */
const workbenchKey = ({ folder, id }: Workbench) => `${id} ${folder}`;
const valuesQuery = (workbench: Workbench | null) => ({
  queryKey: ["schedule.workbench", workbench?.folder, workbench?.id],
  queryFn: () =>
    api.invoke("schedule.workbench", {
      folder: workbench?.folder ?? "",
      workbenchId: workbench?.id ?? "",
    }),
  staleTime: 0,
});

/** Creates a task, or edits the stored `task` and shows its last runs. */
export function ScheduledTaskEditor({
  task,
  workbenches,
  activeFolder,
  save,
  close,
  needs,
  openSession,
  dirtyChanged,
}: {
  task: ScheduledTask | undefined;
  workbenches: readonly RecentWorkbenchState[];
  activeFolder: string | undefined;
  save: (input: ScheduledTaskInput) => Promise<void>;
  close: () => void;
  needs: SessionNeeds;
  openSession: OpenSession;
  dirtyChanged: (dirty: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const client = useQueryClient();
  const customRoles = useCustomRoles();
  const reasoningNames = useReasoningNames();
  const catalog = useModelCatalog();
  const id = useId();
  const offered = workbenches
    .filter(({ missing }) => !missing)
    .map(({ folder, id, name }): Workbench => ({ folder, id, name }));
  const [defaults] = useState(() =>
    newDraft(offered.find(({ folder }) => folder === activeFolder) ?? offered[0] ?? null),
  );
  const { draft, set } = useSettingsDraft(task ? storedDraft(defaults, task) : defaults, dirtyChanged);
  const { workbench, modelRef } = draft;
  const chosenKey = workbench ? workbenchKey(workbench) : "";
  const choices =
    workbench && !offered.some((other) => workbenchKey(other) === chosenKey)
      ? [workbench, ...offered]
      : offered;

  const values = useQuery({ ...valuesQuery(workbench), enabled: !!workbench });
  const proposedMode = values.data && values.data.mode !== "bypass" ? values.data.mode : "ask";
  const mode = draft.mode ?? proposedMode;
  // The provider of the model can be slow, so nothing else waits for the levels.
  const model = modelRef ?? values.data?.modelRef ?? null;
  const levels = useQuery({
    queryKey: ["schedule.reasoning", model],
    queryFn: () => api.invoke("schedule.reasoning", { modelRef: model ?? "" }),
    enabled: !!model,
    staleTime: 0,
  });
  const reasoning = levels.data ?? [];
  const fromWorkbench = (value: string | null | undefined) =>
    value ? t("schedule.workbenchValue", { value }) : t("schedule.workbenchDefault");
  const workbenchRole =
    values.data &&
    (values.data.role ? roleName(t, values.data.role, customRoles) : t("projects.promptProfile.roleNone"));

  const [attempts, setAttempts] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>();
  /** What Save would store at this moment, and the fields that keep it from being stored. */
  function check() {
    const now = new Date();
    const when = draftWhen(draft, task?.when, now);
    const { data, error } = scheduledTaskInputSchema.safeParse({
      ...(task && { id: task.id }),
      name: draft.name,
      enabled: true,
      workbench,
      prompt: draft.prompt,
      modelRef,
      reasoning: draft.reasoning,
      role: draft.role,
      mode,
      when,
      runMissed: draft.runMissed,
    });
    const issues = new Set<unknown>(
      error?.issues.map(({ path }) => (path[0] === "when" ? path[1] : path[0])),
    );
    const ahead = !!data && !!nextTime(when, now);
    // A finished one-time task is off. Its user gives it a time ahead to have it run again.
    const finished = !!task && !task.enabled && !nextTime(task.when, now);
    const enabled = !task || task.enabled || (finished && ahead);
    // A stored time that has just passed is left to the scheduler.
    const newTime = JSON.stringify(data?.when) !== JSON.stringify(task?.when);
    const passed = !!data && enabled && newTime && !ahead;
    if (passed) issues.add("date").add("time");
    return { input: data && !passed ? { ...data, enabled } : undefined, issues, passed };
  }
  const { issues, passed } = check();
  const marked = (field: string) =>
    attempts > 0 && issues.has(field) ? { "aria-invalid": true as const } : {};

  const form = useRef<HTMLFormElement>(null);
  const nameField = useRef<HTMLInputElement>(null);
  const workbenchField = useRef<HTMLSelectElement>(null);
  useEffect(() => nameField.current?.focus(), []);
  useEffect(() => {
    if (attempts) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [attempts]);
  async function submit() {
    if (saving) return;
    setError(undefined);
    const { input } = check();
    if (!input) {
      setAttempts((count) => count + 1);
      return;
    }
    setSaving(true);
    try {
      await save(input);
      close();
    } catch (failure) {
      setError(failure);
      setSaving(false);
    }
  }

  /** Another workbench for a task in Bypass, with the commands that the user confirms for it. */
  const [move, setMove] = useState<{ workbench: Workbench; irreversible: IrreversibleRule[] | undefined }>();
  const [moving, setMoving] = useState(false);
  const irreversibleOf = (target: Workbench | null) =>
    client.fetchQuery(valuesQuery(target)).then(({ irreversible }) => irreversible);
  async function chooseWorkbench(key: string) {
    const target = choices.find((choice) => workbenchKey(choice) === key);
    if (!target) return;
    if (mode !== "bypass") {
      set({ workbench: target });
      return;
    }
    setMoving(true);
    const irreversible = await irreversibleOf(target).catch(() => undefined);
    setMoving(false);
    setMove({ workbench: target, irreversible });
  }

  return (
    <section className="surface schedule-page" data-task-editor={task?.id ?? "new"}>
      <SettingsPageHeader
        title={task ? task.name : t("schedule.new")}
        i18n={task ? undefined : "schedule.new"}
        dirty
        valid={!!draft.mode || !workbench || !values.isPending}
        saving={saving}
        onCancel={close}
        onSave={() => void submit()}
      />
      <form
        ref={form}
        className="task-editor"
        aria-label={task ? task.name : t("schedule.new")}
        onSubmit={(event) => event.preventDefault()}
      >
        <div className="task-field-row">
          <div className="task-field">
            <label htmlFor={`${id}-name`}>{t("schedule.name")}</label>
            <input
              ref={nameField}
              id={`${id}-name`}
              data-task-field="name"
              value={draft.name}
              maxLength={scheduledTaskLimits.name}
              readOnly={saving}
              {...marked("name")}
              onChange={(event) => set({ name: event.target.value })}
            />
          </div>
          <div className="task-field">
            <label htmlFor={`${id}-workbench`}>{t("schedule.workbench")}</label>
            <select
              ref={workbenchField}
              id={`${id}-workbench`}
              data-task-field="workbench"
              value={chosenKey}
              title={workbench?.folder}
              disabled={saving || moving}
              {...marked("workbench")}
              onChange={(event) => void chooseWorkbench(event.target.value)}
            >
              {!workbench && <option value="" />}
              {choices.map((choice) => {
                const { folder, name } = choice;
                const key = workbenchKey(choice);
                const shared = choices.some((other) => other.name === name && other.folder !== folder);
                const label = shared ? `${name} (${folder})` : name;
                return (
                  <option key={key} value={key} title={folder}>
                    {key === chosenKey && values.isError
                      ? t("chat.modelUnavailable", { model: label })
                      : label}
                  </option>
                );
              })}
            </select>
            {workbench && values.isError && <ErrorMessage error={values.error} />}
          </div>
        </div>
        <div className="task-field">
          <label htmlFor={`${id}-prompt`}>{t("schedule.prompt")}</label>
          <textarea
            id={`${id}-prompt`}
            data-task-field="prompt"
            rows={8}
            value={draft.prompt}
            maxLength={scheduledTaskLimits.prompt}
            readOnly={saving}
            {...marked("prompt")}
            onChange={(event) => set({ prompt: event.target.value })}
          />
        </div>
        <WhenFields draft={draft} set={set} disabled={saving} marked={marked} />
        <div className="task-field-row">
          <div className="task-field">
            <label htmlFor={`${id}-role`}>{t("chat.role")}</label>
            <select
              id={`${id}-role`}
              data-task-field="role"
              value={draft.role ?? ""}
              disabled={saving}
              onChange={(event) => set({ role: (event.target.value || null) as PromptRole | null })}
            >
              <option value="">{fromWorkbench(workbenchRole)}</option>
              <RoleOptions
                customRoles={customRoles}
                missing={roleDefined(draft.role, customRoles) ? null : draft.role}
              />
            </select>
          </div>
          <div className="task-field">
            <label htmlFor={`${id}-model`}>{t("chat.model")}</label>
            <ModelSelect
              id={`${id}-model`}
              value={modelRef}
              disabled={saving}
              defaultLabel={fromWorkbench(
                values.data?.modelRef && modelName(values.data.modelRef, catalog.models),
              )}
              // The levels belong to the model.
              change={(next) => set({ modelRef: next, reasoning: null })}
            />
          </div>
          {(reasoning.length > 0 || draft.reasoning) && (
            <div className="task-field">
              <label htmlFor={`${id}-reasoning`}>{t("chat.reasoningLevel")}</label>
              <select
                id={`${id}-reasoning`}
                data-task-field="reasoning"
                value={draft.reasoning ?? ""}
                disabled={saving}
                onChange={(event) =>
                  set({ reasoning: (event.target.value || null) as ScheduledTask["reasoning"] })
                }
              >
                <option value="">{t("chat.reasoningDefault")}</option>
                {[...new Set([...reasoning, ...(draft.reasoning ? [draft.reasoning] : [])])].map((level) => (
                  <option key={level} value={level}>
                    {reasoningNames[level] ?? level}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="task-field">
            <PermissionPicker
              // Another workbench drops a question about Bypass that has not appeared yet.
              key={chosenKey}
              mode={mode}
              label={t("approval.mode")}
              disabled={saving}
              rules={() => irreversibleOf(workbench)}
              change={(next) => set({ mode: next })}
            />
          </div>
        </div>
        <label className="task-switch">
          {t("schedule.runMissed")}
          <input
            type="checkbox"
            role="switch"
            data-task-field="runMissed"
            checked={draft.runMissed}
            aria-checked={draft.runMissed}
            disabled={saving}
            onChange={(event) => set({ runMissed: event.target.checked })}
          />
        </label>
        {attempts > 0 && issues.size > 0 && (
          <p className="error" role="alert">
            {passed ? t("schedule.timePassed") : t("schedule.invalid")}
          </p>
        )}
        {error !== undefined && <ErrorMessage error={error} />}
      </form>
      {task && task.runs.length > 0 && (
        <section className="task-runs" data-task-runs aria-labelledby={`${id}-runs`}>
          <h3 id={`${id}-runs`}>{t("schedule.lastRuns")}</h3>
          <ul>
            {task.runs.toReversed().map((run) => (
              <li key={run.id} data-run={run.id}>
                <time dateTime={run.startedAt}>{formatMoment(run.startedAt, i18n.language)}</time>
                <span className="muted">
                  {
                    {
                      time: t("schedule.reason.time"),
                      missed: t("schedule.reason.missed"),
                      manual: t("schedule.reason.manual"),
                    }[run.reason]
                  }
                </span>
                <div>
                  <TaskRunResult
                    run={run}
                    needs={needs}
                    workbench={task.workbench}
                    openSession={openSession}
                  />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {move && (
        <BypassWarning
          opener={workbenchField}
          irreversible={move.irreversible}
          cancel={() => setMove(undefined)}
          confirm={() => {
            set({ workbench: move.workbench });
            setMove(undefined);
          }}
        />
      )}
    </section>
  );
}
