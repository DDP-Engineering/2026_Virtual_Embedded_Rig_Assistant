import { type PromptRole, promptRoleIds } from "@vera/shared";
import { UserRound } from "lucide-react";
import { useTranslation } from "react-i18next";
import { roleDescription, roleName } from "../prompt-role-labels.js";

/** The session's prompt role beside the model selector; `role` is the effective role, null for no role. */
export function RolePicker({
  role,
  disabled,
  change,
}: {
  role: PromptRole | null;
  disabled: boolean;
  change: (role: PromptRole | null) => void;
}) {
  const { t } = useTranslation();
  const description = roleDescription(t, role);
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
      </select>
    </label>
  );
}
