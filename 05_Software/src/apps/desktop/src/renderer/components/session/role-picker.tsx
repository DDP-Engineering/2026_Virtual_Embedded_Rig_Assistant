import { type CustomRole, type PromptRole, promptRoleIds } from "@vera/shared";
import { UserRound } from "lucide-react";
import { useTranslation } from "react-i18next";
import { roleDescription, roleName } from "../prompt-role-labels.js";

/** The session's prompt role beside the model selector; `role` is the effective role, null for no role. */
export function RolePicker({
  role,
  customRoles,
  disabled,
  change,
}: {
  role: PromptRole | null;
  customRoles: readonly CustomRole[];
  disabled: boolean;
  change: (role: PromptRole | null) => void;
}) {
  const { t } = useTranslation();
  const description = roleDescription(t, role, customRoles);
  return (
    <label className="composer-role" title={description}>
      <span className="sr-only">{t("chat.role")}</span>
      <UserRound aria-hidden="true" />
      <select
        aria-label={t("chat.role")}
        data-role-picker
        disabled={disabled}
        value={role ?? ""}
        onChange={(event) => change((event.target.value || null) as PromptRole | null)}
      >
        <option value="">{t("projects.promptProfile.roleNone")}</option>
        {promptRoleIds.map((id) => (
          <option key={id} value={id}>
            {roleName(t, id)}
          </option>
        ))}
        {customRoles.map(({ id, name, description: tooltip }) => (
          <option key={id} value={id} title={tooltip}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}
