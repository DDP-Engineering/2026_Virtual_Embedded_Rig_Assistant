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
import { roleDescription, roleName } from "./prompt-role-labels.js";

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
  const roles = resolvePromptRoles(config);
  const role: WorkbenchPromptRole = roles[0] ?? "none";
  const environment = resolveEnvironmentContext(config);
  const describe = (value: WorkbenchPromptRole) => roleDescription(t, value === "none" ? null : value);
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
