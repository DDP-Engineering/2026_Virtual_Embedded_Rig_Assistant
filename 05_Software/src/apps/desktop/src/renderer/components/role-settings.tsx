import {
  type BuiltinPromptRole,
  builtinRoleIdentities,
  type CustomRole,
  type CustomRoleId,
  customRoleLimits,
  customRoleSchema,
  customRolesSchema,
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

/** Settings → Roles: the built-in roles, locked, and the user's own roles, which can be added, edited and deleted. */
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
  const [editing, setEditing] = useState<{ initial: Draft; draft: Draft }>();
  const section = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  /** The control focus returns to when the editor closes or a role is deleted. */
  const returnTo = useRef<string | undefined>(undefined);
  const full = customRoles.length >= customRoleLimits.roles;
  const dirty = !!editing && JSON.stringify(editing.initial) !== JSON.stringify(editing.draft);
  useEffect(() => dirtyChanged?.(dirty), [dirty, dirtyChanged]);
  useEffect(() => () => dirtyChanged?.(false), [dirtyChanged]);
  const isEditing = !!editing;
  const roleCount = customRoles.length;
  // biome-ignore lint/correctness/useExhaustiveDependencies: focus also returns when a delete shortens the list.
  useEffect(() => {
    if (isEditing || returnTo.current === undefined) return;
    const target = returnTo.current ? section.current?.querySelector<HTMLElement>(returnTo.current) : null;
    returnTo.current = undefined;
    (target && !(target as HTMLButtonElement).disabled ? target : heading.current)?.focus();
  }, [isEditing, roleCount]);
  const open = (draft: Draft, opener: string) => {
    returnTo.current = opener;
    setEditing({ initial: draft, draft });
  };
  const duplicate = (role: BuiltinPromptRole) =>
    open(
      {
        name: t("settings.rolesCopyName", { name: roleName(t, role) }).slice(0, customRoleLimits.name),
        description: roleDescription(t, role).slice(0, customRoleLimits.description),
        identity: builtinRoleIdentities[role],
        base: role,
        instructions: "",
      },
      `[data-role-id="${role}"] [data-action="duplicate-role"]`,
    );
  const remove = async (role: CustomRole) => {
    const accepted = await confirm({
      title: t("settings.rolesDeleteTitle", { name: role.name }),
      message: t("settings.rolesDeleteMessage"),
      accept: t("settings.rolesDelete"),
    });
    if (!accepted) return;
    returnTo.current = "";
    await update({ customRoles: customRoles.filter((item) => item.id !== role.id) });
  };
  return (
    <section ref={section} className="surface role-settings" data-settings-section="roles">
      <header className="workbench-actions settings-page-header">
        <h2 ref={heading} data-i18n="settings.roles" tabIndex={-1}>
          {t("settings.roles")}
        </h2>
        <button
          type="button"
          data-action="new-role"
          disabled={saving || full || !!editing}
          title={full ? t("settings.rolesLimit") : undefined}
          onClick={() =>
            open(
              { name: "", description: "", identity: "", base: "", instructions: "" },
              '[data-action="new-role"]',
            )
          }
        >
          {t("settings.rolesNew")}
        </button>
      </header>
      <p className="role-settings-intro">{t("settings.rolesIntro")}</p>
      {editing ? (
        <RoleEditor
          key={editing.initial.id ?? "new"}
          draft={editing.draft}
          others={customRoles.filter((role) => role.id !== editing.initial.id)}
          saving={saving}
          change={(draft) => setEditing({ ...editing, draft })}
          cancel={() => setEditing(undefined)}
          save={async (role) => {
            const exists = customRoles.some((item) => item.id === role.id);
            const next = exists
              ? customRoles.map((item) => (item.id === role.id ? role : item))
              : [...customRoles, role];
            if (await update({ customRoles: next })) setEditing(undefined);
          }}
        />
      ) : (
        <>
          <h3>{t("settings.rolesCustom")}</h3>
          <ul className="role-list" data-role-list="custom">
            {customRoles.length === 0 && <li className="role-list-empty">{t("settings.rolesEmpty")}</li>}
            {customRoles.map((role) => (
              <li key={role.id} data-role-id={role.id}>
                <span className="role-list-text">
                  <strong>{role.name}</strong>
                  <span>{role.description}</span>
                </span>
                <button
                  type="button"
                  data-action="edit-role"
                  aria-label={t("settings.rolesEditNamed", { name: role.name })}
                  disabled={saving}
                  onClick={() => open(draftOf(role), `[data-role-id="${role.id}"] [data-action="edit-role"]`)}
                >
                  {t("settings.rolesEdit")}
                </button>
                <button
                  type="button"
                  data-action="delete-role"
                  aria-label={t("settings.rolesDeleteNamed", { name: role.name })}
                  disabled={saving}
                  onClick={() => void remove(role)}
                >
                  {t("settings.rolesDelete")}
                </button>
              </li>
            ))}
          </ul>
          <h3>{t("settings.rolesBuiltin")}</h3>
          <ul className="role-list" data-role-list="builtin">
            {promptRoleIds.map((role) => (
              <li key={role} data-role-id={role}>
                <span className="role-list-lock" data-role-locked="" title={t("settings.rolesLocked")}>
                  <Lock aria-hidden="true" />
                  <span className="sr-only">{t("settings.rolesLocked")}</span>
                </span>
                <span className="role-list-text">
                  <strong>{roleName(t, role)}</strong>
                  <span>{roleDescription(t, role)}</span>
                </span>
                <button
                  type="button"
                  data-action="duplicate-role"
                  aria-label={t("settings.rolesDuplicateNamed", { name: roleName(t, role) })}
                  disabled={saving || full}
                  onClick={() => duplicate(role)}
                >
                  {t("settings.rolesDuplicate")}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {confirmation}
    </section>
  );
}

function RoleEditor({
  draft,
  others,
  saving,
  change,
  cancel,
  save,
}: {
  draft: Draft;
  others: readonly CustomRole[];
  saving: boolean;
  change: (draft: Draft) => void;
  cancel: () => void;
  save: (role: CustomRole) => Promise<void>;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [attempted, setAttempted] = useState(false);
  const nameField = useRef<HTMLInputElement>(null);
  useEffect(() => nameField.current?.focus(), []);
  const role = roleOf(draft, others);
  const checked = customRoleSchema.safeParse(role);
  const invalid = new Set<Field>(
    checked.success
      ? []
      : checked.error.issues.flatMap((issue) => fields.filter((field) => field === issue.path[0])),
  );
  const valid = checked.success && customRolesSchema.safeParse([...others, role]).success;
  const set = (patch: Partial<Draft>) => change({ ...draft, ...patch });
  const invalidProps = (field: Field) => (attempted && invalid.has(field) ? { "aria-invalid": true } : {});
  return (
    <form
      className="role-editor"
      data-role-editor
      onSubmit={(event) => {
        event.preventDefault();
        setAttempted(true);
        if (valid) void save(role);
      }}
    >
      <h3>{draft.id ? t("settings.rolesEditTitle", { name: draft.name }) : t("settings.rolesNew")}</h3>
      <label htmlFor={`${id}-name`}>{t("settings.rolesName")}</label>
      <input
        ref={nameField}
        id={`${id}-name`}
        data-role-field="name"
        value={draft.name}
        maxLength={customRoleLimits.name}
        disabled={saving}
        {...invalidProps("name")}
        onChange={(event) => set({ name: event.target.value })}
      />
      <label htmlFor={`${id}-description`}>{t("settings.rolesDescription")}</label>
      <textarea
        id={`${id}-description`}
        data-role-field="description"
        rows={2}
        value={draft.description}
        maxLength={customRoleLimits.description}
        disabled={saving}
        aria-describedby={`${id}-description-hint`}
        {...invalidProps("description")}
        onChange={(event) => set({ description: event.target.value.replace(/\r?\n/g, " ") })}
      />
      <small id={`${id}-description-hint`}>{t("settings.rolesDescriptionHint")}</small>
      <label htmlFor={`${id}-identity`}>{t("settings.rolesIdentity")}</label>
      <input
        id={`${id}-identity`}
        data-role-field="identity"
        value={draft.identity}
        maxLength={customRoleLimits.identity}
        disabled={saving}
        aria-describedby={`${id}-identity-hint`}
        {...invalidProps("identity")}
        onChange={(event) => set({ identity: event.target.value })}
      />
      <small id={`${id}-identity-hint`}>{t("settings.rolesIdentityHint")}</small>
      <label htmlFor={`${id}-base`}>{t("settings.rolesBase")}</label>
      <select
        id={`${id}-base`}
        data-role-field="base"
        value={draft.base}
        disabled={saving}
        aria-describedby={`${id}-base-hint`}
        onChange={(event) => set({ base: event.target.value as Draft["base"] })}
      >
        <option value="">{t("settings.rolesBaseNone")}</option>
        {promptRoleIds.map((builtin) => (
          <option key={builtin} value={builtin} title={roleDescription(t, builtin)}>
            {roleName(t, builtin)}
          </option>
        ))}
      </select>
      <small id={`${id}-base-hint`}>{t("settings.rolesBaseHint")}</small>
      <label htmlFor={`${id}-instructions`}>{t("settings.rolesInstructions")}</label>
      <textarea
        id={`${id}-instructions`}
        data-role-field="instructions"
        rows={6}
        value={draft.instructions}
        disabled={saving}
        aria-describedby={`${id}-instructions-hint`}
        {...invalidProps("instructions")}
        onChange={(event) => set({ instructions: event.target.value })}
      />
      <small id={`${id}-instructions-hint`}>{t("settings.rolesInstructionsHint")}</small>
      {attempted && !valid && (
        <p className="error" role="alert">
          {t("settings.rolesInvalid")}
        </p>
      )}
      <PromptPreview
        mode="ask"
        roles={[role.id]}
        environment={false}
        customRoles={[...others, role]}
        blocked={valid ? undefined : t("settings.rolesPreviewIncomplete")}
      />
      <footer className="workbench-actions">
        <button type="button" data-action="cancel-role" disabled={saving} onClick={cancel}>
          {t("workbench.cancel")}
        </button>
        <button type="submit" className="primary" data-action="save-role" disabled={saving}>
          {t("settings.rolesSave")}
        </button>
      </footer>
    </form>
  );
}
