import {
  type PromptRole,
  promptRoleIds,
  resolveEnvironmentContext,
  resolvePromptRoles,
  type WorkbenchConfig,
  type WorkbenchPromptRole,
} from "@vera/shared";
import {
  type Dispatch,
  type ReactNode,
  type SetStateAction,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { api } from "../api/index.js";

const COPIED_FEEDBACK_MS = 2000;
/** Typing in WORKBENCH.md settles before the preview is built again. */
const PREVIEW_DELAY_MS = 300;

function defineTranslationKeys<const T extends readonly string[]>(keys: T): T {
  return keys;
}
/** Each role's name and description, in promptRoleIds order. */
const roleNameKeys = defineTranslationKeys([
  "projects.promptProfile.architect",
  "projects.promptProfile.electronics",
  "projects.promptProfile.procurement",
  "projects.promptProfile.simulation",
  "projects.promptProfile.hardware",
  "projects.promptProfile.embedded",
  "projects.promptProfile.developer",
  "projects.promptProfile.debugger",
  "projects.promptProfile.automation",
  "projects.promptProfile.tester",
  "projects.promptProfile.compliance",
  "projects.promptProfile.manufacturing",
  "projects.promptProfile.reviewer",
  "projects.promptProfile.writer",
]);
const roleDescriptionKeys = defineTranslationKeys([
  "projects.promptProfile.architectDescription",
  "projects.promptProfile.electronicsDescription",
  "projects.promptProfile.procurementDescription",
  "projects.promptProfile.simulationDescription",
  "projects.promptProfile.hardwareDescription",
  "projects.promptProfile.embeddedDescription",
  "projects.promptProfile.developerDescription",
  "projects.promptProfile.debuggerDescription",
  "projects.promptProfile.automationDescription",
  "projects.promptProfile.testerDescription",
  "projects.promptProfile.complianceDescription",
  "projects.promptProfile.manufacturingDescription",
  "projects.promptProfile.reviewerDescription",
  "projects.promptProfile.writerDescription",
]);
/** Each role's position in the key lists above. */
const roleIndex = {
  architect: 0,
  electronics: 1,
  procurement: 2,
  simulation: 3,
  hardware: 4,
  embedded: 5,
  developer: 6,
  debugger: 7,
  automation: 8,
  tester: 9,
  compliance: 10,
  manufacturing: 11,
  reviewer: 12,
  writer: 13,
} as const satisfies Record<PromptRole, number>;

/** A label followed by its switch, like Show Git status in Files; the description is the tooltip. */
function Switch({
  label,
  description,
  checked,
  disabled,
  change,
  data,
}: {
  label: string;
  description: string;
  checked: boolean;
  disabled: boolean;
  change?: (checked: boolean) => void;
  data: Record<`data-${string}`, string>;
}): ReactNode {
  return (
    <label className="prompt-profile-option" title={description}>
      {label}
      <input
        type="checkbox"
        role="switch"
        {...data}
        checked={checked}
        aria-checked={checked}
        disabled={disabled}
        onChange={(event) => change?.(event.currentTarget.checked)}
      />
    </label>
  );
}

/**
 * Core (always on), Environment context, then the Role drop-down of every built-in role plus No role, for new
 * sessions of the workbench, in one compact row, with the prompt the draft produces (REQ-UX-9d1fa801,
 * REQ-UX-81b7a8c8).
 */
export function WorkbenchPromptProfile({
  config,
  setConfig,
  instructions,
  workbenchId,
  disabled,
}: {
  config: WorkbenchConfig;
  setConfig: Dispatch<SetStateAction<WorkbenchConfig>>;
  instructions: string;
  /** The saved workbench whose host builds the preview; absent while a workbench is being created. */
  workbenchId?: string | undefined;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const heading = useId();
  const roles = resolvePromptRoles(config);
  const role: WorkbenchPromptRole = roles[0] ?? "none";
  const environment = resolveEnvironmentContext(config);
  const describe = (value: WorkbenchPromptRole) =>
    value === "none"
      ? t("projects.promptProfile.roleNoneDescription")
      : t(roleDescriptionKeys[roleIndex[value]]);
  return (
    <div className="prompt-profile">
      {/* The visible Prompt label names the group of Core, Environment context and Role. */}
      <fieldset className="prompt-profile-row" aria-labelledby={heading}>
        <span id={heading} className="prompt-profile-label">
          {t("projects.promptProfile.label")}
        </span>
        {/* Core is always part of the prompt: shown on and locked (REQ-UX-9d1fa801). */}
        <Switch
          label={t("projects.promptProfile.core")}
          description={t("projects.promptProfile.coreDescription")}
          checked
          disabled
          data={{ "data-prompt-core": "" }}
        />
        <Switch
          label={t("projects.promptProfile.environment")}
          description={t("projects.promptProfile.environmentDescription")}
          checked={environment}
          disabled={disabled}
          change={(environment_context) =>
            setConfig((current) => ({ ...current, agent: { ...current.agent, environment_context } }))
          }
          data={{ "data-environment-context": "" }}
        />
        {/* The label wraps its drop-down so the two stay together; each option's tooltip is its description. */}
        <label className="prompt-profile-option prompt-role" title={t("projects.promptProfile.note")}>
          {t("projects.promptProfile.role")}
          <select
            className="prompt-role-select"
            data-prompt-role-select
            value={role}
            title={describe(role)}
            disabled={disabled}
            onChange={(event) => {
              const prompt_role = event.currentTarget.value as WorkbenchPromptRole;
              setConfig((current) => ({ ...current, agent: { ...current.agent, prompt_role } }));
            }}
          >
            <option value="none" title={describe("none")}>
              {t("projects.promptProfile.roleNone")}
            </option>
            {promptRoleIds.map((id) => (
              <option key={id} value={id} title={describe(id)}>
                {t(roleNameKeys[roleIndex[id]])}
              </option>
            ))}
          </select>
        </label>
      </fieldset>
      {workbenchId && (
        <PromptPreview
          workbenchId={workbenchId}
          mode={config.agent.permission_mode}
          roles={roles}
          pinned={instructions}
          environment={environment}
        />
      )}
    </div>
  );
}

/** Read-only text of the system prompt the open workbench's host builds from the draft (REQ-UX-c705b5c0). */
function PromptPreview({
  workbenchId,
  mode,
  roles,
  pinned,
  environment,
}: {
  workbenchId: string;
  mode: WorkbenchConfig["agent"]["permission_mode"];
  roles: PromptRole[];
  pinned: string;
  environment: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<{ system: string } | { error: unknown }>();
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(copiedTimer.current), []);
  // A new array each render: the effect depends on its content.
  const roleKey = roles.join(",");
  useEffect(() => {
    if (!open) return;
    const draftRoles = roleKey ? (roleKey.split(",") as PromptRole[]) : [];
    let live = true;
    const timer = setTimeout(() => {
      api
        .invoke("workbench.prompt.preview", { workbenchId, mode, roles: draftRoles, pinned, environment })
        .then((preview) => live && setResult(preview))
        .catch((error: unknown) => live && setResult({ error }));
    }, PREVIEW_DELAY_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [open, workbenchId, mode, roleKey, pinned, environment]);
  const text = result && "system" in result ? result.system : undefined;
  return (
    <details
      className="prompt-preview"
      data-prompt-preview
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>{t("projects.promptProfile.preview")}</summary>
      {result === undefined ? (
        <p className="prompt-preview-status">{t("projects.promptProfile.previewLoading")}</p>
      ) : text === undefined ? (
        <p className="prompt-preview-status" role="alert" data-prompt-preview-unavailable>
          {t("projects.promptProfile.previewUnavailable")}
        </p>
      ) : (
        <>
          <div className="prompt-preview-actions">
            <button
              type="button"
              data-action="copy-prompt-preview"
              onClick={() => {
                api
                  .invoke("app.clipboard.write", { text })
                  .then(() => {
                    setCopied(true);
                    clearTimeout(copiedTimer.current);
                    copiedTimer.current = setTimeout(() => setCopied(false), COPIED_FEEDBACK_MS);
                  })
                  // The text stays selectable in the preview; the button keeps saying Copy.
                  .catch(() => setCopied(false));
              }}
            >
              {copied ? t("projects.promptProfile.copied") : t("projects.promptProfile.copy")}
            </button>
          </div>
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: the text scrolls, so the keyboard must reach it. */}
          <pre tabIndex={0}>{text}</pre>
        </>
      )}
    </details>
  );
}
