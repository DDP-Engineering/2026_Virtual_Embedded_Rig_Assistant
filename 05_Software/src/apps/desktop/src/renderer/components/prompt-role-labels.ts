import type { PromptRole } from "@vera/shared";
import type { TFunction } from "i18next";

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
} as const satisfies Record<PromptRole, number>;

/** The localized name of a prompt role; the key lists stay in this file for the i18n check. */
export const roleName = (t: TFunction, role: PromptRole) => t(roleNameKeys[roleIndex[role]]);

/** The localized description of a prompt role, or of no role. */
export const roleDescription = (t: TFunction, role: PromptRole | null) =>
  role ? t(roleDescriptionKeys[roleIndex[role]]) : t("projects.promptProfile.roleNoneDescription");
