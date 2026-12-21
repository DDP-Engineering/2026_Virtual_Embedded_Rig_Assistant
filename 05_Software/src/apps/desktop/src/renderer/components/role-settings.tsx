import {
  type BuiltinPromptRole,
  builtinRoleIdentities,
  builtinRoleInstructions,
  type CustomRole,
  type CustomRoleId,
  customRoleLimits,
  customRoleSchema,
  customRolesSchema,
  isBuiltinRole,
  type PromptRole,
  promptRoleIds,
  type SettingsPatch,
} from "@vera/shared";
import { Lock } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useConfirmation } from "./confirmation-dialog.js";
import { roleDescription, roleName } from "./prompt-role-labels.js";
import { PromptPreview } from "./workbench-prompt-profile.js";

type Draft = {
  id?: CustomRoleId;
  name: string;
  description: string;
  identity: string;
  base: BuiltinPromptRole | "";
  instructions: string;
};
type Field = "name" | "description" | "identity" | "instructions";
const fields: readonly Field[] = ["name", "description", "identity", "instructions"];
const noRoles: readonly CustomRole[] = [];
const defaultRole: PromptRole = "electronics";

/** The id part a name gives: lowercase ASCII words joined by hyphens, "role" when nothing is left. */
function slug(name: string): string {
  const words = name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
  return words || "role";
}
function uniqueId(name: string, taken: readonly CustomRole[]): CustomRoleId {
  const ids = new Set(taken.map((role) => role.id));
  const base = slug(name);
  let id: CustomRoleId = `custom.${base}`;
  for (let n = 2; ids.has(id); n++) id = `custom.${base}-${n}`;
  return id;
}
const draftOf = (role: CustomRole): Draft => ({
  id: role.id,
  name: role.name,
  description: role.description,
  identity: role.identity,
  base: role.base ?? "",
  instructions: role.instructions.join("\n"),
});
function roleOf(draft: Draft, others: readonly CustomRole[]): CustomRole {
  const instructions = draft.instructions
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return {
    id: draft.id ?? uniqueId(draft.name, others),
    name: draft.name.trim(),
    description: draft.description.trim(),
    identity: draft.identity.trim(),
    instructions,
    ...(draft.base && { base: draft.base }),
  };
}

/**
 * Settings → Roles: one Role drop-down, the selected role's fields read-only, and Clone, Edit and Delete.
 * Built-in roles can only be cloned; the user's own roles can also be edited, renamed and deleted.
 */
