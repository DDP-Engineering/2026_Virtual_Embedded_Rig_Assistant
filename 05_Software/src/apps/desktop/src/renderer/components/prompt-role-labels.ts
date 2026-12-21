import { useQuery } from "@tanstack/react-query";
import { type BuiltinPromptRole, type CustomRole, isBuiltinRole, type PromptRole } from "@vera/shared";
import type { TFunction } from "i18next";
import { api } from "../api/index.js";

function defineTranslationKeys<const T extends readonly string[]>(keys: T): T {
  return keys;
}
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
} as const satisfies Record<BuiltinPromptRole, number>;

const noCustomRoles: readonly CustomRole[] = [];

/** The custom roles saved in the settings, none while they load, and whether they have loaded. */
export function useCustomRoleState(): { customRoles: readonly CustomRole[]; loaded: boolean } {
  const settings = useQuery({
    queryKey: ["app.settings"],
    queryFn: () => api.invoke("app.settings.get", {}),
  });
  return { customRoles: settings.data?.settings.customRoles ?? noCustomRoles, loaded: settings.isSuccess };
}

/** The custom roles saved in the settings; none while they load. */
export const useCustomRoles = () => useCustomRoleState().customRoles;

/** True for no role, a built-in role or one of `customRoles`. */
export const roleDefined = (role: PromptRole | null, customRoles: readonly CustomRole[]) =>
  !role || isBuiltinRole(role) || customRoles.some((custom) => custom.id === role);

/** The name of a prompt role; the key lists stay in this file for the i18n check. */
export function roleName(t: TFunction, role: PromptRole, customRoles: readonly CustomRole[] = noCustomRoles) {
  if (isBuiltinRole(role)) return t(roleNameKeys[roleIndex[role]]);
  return (
    customRoles.find((custom) => custom.id === role)?.name ??
    t("projects.promptProfile.roleMissing", { id: role })
  );
}

/** The description of a prompt role, or of no role. */
export function roleDescription(
  t: TFunction,
  role: PromptRole | null,
  customRoles: readonly CustomRole[] = noCustomRoles,
) {
  if (!role) return t("projects.promptProfile.roleNoneDescription");
  if (isBuiltinRole(role)) return t(roleDescriptionKeys[roleIndex[role]]);
  return (
    customRoles.find((custom) => custom.id === role)?.description ??
    t("projects.promptProfile.roleMissingDescription")
  );
}
