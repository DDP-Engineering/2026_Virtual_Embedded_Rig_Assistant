import {
  type CustomRole,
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
import { roleDefined, roleDescription, roleName, useCustomRoles } from "./prompt-role-labels.js";

const COPIED_FEEDBACK_MS = 2000;
const PREVIEW_DELAY_MS = 300;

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
  workbenchId?: string | undefined;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const heading = useId();
  const customRoles = useCustomRoles();
  const roles = resolvePromptRoles(config, customRoles);
  const configured = config.agent.prompt_role;
  const missing =
    configured && configured !== "none" && !roleDefined(configured, customRoles) ? configured : undefined;
  const role: WorkbenchPromptRole = missing ?? roles[0] ?? "none";
  const environment = resolveEnvironmentContext(config);
  const describe = (value: WorkbenchPromptRole) =>
    roleDescription(t, value === "none" ? null : value, customRoles);
  return (
    <div className="prompt-profile">
      <fieldset className="prompt-profile-row" aria-labelledby={heading}>
        <span id={heading} className="prompt-profile-label">
          {t("projects.promptProfile.label")}
        </span>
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
                {roleName(t, id)}
              </option>
            ))}
            {customRoles.map(({ id, name, description }) => (
              <option key={id} value={id} title={description}>
                {name}
              </option>
            ))}
            {missing && (
              <option value={missing} title={describe(missing)}>
                {roleName(t, missing, customRoles)}
              </option>
            )}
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

/**
 * The system prompt a session would get for the draft; `pinned` and `customRoles` default to the saved ones.
 * `blocked` names why the draft cannot be previewed yet and asks for nothing meanwhile.
 */
export function PromptPreview({
  workbenchId,
  mode,
  roles,
  pinned,
  environment,
  customRoles,
  blocked,
}: {
  workbenchId?: string | undefined;
  mode: WorkbenchConfig["agent"]["permission_mode"];
  roles: PromptRole[];
  pinned?: string | undefined;
  environment: boolean;
  customRoles?: readonly CustomRole[] | undefined;
  blocked?: string | undefined;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<{ system: string } | { error: unknown }>();
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(copiedTimer.current), []);
  const roleKey = roles.join(",");
  const customKey = customRoles ? JSON.stringify(customRoles) : undefined;
  useEffect(() => {
    if (!open || blocked) return;
    const draftRoles = roleKey ? (roleKey.split(",") as PromptRole[]) : [];
    const draftCustom = customKey === undefined ? undefined : (JSON.parse(customKey) as CustomRole[]);
    let live = true;
    const timer = setTimeout(() => {
      api
        .invoke("workbench.prompt.preview", {
          ...(workbenchId && { workbenchId }),
          mode,
          roles: draftRoles,
          environment,
          ...(pinned !== undefined && { pinned }),
          ...(draftCustom && { customRoles: draftCustom }),
        })
        .then((preview) => live && setResult(preview))
        .catch((error: unknown) => live && setResult({ error }));
    }, PREVIEW_DELAY_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [open, workbenchId, mode, roleKey, pinned, environment, customKey, blocked]);
  const text = result && "system" in result ? result.system : undefined;
  const noWorkbench =
    !workbenchId && result && "error" in result && (result.error as { code?: unknown })?.code === "NOT_FOUND";
  return (
    <details
      className="prompt-preview"
      data-prompt-preview
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>{t("projects.promptProfile.preview")}</summary>
      {blocked ? (
        <p className="prompt-preview-status" data-prompt-preview-blocked>
          {blocked}
        </p>
      ) : result === undefined ? (
        <p className="prompt-preview-status">{t("projects.promptProfile.previewLoading")}</p>
      ) : text === undefined ? (
        <p className="prompt-preview-status" role="alert" data-prompt-preview-unavailable>
          {noWorkbench
            ? t("projects.promptProfile.previewNoWorkbench")
            : t("projects.promptProfile.previewUnavailable")}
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