export function RoleSettings({
  customRoles = noRoles,
  saving,
  update,
  dirtyChanged,
}: {
  customRoles: readonly CustomRole[] | undefined;
  saving: boolean;
  update: (patch: SettingsPatch) => Promise<boolean>;
  dirtyChanged?: ((dirty: boolean) => void) | undefined;
}) {
  const { t } = useTranslation();
  const { confirm, confirmation } = useConfirmation();
  const id = useId();
  const [chosen, setChosen] = useState<PromptRole>(defaultRole);
  const [editing, setEditing] = useState<{ initial: Draft; draft: Draft }>();
  const [attempted, setAttempted] = useState(false);
  /** The control that takes focus once it is enabled: the name field when editing starts, else the drop-down. */
  const [focusTarget, setFocusTarget] = useState<"name" | "select">();
  const nameField = useRef<HTMLInputElement>(null);
  const selectField = useRef<HTMLSelectElement>(null);
  const custom = customRoles.find((role) => role.id === chosen);
  const selected: PromptRole = isBuiltinRole(chosen) || custom ? chosen : defaultRole;
  const builtin = isBuiltinRole(selected) ? selected : undefined;
  const selectedName = builtin ? roleName(t, builtin) : (custom?.name ?? "");
  const full = customRoles.length >= customRoleLimits.roles;
  const dirty = !!editing && JSON.stringify(editing.initial) !== JSON.stringify(editing.draft);
  useEffect(() => dirtyChanged?.(dirty), [dirty, dirtyChanged]);
  useEffect(() => () => dirtyChanged?.(false), [dirtyChanged]);
  useEffect(() => {
    const target =
      focusTarget === "name" ? nameField.current : focusTarget === "select" ? selectField.current : null;
    if (!target || target.disabled || ("readOnly" in target && target.readOnly)) return;
    target.focus();
    setFocusTarget(undefined);
  });

  const shown: Draft = editing
    ? editing.draft
    : builtin
      ? {
          name: roleName(t, builtin),
          description: roleDescription(t, builtin),
          identity: builtinRoleIdentities[builtin],
          base: "",
          instructions: builtinRoleInstructions[builtin].join("\n"),
        }
      : draftOf(custom as CustomRole);
  const others = editing ? customRoles.filter((role) => role.id !== editing.initial.id) : customRoles;
  const draftRole = editing ? roleOf(editing.draft, others) : undefined;
  const checked = draftRole ? customRoleSchema.safeParse(draftRole) : undefined;
  const invalid = new Set<Field>(
    checked && !checked.success
      ? checked.error.issues.flatMap((issue) => fields.filter((field) => field === issue.path[0]))
      : [],
  );
  const valid =
    !!draftRole && !!checked?.success && customRolesSchema.safeParse([...others, draftRole]).success;

  const open = (draft: Draft) => {
    setAttempted(false);
    setEditing({ initial: draft, draft });
    setFocusTarget("name");
  };
  const close = () => {
    setEditing(undefined);
    setFocusTarget("select");
  };
  const clone = () =>
    open({
      name: t("settings.rolesCopyName", { name: shown.name }).slice(0, customRoleLimits.name),
      description: shown.description.slice(0, customRoleLimits.description),
      identity: shown.identity,
      base: builtin ?? shown.base,
      instructions: shown.instructions,
    });
  const remove = async (role: CustomRole) => {
    const accepted = await confirm({
      title: t("settings.rolesDeleteTitle", { name: role.name }),
      message: t("settings.rolesDeleteMessage"),
      accept: t("settings.rolesDelete"),
    });
    if (!accepted) return;
    if (await update({ customRoles: customRoles.filter((item) => item.id !== role.id) }))
      setChosen(defaultRole);
    setFocusTarget("select");
  };
  const save = async () => {
    setAttempted(true);
    if (!editing || !draftRole || !valid) return;
    const exists = customRoles.some((item) => item.id === draftRole.id);
    const next = exists
      ? customRoles.map((item) => (item.id === draftRole.id ? draftRole : item))
      : [...customRoles, draftRole];
    if (!(await update({ customRoles: next }))) return;
    setChosen(draftRole.id);
    close();
  };
  const set = (patch: Partial<Draft>) =>
    editing && setEditing({ ...editing, draft: { ...editing.draft, ...patch } });
  const readOnly = !editing || saving;
  const invalidProps = (field: Field) => (attempted && invalid.has(field) ? { "aria-invalid": true } : {});

  return (
    <section className="surface role-settings" data-settings-section="roles">
      <header className="workbench-actions settings-page-header">
        <h2 data-i18n="settings.roles">{t("settings.roles")}</h2>
      </header>
      <p className="role-settings-intro">{t("settings.rolesIntro")}</p>
      <div className="role-picker-row">
        <label htmlFor={`${id}-role`}>{t("settings.rolesSelect")}</label>
        <select
          ref={selectField}
          id={`${id}-role`}
          data-role-select
          value={selected}
          disabled={saving || !!editing}
          onChange={(event) => setChosen(event.target.value as PromptRole)}
        >
          <optgroup label={t("settings.rolesBuiltin")}>
            {promptRoleIds.map((role) => (
              <option key={role} value={role}>
                {roleName(t, role)}
              </option>
            ))}
          </optgroup>
          {customRoles.length > 0 && (
            <optgroup label={t("settings.rolesCustom")}>
              {customRoles.map((role) => (
                <option key={role.id} value={role.id}>
                  {role.name}
                </option>
              ))}
            </optgroup>
          )}
        </select>
        <button
          type="button"
          data-action="clone-role"
          aria-label={t("settings.rolesCloneNamed", { name: selectedName })}
          title={full ? t("settings.rolesLimit") : undefined}
          disabled={saving || full || !!editing}
          onClick={clone}
        >
          {t("settings.rolesClone")}
        </button>
        <button
          type="button"
          data-action="edit-role"
          aria-label={t("settings.rolesEditNamed", { name: selectedName })}
          title={builtin ? t("settings.rolesLocked") : undefined}
          disabled={saving || !!builtin || !!editing}
          onClick={() => custom && open(draftOf(custom))}
        >
          {t("settings.rolesEdit")}
        </button>
        <button
          type="button"
          data-action="delete-role"
          aria-label={t("settings.rolesDeleteNamed", { name: selectedName })}
          title={builtin ? t("settings.rolesLocked") : undefined}
          disabled={saving || !!builtin || !!editing}
          onClick={() => custom && void remove(custom)}
        >
          {t("settings.rolesDelete")}
        </button>
      </div>
      {builtin && !editing && (
        <p className="role-locked-note" data-role-locked="">
          <Lock aria-hidden="true" />
          {t("settings.rolesLocked")}
        </p>
      )}
      <form
        className="role-editor"
        data-role-form={editing ? "edit" : "view"}
        aria-label={editing ? undefined : selectedName}
        aria-labelledby={editing ? `${id}-title` : undefined}
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        {editing && (
          <h3 id={`${id}-title`}>
            {editing.initial.id
              ? t("settings.rolesEditTitle", { name: editing.initial.name })
              : t("settings.rolesNew")}
          </h3>
        )}
        <label htmlFor={`${id}-name`}>{t("settings.rolesName")}</label>
        <input
          ref={nameField}
          id={`${id}-name`}
          data-role-field="name"
          value={shown.name}
          maxLength={customRoleLimits.name}
          readOnly={readOnly}
          {...invalidProps("name")}
          onChange={(event) => set({ name: event.target.value })}
        />
        <label htmlFor={`${id}-description`}>{t("settings.rolesDescription")}</label>
        <textarea
          id={`${id}-description`}
          data-role-field="description"
          rows={2}
          value={shown.description}
          maxLength={customRoleLimits.description}
          readOnly={readOnly}
          aria-describedby={`${id}-description-hint`}
          {...invalidProps("description")}
          onChange={(event) => set({ description: event.target.value.replace(/\r?\n/g, " ") })}
        />
        <small id={`${id}-description-hint`}>{t("settings.rolesDescriptionHint")}</small>
        <label htmlFor={`${id}-identity`}>{t("settings.rolesIdentity")}</label>
        <input
          id={`${id}-identity`}
          data-role-field="identity"
          value={shown.identity}
          maxLength={customRoleLimits.identity}
          readOnly={readOnly}
          aria-describedby={`${id}-identity-hint`}
          {...invalidProps("identity")}
          onChange={(event) => set({ identity: event.target.value })}
        />
        <small id={`${id}-identity-hint`}>{t("settings.rolesIdentityHint")}</small>
        {!builtin || editing ? (
          <>
            <label htmlFor={`${id}-base`}>{t("settings.rolesBase")}</label>
            <select
              id={`${id}-base`}
              data-role-field="base"
              value={shown.base}
              disabled={readOnly}
              aria-describedby={`${id}-base-hint`}
              onChange={(event) => set({ base: event.target.value as Draft["base"] })}
            >
              <option value="">{t("settings.rolesBaseNone")}</option>
              {promptRoleIds.map((role) => (
                <option key={role} value={role} title={roleDescription(t, role)}>
                  {roleName(t, role)}
                </option>
              ))}
            </select>
            <small id={`${id}-base-hint`}>{t("settings.rolesBaseHint")}</small>
          </>
        ) : null}
        <label htmlFor={`${id}-instructions`}>{t("settings.rolesInstructions")}</label>
        <textarea
          id={`${id}-instructions`}
          data-role-field="instructions"
          rows={8}
          value={shown.instructions}
          readOnly={readOnly}
          aria-describedby={`${id}-instructions-hint`}
          {...invalidProps("instructions")}
          onChange={(event) => set({ instructions: event.target.value })}
        />
        <small id={`${id}-instructions-hint`}>{t("settings.rolesInstructionsHint")}</small>
        {editing && attempted && !valid && (
          <p className="error" role="alert">
            {t("settings.rolesInvalid")}
          </p>
        )}
        {editing && draftRole ? (
          <PromptPreview
            mode="ask"
            roles={[draftRole.id]}
            environment={false}
            customRoles={[...others, draftRole]}
            blocked={valid ? undefined : t("settings.rolesPreviewIncomplete")}
          />
        ) : (
          <PromptPreview mode="ask" roles={[selected]} environment={false} customRoles={customRoles} />
        )}
        {editing && (
          <footer className="workbench-actions">
            <button type="button" data-action="cancel-role" disabled={saving} onClick={close}>
              {t("workbench.cancel")}
            </button>
            <button type="submit" className="primary" data-action="save-role" disabled={saving}>
              {t("settings.rolesSave")}
            </button>
          </footer>
        )}
      </form>
      {confirmation}
    </section>
  );
}
