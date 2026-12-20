import { z } from "zod";
import { advancedSettings } from "./advanced-settings.js";
import { artifactContentSchema, artifactIdSchema, artifactSummarySchema } from "./artifacts.js";
import { browserRuntimeViewSchema, browserSessionViewSchema, browserSettingsSchema } from "./browser.js";
import { changeDetailSchema, changeIdSchema, changeSummarySchema } from "./changes.js";
import { normalizeChatFilePath } from "./chat-file-path.js";
import {
  chatImportCatalogSchema,
  chatImportRequestSchema,
  chatImportResultSchema,
  chatImportSourceSchema,
} from "./chat-import.js";
import { chatgptLoginSchema, chatgptStatusSchema } from "./chatgpt.js";
import { commandPrefixDisplaySchema, commandPrefixIdsSchema, commandPrefixSchema } from "./command-prefix.js";
import { composerImageSchema, composerImageSourceSchema, rasterFormatSchema } from "./composer-images.js";
import {
  diagnosticActiveCapturesSchema,
  diagnosticCaptureResponseSchema,
  diagnosticIpc,
  diagnosticPreviewSchema,
  diagnosticRunsResponseSchema,
} from "./diagnostics.js";
import {
  dictationBeginSchema,
  dictationChangeSchema,
  dictationJobSchema,
  dictationModelIdSchema,
  dictationOutcomeSchema,
  dictationRecordingSchema,
  dictationSnapshotSchema,
  dictationSubmitSchema,
} from "./dictation.js";
import {
  docsByteReadSchema,
  docsByteWindowSchema,
  docsEntryPropertiesSchema,
  docsOpenerSchema,
  docsScopeSchema,
  docsSystemAppSchema,
  docsTreeEntrySchema,
  documentGuardSchema,
  documentIndexScopeSchema,
  documentIndexStatusSchema,
  documentOpenSchema,
  documentPreviewSchema,
  documentSchema,
  documentSearchHitSchema,
  documentSearchMetadataSchema,
  documentVolumeSchema,
  indexerStateSchema,
  viewerContentSchema,
} from "./documents.js";
import { downloadIdSchema, webDownloadSchema } from "./downloads.js";
import { type VeraError, veraErrorSchema } from "./errors.js";
import { gitDiffRequestSchema, gitDiffResponseSchema } from "./git-diff.js";
import {
  gitHistoryEligibilityResponseSchema,
  gitHistoryRequestSchema,
  gitHistoryResponseSchema,
} from "./git-history.js";
import {
  gitBranchChangesRequestSchema,
  gitBranchChangesResponseSchema,
  gitBranchPatchRequestSchema,
  gitBranchPatchResponseSchema,
  gitBranchTipsResponseSchema,
  gitCommitChangesRequestSchema,
  gitCommitTipsResponseSchema,
} from "./git-review.js";
import { gitStatusRequestSchema } from "./git-status.js";
import {
  helpListRequestSchema,
  helpPageSchema,
  helpPageSummarySchema,
  helpReadRequestSchema,
} from "./help.js";
import {
  memoryDisplayListSchema,
  memoryDisplayNoteSchema,
  memoryNoteIdSchema,
  memoryNoteInputSchema,
  memoryNoteRevisionSchema,
  memoryPageSchema,
  memoryQuerySchema,
  memoryResetCountSchema,
} from "./memory-notes.js";
import {
  memoryDecisionSchema,
  memoryProposalIdSchema,
  memoryProposalSchema,
  memoryReceiptSchema,
} from "./memory-tools.js";
import { miniMaxQuotaSchema } from "./minimax-quota.js";
import {
  importedNotificationSoundIdSchema,
  importedNotificationSoundSchema,
  notificationSoundImportResultSchema,
  notificationSoundMaxBytes,
} from "./notification-sounds.js";
import { openAiRateLimitsRequestSchema, openAiRateLimitsSchema } from "./openai-rate-limits.js";
import {
  partsAccessCancelSchema,
  partsAccessSaveResultSchema,
  partsAccessSaveSchema,
  partsAccessSnapshotSchema,
  partsAccessSupplierSchema,
  partsAccessTestResultSchema,
  partsAccessTestSchema,
} from "./parts-search.js";
import {
  planCommentChangeSchema,
  planCommentDeleteSchema,
  planFeedbackIdSchema,
  planReviewRequestSchema,
  planReviewRestoreSchema,
} from "./plan-review.js";
import {
  pluginCatalogIdRequestSchema,
  pluginCatalogInstallRequestSchema,
  pluginCatalogRequestSchema,
  pluginCatalogReviewSchema,
  pluginCatalogViewSchema,
} from "./plugin-catalog.js";
import {
  pluginCredentialListSchema,
  pluginCredentialRemoveSchema,
  pluginCredentialSaveResultSchema,
  pluginCredentialScopeSchema,
  scopedPluginCredentialSaveSchema,
} from "./plugin-credentials.js";
import { pluginConfigurationRequestSchema, pluginConfigurationSchema } from "./plugin-settings.js";
import {
  pluginArchiveRequestSchema,
  pluginIdSchema,
  pluginInstalledSchema,
  pluginInstallRequestSchema,
  pluginListRequestSchema,
  pluginPathRequestSchema,
  pluginProgramStatusSchema,
  pluginProgramsRequestSchema,
  pluginReviewSchema,
  pluginScopedRequestSchema,
  pluginScopedTrustRequestSchema,
  pluginSummarySchema,
  pluginToggleRequestSchema,
  programRunIdSchema,
  programRunLogSchema,
  programRunSchema,
} from "./plugins.js";
import {
  providerDiscoveryRequestSchema,
  providerDiscoverySchema,
  reasoningOptionSchema,
} from "./provider-discovery.js";
import { curatedDiscoveryRequestSchema, curatedDiscoverySchema } from "./provider-presets.js";
import {
  customProviderIdSchema,
  modelReferenceSchema,
  providerCatalogSchema,
  providerListSchema,
  providerModelsEnableSchema,
  providerModelsRequestSchema,
  providerRemoveSchema,
  providerSaveResultSchema,
  providerSaveSchema,
  providerTestRequestSchema,
  providerTestResultSchema,
} from "./providers.js";
import {
  messageImagesSchema,
  permissionModeSchema,
  promptRolesSchema,
  sessionIdSchema,
  sessionSummarySchema,
  turnCapacitySchema,
} from "./session.js";
import { sessionExportFormatSchema, sessionSearchQuerySchema } from "./session-export.js";
import { questionIdSchema, questionReplySchema } from "./session-questions.js";
import { sessionStateSchema } from "./session-state.js";
import {
  commandShellOptionSchema,
  recentWorkbenchStateSchema,
  settingsPatchSchema,
  settingsSnapshotSchema,
} from "./settings.js";
import {
  SKILL_BYTES,
  skillContentSchema,
  skillNameSchema,
  skillSummarySchema,
  skillsScopeSchema,
  skillTargetSchema,
} from "./skills.js";
import {
  commandBlockShellSchema,
  commandBlockTextSchema,
  terminalInputSchema,
  terminalOutputSchema,
  terminalOwnerSchema,
  terminalRevisionSchema,
  terminalSizeSchema,
  terminalSummarySchema,
  terminalTargetSchema,
} from "./terminals.js";
import { updateSnapshotSchema } from "./updates.js";
import {
  webAccessCancelSchema,
  webAccessProviderSchema,
  webAccessSaveResultSchema,
  webAccessSaveSchema,
  webAccessSnapshotSchema,
  webAccessTestResultSchema,
  webAccessTestSchema,
} from "./web-access.js";
import { captureCitationRefSchema, captureDisplayFilterSchema } from "./wireshark.js";
import {
  configSnapshotSchema,
  documentScanSchema,
  embeddingSwitchApprovalSchema,
  pinnedSchema,
  workbenchDocsSchema,
  workbenchIdSchema,
  workbenchPatchSchema,
  workbenchSnapshotSchema,
} from "./workbench.js";

/** What the New Workbench page learns about a chosen folder before creating anything in it. */
export const workbenchInspectionSchema = z.strictObject({
  folder: z.string().min(1),
  name: z.string(),
  existing: z.boolean(),
  /** The kept .vera/WORKBENCH.md. */
  instructions: z.string().nullable(),
  /** Without a kept WORKBENCH.md: the first agent instructions file in the folder root, as a draft. */
  agentInstructions: z.strictObject({ file: z.string().min(1), text: z.string() }).nullable(),
  skills: z.array(skillSummarySchema).max(2048),
});
export type WorkbenchInspection = z.infer<typeof workbenchInspectionSchema>;
export const workbenchCreateSchema = z.strictObject({
  folder: z.string().min(1),
  name: z.string().trim().min(1).max(80),
  config: workbenchPatchSchema.omit({ name: true }).optional(),
  instructions: z.string().optional(),
});
export type WorkbenchCreate = z.input<typeof workbenchCreateSchema>;

export function defineChannel<const Name extends string, Req extends z.ZodType, Res extends z.ZodType>(
  name: Name,
  request: Req,
  response: Res,
) {
  return { name, request, response } as const;
}

export { type VeraError, veraError, veraErrorSchema } from "./errors.js";
export const appInfoSchema = z.strictObject({
  name: z.string().min(1),
  version: z.string().min(1),
  platform: z.string().min(1),
  arch: z.string().min(1),
  portable: z.boolean(),
  locale: z.string().min(1),
  testBuild: z.boolean(),
  signing: z.enum(["signed", "unsigned", "not-applicable"]),
  /** Electron, Chromium, Node.js and V8 versions of the running app (About page). */
  runtime: z
    .strictObject({ electron: z.string(), chrome: z.string(), node: z.string(), v8: z.string() })
    .optional(),
});
const planScope = { workbenchId: workbenchIdSchema, sessionId: sessionIdSchema };

/**
 * One open workbench and its running top-level sessions and pending requests, for an activity
 * overview across workbenches; `foreground` marks the workbench the window shows.
 */
export const sessionActivitySchema = z.strictObject({
  workbenchId: workbenchIdSchema,
  name: z.string().trim().min(1).max(80),
  folder: z.string().min(1),
  foreground: z.boolean(),
  sessions: z.array(
    z.strictObject({
      id: sessionIdSchema,
      title: z.string().max(60),
      status: z.enum(["running", "awaiting_approval"]),
      pendingQuestionId: questionIdSchema.optional(),
      pendingPlanDecision: z.literal(true).optional(),
    }),
  ),
});
export type SessionActivity = z.infer<typeof sessionActivitySchema>;

const activitySessionTargetSchema = z.strictObject({
  folder: z.string().min(1),
  workbenchId: workbenchIdSchema,
  sessionId: sessionIdSchema,
});
export type ActivitySessionTarget = z.infer<typeof activitySessionTargetSchema>;
const unreadCompletionSchema = activitySessionTargetSchema.extend({
  completionId: z.uuid(),
  workbenchName: z.string().min(1).max(80),
  title: z.string().max(60),
});
export type UnreadCompletion = z.infer<typeof unreadCompletionSchema>;
export const unreadCompletionLimit = 100;
const openedActivitySessionSchema = z.strictObject({
  workbench: workbenchSnapshotSchema,
  sessionId: sessionIdSchema,
});
const turnConfigurationSchema = z.strictObject({
  modelRef: modelReferenceSchema.nullable(),
  reasoning: reasoningOptionSchema.nullable().optional(),
});
export type TurnConfiguration = z.infer<typeof turnConfigurationSchema>;

export const channels = {
  "app.clipboard.write": defineChannel(
    "app.clipboard.write",
    z.strictObject({ text: z.string().max(10_000_000) }),
    z.strictObject({}),
  ),
  "terminal.list": defineChannel(
    "terminal.list",
    terminalOwnerSchema,
    z.array(terminalSummarySchema).max(advancedSettings.terminals.max),
  ),
  "terminal.create": defineChannel(
    "terminal.create",
    terminalOwnerSchema.extend({ ...terminalSizeSchema.shape, shell: commandBlockShellSchema.optional() }),
    terminalSummarySchema,
  ),
  "terminal.output": defineChannel(
    "terminal.output",
    terminalTargetSchema.extend({
      revision: terminalRevisionSchema.optional(),
      append: z.literal(true).optional(),
    }),
    terminalOutputSchema,
  ),
  "terminal.input": defineChannel(
    "terminal.input",
    terminalTargetSchema.extend({ data: terminalInputSchema }),
    z.strictObject({}),
  ),
  "terminal.execute": defineChannel(
    "terminal.execute",
    terminalTargetSchema.extend({ shell: commandBlockShellSchema, text: commandBlockTextSchema }),
    z.strictObject({}),
  ),
  "terminal.resize": defineChannel(
    "terminal.resize",
    terminalTargetSchema.extend(terminalSizeSchema.shape),
    z.strictObject({}),
  ),
  "terminal.close": defineChannel("terminal.close", terminalTargetSchema, z.strictObject({})),
  "terminal.consent": defineChannel(
    "terminal.consent",
    terminalTargetSchema.extend({ shared: z.boolean() }),
    terminalSummarySchema,
  ),
  "browser.settings.get": defineChannel("browser.settings.get", z.strictObject({}), browserSettingsSchema),
  "browser.runtime.install": defineChannel(
    "browser.runtime.install",
    z.strictObject({}),
    browserRuntimeViewSchema,
  ),
  /** Install the pinned runtime from an archive the user picks in Desktop main's file dialog. */
  "browser.runtime.installFile": defineChannel(
    "browser.runtime.installFile",
    z.strictObject({}),
    browserRuntimeViewSchema,
  ),
  "browser.runtime.cancel": defineChannel(
    "browser.runtime.cancel",
    z.strictObject({}),
    browserRuntimeViewSchema,
  ),
  "browser.runtime.remove": defineChannel(
    "browser.runtime.remove",
    z.strictObject({}),
    browserRuntimeViewSchema,
  ),
  "browser.session.get": defineChannel(
    "browser.session.get",
    z.strictObject({ workbenchId: workbenchIdSchema, sessionId: sessionIdSchema }),
    browserSessionViewSchema,
  ),
  "browser.session.grant": defineChannel(
    "browser.session.grant",
    z.strictObject({
      workbenchId: workbenchIdSchema,
      sessionId: sessionIdSchema,
      origin: z.string().trim().min(1).max(4096),
    }),
    z.strictObject({}),
  ),
  "browser.session.show": defineChannel(
    "browser.session.show",
    z.strictObject({ workbenchId: workbenchIdSchema, sessionId: sessionIdSchema }),
    z.strictObject({}),
  ),
  "browser.session.close": defineChannel(
    "browser.session.close",
    z.strictObject({ workbenchId: workbenchIdSchema, sessionId: sessionIdSchema }),
    z.strictObject({}),
  ),
  "web.access.get": defineChannel("web.access.get", z.strictObject({}), webAccessSnapshotSchema),
  "web.access.save": defineChannel("web.access.save", webAccessSaveSchema, webAccessSaveResultSchema),
  "web.access.removeKey": defineChannel("web.access.removeKey", webAccessProviderSchema, z.strictObject({})),
  "web.access.test": defineChannel("web.access.test", webAccessTestSchema, webAccessTestResultSchema),
  "web.access.cancel": defineChannel("web.access.cancel", webAccessCancelSchema, z.strictObject({})),
  "parts.access.get": defineChannel("parts.access.get", z.strictObject({}), partsAccessSnapshotSchema),
  "parts.access.save": defineChannel("parts.access.save", partsAccessSaveSchema, partsAccessSaveResultSchema),
  "parts.access.removeKey": defineChannel(
    "parts.access.removeKey",
    partsAccessSupplierSchema,
    z.strictObject({}),
  ),
  "parts.access.test": defineChannel("parts.access.test", partsAccessTestSchema, partsAccessTestResultSchema),
  "parts.access.cancel": defineChannel("parts.access.cancel", partsAccessCancelSchema, z.strictObject({})),
  "pluginCredentials.list": defineChannel(
    "pluginCredentials.list",
    z.strictObject({ scope: pluginCredentialScopeSchema }),
    pluginCredentialListSchema,
  ),
  "pluginCredentials.save": defineChannel(
    "pluginCredentials.save",
    scopedPluginCredentialSaveSchema,
    pluginCredentialSaveResultSchema,
  ),
  "pluginCredentials.remove": defineChannel(
    "pluginCredentials.remove",
    pluginCredentialRemoveSchema.extend({ scope: pluginCredentialScopeSchema }),
    z.strictObject({}),
  ),
  "window.menu": defineChannel(
    "window.menu",
    z.strictObject({
      menu: z.enum(["file", "edit", "view", "help"]),
      x: z.number().int().min(0).max(32767),
      y: z.number().int().min(0).max(32767),
    }),
    z.strictObject({}),
  ),
  "update.get": defineChannel("update.get", z.strictObject({}), updateSnapshotSchema),
  "update.check": defineChannel("update.check", z.strictObject({}), updateSnapshotSchema),
  "update.download": defineChannel(
    "update.download",
    z.strictObject({ confirmed: z.literal(true) }),
    updateSnapshotSchema,
  ),
  "update.restart": defineChannel("update.restart", z.strictObject({}), updateSnapshotSchema),
  "update.quitWithoutInstalling": defineChannel(
    "update.quitWithoutInstalling",
    z.strictObject({}),
    updateSnapshotSchema,
  ),
  "update.openRelease": defineChannel(
    "update.openRelease",
    z.strictObject({ confirmed: z.literal(true), version: z.string().min(1).max(128) }),
    updateSnapshotSchema,
  ),
  "skills.list": defineChannel("skills.list", skillsScopeSchema, z.array(skillSummarySchema).max(2048)),
  "skills.open": defineChannel(
    "skills.open",
    skillTargetSchema.extend({ source: skillSummarySchema.shape.source }),
    skillContentSchema,
  ),
  "skills.create": defineChannel(
    "skills.create",
    skillTargetSchema.extend({ name: skillNameSchema }),
    skillContentSchema,
  ),
  "skills.save": defineChannel(
    "skills.save",
    skillTargetSchema.extend({
      content: z.string().max(SKILL_BYTES),
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
    }),
    skillContentSchema,
  ),
  "skills.toggle": defineChannel(
    "skills.toggle",
    skillsScopeSchema.extend({ name: z.string().min(1).max(255), enabled: z.boolean() }),
    z.strictObject({}),
  ),
  "plugins.list": defineChannel(
    "plugins.list",
    pluginListRequestSchema,
    z.array(pluginSummarySchema).max(1024),
  ),
  /** The native folder picker, or a picker limited to .zip files; null when the user cancels. */
  "plugins.choose": defineChannel(
    "plugins.choose",
    z.strictObject({ kind: z.enum(["folder", "zip"]) }),
    z.strictObject({ path: z.string().min(1).max(4096).nullable() }),
  ),
  /** Reads and validates a package without installing it (the review screen). */
  "plugins.review": defineChannel("plugins.review", pluginPathRequestSchema, pluginReviewSchema),
  "plugins.scopedReview": defineChannel(
    "plugins.scopedReview",
    pluginScopedRequestSchema,
    pluginReviewSchema,
  ),
  "plugins.scopedTrust": defineChannel(
    "plugins.scopedTrust",
    pluginScopedTrustRequestSchema,
    pluginInstalledSchema,
  ),
  "plugins.install": defineChannel("plugins.install", pluginInstallRequestSchema, pluginInstalledSchema),
  "plugins.promote": defineChannel(
    "plugins.promote",
    z.strictObject({ id: pluginIdSchema, sha256: z.string().regex(/^[0-9a-f]{64}$/) }),
    pluginInstalledSchema,
  ),
  "plugins.export": defineChannel(
    "plugins.export",
    z.strictObject({ id: pluginIdSchema, sha256: z.string().regex(/^[0-9a-f]{64}$/) }),
    z.strictObject({ path: z.string().nullable() }),
  ),
  "plugins.uninstall": defineChannel(
    "plugins.uninstall",
    z.strictObject({ id: pluginIdSchema }),
    z.strictObject({}),
  ),
  "plugins.toggle": defineChannel("plugins.toggle", pluginToggleRequestSchema, z.strictObject({})),
  /** The status of each declared program; never installs anything. */
  "plugins.programs": defineChannel(
    "plugins.programs",
    pluginProgramsRequestSchema,
    z.array(pluginProgramStatusSchema).max(64),
  ),
  "plugins.check": defineChannel(
    "plugins.check",
    pluginProgramsRequestSchema,
    pluginProgramStatusSchema.array().max(128),
  ),
  "plugins.installArchive": defineChannel(
    "plugins.installArchive",
    pluginArchiveRequestSchema,
    pluginProgramStatusSchema.array().max(128).nullable(),
  ),
  /** Installs the programs of an installed plugin that are not ready (a user action), one at a time. */
  "plugins.provision": defineChannel(
    "plugins.provision",
    pluginProgramsRequestSchema,
    z.array(pluginProgramStatusSchema).max(64),
  ),
  "plugins.cancelProvision": defineChannel(
    "plugins.cancelProvision",
    pluginProgramsRequestSchema,
    z.strictObject({}),
  ),
  /** Installs again every program VERA manages for an installed plugin (a user action); find programs stay. */
  "plugins.reinstall": defineChannel(
    "plugins.reinstall",
    pluginProgramsRequestSchema,
    z.array(pluginProgramStatusSchema).max(64),
  ),
  /**
   * The state of the declared parameters (manifest `settings`) of listed plugins, for the open workbench when one is
   * named (REQ-FUNC-cbdb46ac); stored references and supplier ids only, never a secret.
   */
  "plugins.configuration": defineChannel(
    "plugins.configuration",
    pluginConfigurationRequestSchema,
    pluginConfigurationSchema,
  ),
  /** The plugin catalog (spec REQ-DATA-b40d3f9b §5): the last read, or a new one with `refresh`. */
  "plugins.catalog": defineChannel("plugins.catalog", pluginCatalogRequestSchema, pluginCatalogViewSchema),
  /** Downloads and verifies a catalog plugin and reviews it; installs nothing. */
  "plugins.catalogReview": defineChannel(
    "plugins.catalogReview",
    pluginCatalogIdRequestSchema,
    pluginCatalogReviewSchema,
  ),
  /** A catalog plugin's package read for its details before install; keeps and installs nothing. */
  "plugins.catalogPreview": defineChannel(
    "plugins.catalogPreview",
    pluginCatalogIdRequestSchema,
    pluginReviewSchema,
  ),
  /** Installs the reviewed catalog plugin bound to the integrity hash its review showed. */
  "plugins.catalogInstall": defineChannel(
    "plugins.catalogInstall",
    pluginCatalogInstallRequestSchema,
    pluginInstalledSchema,
  ),
  /** Program runs of the open workbench, newest first (spec REQ-DATA-f563074f). */
  "runs.list": defineChannel(
    "runs.list",
    z.strictObject({ workbenchId: workbenchIdSchema }),
    z.strictObject({ runs: z.array(programRunSchema).max(50) }),
  ),
  "runs.log": defineChannel(
    "runs.log",
    z.strictObject({
      workbenchId: workbenchIdSchema,
      id: programRunIdSchema,
      full: z.literal(true).optional(),
      /** The short tail a Runs row shows; ignored with `full`. */
      preview: z.literal(true).optional(),
    }),
    programRunLogSchema,
  ),
  "runs.stop": defineChannel(
    "runs.stop",
    z.strictObject({ workbenchId: workbenchIdSchema, id: programRunIdSchema }),
    z.strictObject({}),
  ),
  /** The open workbench's active or latest diagnostic capture (REQ-FUNC-c3ab7fe5). */
  "diagnostics.capture.status": defineChannel(
    "diagnostics.capture.status",
    diagnosticIpc.status,
    diagnosticCaptureResponseSchema,
  ),
  /** Active captures of every open workbench, shown beside each workbench in the sidebar. */
  "diagnostics.capture.active": defineChannel(
    "diagnostics.capture.active",
    z.strictObject({}),
    diagnosticActiveCapturesSchema,
  ),
  /** CONFLICT when the workbench already has an active capture or is read-only. */
  "diagnostics.capture.start": defineChannel(
    "diagnostics.capture.start",
    diagnosticIpc.start,
    diagnosticCaptureResponseSchema,
  ),
  "diagnostics.capture.stop": defineChannel(
    "diagnostics.capture.stop",
    diagnosticIpc.stop,
    diagnosticCaptureResponseSchema,
  ),
  /** The runs of a stopped capture's interval, for choosing output excerpts. */
  "diagnostics.capture.runs": defineChannel(
    "diagnostics.capture.runs",
    diagnosticIpc.runs,
    diagnosticRunsResponseSchema,
  ),
  /** The masked end of one run's output, exactly as an export would carry it (REQ-SEC-e7d03547). */
  "diagnostics.capture.preview": defineChannel(
    "diagnostics.capture.preview",
    diagnosticIpc.preview,
    diagnosticPreviewSchema,
  ),
  /** Writes the bundle ZIP where the user chooses; false when the save dialog is cancelled (REQ-DATA-c4be21a4). */
  "diagnostics.capture.export": defineChannel(
    "diagnostics.capture.export",
    diagnosticIpc.export,
    z.strictObject({ exported: z.boolean() }),
  ),
  "docs.list": defineChannel(
    "docs.list",
    docsScopeSchema,
    docsScopeSchema.extend({ documents: z.array(documentSchema) }),
  ),
  "docs.tree": defineChannel(
    "docs.tree",
    docsScopeSchema.extend({ path: z.string().max(262144) }),
    docsScopeSchema.extend({
      path: z.string().max(262144),
      entries: z.array(docsTreeEntrySchema).max(5000),
      truncated: z.boolean(),
    }),
  ),
  "docs.find": defineChannel(
    "docs.find",
    docsScopeSchema.extend({ query: z.string().trim().min(1).max(200) }),
    docsScopeSchema.extend({
      paths: z.array(z.string().min(1)).max(200),
      labels: z.record(z.string(), z.string()).optional(),
      truncated: z.boolean(),
    }),
  ),
  "docs.read": defineChannel(
    "docs.read",
    docsScopeSchema.extend({
      path: z.string().min(1).max(262144),
      requestId: z.string().min(1).max(256).optional(),
    }),
    docsScopeSchema.extend({
      content: viewerContentSchema,
      requestId: z.string().min(1).max(256).optional(),
    }),
  ),
  "docs.stat": defineChannel(
    "docs.stat",
    docsScopeSchema.extend({ path: z.string().min(1).max(262144) }),
    docsScopeSchema.extend({ properties: docsEntryPropertiesSchema }),
  ),
  "docs.imageThumbnail": defineChannel(
    "docs.imageThumbnail",
    docsScopeSchema.extend({ path: z.string().min(1).max(262144) }),
    docsScopeSchema.extend({
      path: z.string().min(1).max(262144),
      displayPath: z.string(),
      preview: z
        .strictObject({
          format: rasterFormatSchema,
          thumbnail: composerImageSchema.shape.thumbnail,
        })
        .optional(),
    }),
  ),
  "docs.readBytes": defineChannel(
    "docs.readBytes",
    docsByteWindowSchema.extend({ workbenchId: docsScopeSchema.shape.workbenchId }),
    docsByteReadSchema.extend({ workbenchId: docsScopeSchema.shape.workbenchId }),
  ),
  "docs.openers": defineChannel(
    "docs.openers",
    z.strictObject({}),
    z.strictObject({ apps: z.array(docsOpenerSchema).max(5) }),
  ),
  "docs.openWith": defineChannel(
    "docs.openWith",
    docsScopeSchema.extend({ path: z.string().min(1).max(262144), app: docsOpenerSchema }),
    z.strictObject({}),
  ),
  "docs.systemApps": defineChannel(
    "docs.systemApps",
    docsScopeSchema.extend({ path: z.string().min(1).max(262144) }),
    z.strictObject({ apps: z.array(docsSystemAppSchema).max(50) }),
  ),
  "docs.openSystemApp": defineChannel(
    "docs.openSystemApp",
    docsScopeSchema.extend({ path: z.string().min(1).max(262144), app: docsSystemAppSchema.shape.id }),
    z.strictObject({}),
  ),
  "docs.reveal": defineChannel(
    "docs.reveal",
    docsScopeSchema.extend({ path: z.string().min(1).max(262144) }),
    z.strictObject({}),
  ),
  "docs.copyPath": defineChannel(
    "docs.copyPath",
    docsScopeSchema.extend({
      path: z.string().min(1).max(262144),
      form: z.enum(["absolute", "relative", "name"]),
    }),
    z.strictObject({}),
  ),
  "git.diff": defineChannel("git.diff", gitDiffRequestSchema, gitDiffResponseSchema),
  "git.branchTips": defineChannel("git.branchTips", documentIndexScopeSchema, gitBranchTipsResponseSchema),
  "git.branchChanges": defineChannel(
    "git.branchChanges",
    gitBranchChangesRequestSchema,
    gitBranchChangesResponseSchema,
  ),
  "git.commitTips": defineChannel("git.commitTips", documentIndexScopeSchema, gitCommitTipsResponseSchema),
  "git.commitChanges": defineChannel(
    "git.commitChanges",
    gitCommitChangesRequestSchema,
    gitBranchChangesResponseSchema,
  ),
  "git.branchPatch": defineChannel(
    "git.branchPatch",
    gitBranchPatchRequestSchema,
    gitBranchPatchResponseSchema,
  ),
  "git.historyEligibility": defineChannel(
    "git.historyEligibility",
    gitHistoryRequestSchema,
    gitHistoryEligibilityResponseSchema,
  ),
  "git.history": defineChannel("git.history", gitHistoryRequestSchema, gitHistoryResponseSchema),
  "git.status": defineChannel("git.status", gitStatusRequestSchema, z.strictObject({})),
  "docs.status": defineChannel("docs.status", documentIndexScopeSchema, documentIndexStatusSchema),
  "docs.volume": defineChannel(
    "docs.volume",
    docsScopeSchema,
    docsScopeSchema.extend({
      volume: documentVolumeSchema.nullable(),
      guard: documentGuardSchema.nullable(),
    }),
  ),
  /** "Index anyway": approves the guarded selection's count for the active workbench. */
  "docs.approve": defineChannel(
    "docs.approve",
    docsScopeSchema.extend({ files: z.number().int().positive().max(Number.MAX_SAFE_INTEGER) }),
    z.strictObject({}),
  ),
  "docs.search": defineChannel(
    "docs.search",
    docsScopeSchema.extend({ query: z.string().trim().min(1).max(1000) }),
    docsScopeSchema
      .extend(documentSearchMetadataSchema.shape)
      .extend({ results: z.array(documentSearchHitSchema).max(100) }),
  ),
  "docs.open": defineChannel(
    "docs.open",
    documentOpenSchema,
    docsScopeSchema.extend({
      content: viewerContentSchema,
      requestId: z.string().min(1).max(256).optional(),
    }),
  ),
  "docs.reindex": defineChannel(
    "docs.reindex",
    docsScopeSchema.partial().extend({ failedOnly: z.boolean().optional() }),
    z.strictObject({}),
  ),
  "indexer.status": defineChannel(
    "indexer.status",
    z.strictObject({}),
    z.strictObject({ state: indexerStateSchema }),
  ),
  "indexer.restart": defineChannel("indexer.restart", z.strictObject({}), z.strictObject({})),
  "downloads.list": defineChannel(
    "downloads.list",
    docsScopeSchema,
    docsScopeSchema.extend({ downloads: z.array(webDownloadSchema) }),
  ),
  "downloads.open": defineChannel(
    "downloads.open",
    docsScopeSchema.extend({ downloadId: downloadIdSchema }),
    docsScopeSchema.extend({ downloadId: downloadIdSchema, content: viewerContentSchema }),
  ),
  // Shows a stored download of the open workbench in the file manager; main resolves the path.
  "downloads.reveal": defineChannel(
    "downloads.reveal",
    z.strictObject({ downloadId: downloadIdSchema }),
    z.strictObject({}),
  ),
  "app.openExternal": defineChannel(
    "app.openExternal",
    z.strictObject({ url: z.url({ protocol: /^https?$/ }).max(16384), confirmed: z.literal(true) }),
    z.strictObject({}),
  ),
  "providers.chatgpt.login": defineChannel(
    "providers.chatgpt.login",
    chatgptLoginSchema,
    chatgptStatusSchema,
  ),
  "providers.chatgpt.status": defineChannel(
    "providers.chatgpt.status",
    z.strictObject({}),
    chatgptStatusSchema,
  ),
  "providers.chatgpt.cancel": defineChannel(
    "providers.chatgpt.cancel",
    z.strictObject({}),
    z.strictObject({}),
  ),
  "providers.chatgpt.logout": defineChannel(
    "providers.chatgpt.logout",
    z.strictObject({}),
    z.strictObject({}),
  ),
  "artifacts.list": defineChannel(
    "artifacts.list",
    z.strictObject({ sessionId: sessionIdSchema }),
    z.array(artifactSummarySchema),
  ),
  "artifacts.open": defineChannel(
    "artifacts.open",
    z.strictObject({ artifactId: artifactIdSchema }),
    artifactContentSchema,
  ),
  "artifacts.reveal": defineChannel(
    "artifacts.reveal",
    z.strictObject({ artifactId: artifactIdSchema }),
    z.strictObject({}),
  ),
  "artifacts.export": defineChannel(
    "artifacts.export",
    z.strictObject({ artifactId: artifactIdSchema }),
    z.strictObject({ exported: z.boolean() }),
  ),
  "changes.list": defineChannel(
    "changes.list",
    z.strictObject({ sessionId: sessionIdSchema }),
    z.array(changeSummarySchema),
  ),
  "changes.get": defineChannel(
    "changes.get",
    z.strictObject({ changeId: changeIdSchema }),
    changeDetailSchema,
  ),
  "app.revealPath": defineChannel(
    "app.revealPath",
    z.strictObject({ path: z.string().min(1) }),
    z.strictObject({}),
  ),
  // A render failure a boundary caught, for the application log: the error's name and first message
  // line, and the names of the components it went through (never their source locations).
  "app.renderError": defineChannel(
    "app.renderError",
    z.strictObject({
      name: z.string().max(80).optional(),
      message: z.string().max(512),
      components: z.array(z.string().regex(/^[\w$.]{1,80}$/)).max(20),
      panel: z.boolean(),
    }),
    z.strictObject({}),
  ),
  // Opens an allowlisted workbench document with the operating system's default application.
  "app.openPath": defineChannel(
    "app.openPath",
    z.strictObject({ path: z.string().min(1) }),
    z.strictObject({}),
  ),
  "session.localFile.open": defineChannel(
    "session.localFile.open",
    z.strictObject({
      workbenchId: workbenchIdSchema,
      sessionId: sessionIdSchema,
      path: z
        .string()
        .max(1024)
        .refine((path) => normalizeChatFilePath(path) === path),
    }),
    z.strictObject({}),
  ),
  "session.approval.decide": defineChannel(
    "session.approval.decide",
    z
      .strictObject({
        sessionId: sessionIdSchema,
        approvalId: z.string().regex(/^apv_[0-9A-HJKMNP-TV-Z]{26}$/),
        requestSha256: z.string().regex(/^[0-9a-f]{64}$/),
        decision: z.enum(["approved", "denied"]),
        switchToAutoEdit: z.boolean().optional(),
        commandPrefix: commandPrefixSchema.optional(),
        /** The typed confirmation of an irreversible program command; core compares it. */
        confirmation: z.string().max(4096).optional(),
      })
      .refine((v) => !v.switchToAutoEdit || v.decision === "approved")
      .refine((v) => v.commandPrefix === undefined || (v.decision === "approved" && !v.switchToAutoEdit)),
    z.strictObject({}),
  ),
  "session.list": defineChannel(
    "session.list",
    z.strictObject({ workbenchId: workbenchIdSchema.optional() }),
    z.array(sessionSummarySchema),
  ),
  /** Stored bytes per session of the workbench: events, messages, tool calls, diffs and artifacts. */
  "session.sizes": defineChannel(
    "session.sizes",
    z.strictObject({ workbenchId: workbenchIdSchema }),
    z.record(sessionIdSchema, z.number().int().nonnegative()),
  ),
  "session.search": defineChannel(
    "session.search",
    z.strictObject({ query: sessionSearchQuerySchema, workbenchId: workbenchIdSchema.optional() }),
    z.array(sessionSummarySchema),
  ),
  /** Every open workbench, the shown one first, with its running turns and pending requests. */
  "session.activity": defineChannel("session.activity", z.strictObject({}), z.array(sessionActivitySchema)),
  "session.view.set": defineChannel(
    "session.view.set",
    z.strictObject({ session: activitySessionTargetSchema.nullable() }),
    z.strictObject({}),
  ),
  "session.activity.unread": defineChannel(
    "session.activity.unread",
    z.strictObject({}),
    z.array(unreadCompletionSchema).max(unreadCompletionLimit),
  ),
  "session.activity.open": defineChannel(
    "session.activity.open",
    activitySessionTargetSchema.extend({ completionId: z.uuid().optional() }),
    openedActivitySessionSchema.nullable(),
  ),
  "session.activity.readAll": defineChannel(
    "session.activity.readAll",
    z.strictObject({}),
    z.strictObject({}),
  ),
  "session.notification.open": defineChannel(
    "session.notification.open",
    z.strictObject({ token: z.uuid() }),
    openedActivitySessionSchema.extend({ questionId: questionIdSchema.optional() }).nullable(),
  ),
  /** Active turns across every open workbench and the Concurrent turns limit (REQ-FUNC-33cd5f9f). */
  "session.capacity": defineChannel("session.capacity", z.strictObject({}), turnCapacitySchema),
  "session.export": defineChannel(
    "session.export",
    z.strictObject({ sessionId: sessionIdSchema, format: sessionExportFormatSchema }),
    z.strictObject({ exported: z.boolean() }),
  ),
  "session.create": defineChannel(
    "session.create",
    z.strictObject({
      workbenchId: workbenchIdSchema.optional(),
      reuseEmpty: z.boolean().optional(),
      modelRef: modelReferenceSchema.nullable().optional(),
      mode: permissionModeSchema.optional(),
      acknowledged: z.literal(true).optional(),
    }),
    sessionSummarySchema,
  ),
  "session.revision": defineChannel(
    "session.revision",
    z.strictObject({ sessionId: sessionIdSchema }),
    z.strictObject({ seq: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER) }),
  ),
  "session.get": defineChannel(
    "session.get",
    z.strictObject({ sessionId: sessionIdSchema }),
    z.strictObject({
      snapshot: sessionStateSchema,
      seq: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    }),
  ),
  /** The full text of one bounded snapshot field (PERF-06), read from that item's stored event. */
  "session.item.detail": defineChannel(
    "session.item.detail",
    z.strictObject({
      sessionId: sessionIdSchema,
      itemId: z.string().min(1).max(200),
      field: z.enum(["preview", "args", "diff"]),
    }),
    z.strictObject({ text: z.string() }),
  ),
  "wireshark.openFrame": defineChannel(
    "wireshark.openFrame",
    z.strictObject({
      sessionId: sessionIdSchema,
      messageId: z.string().min(1).max(200),
      ref: captureCitationRefSchema,
      filter: captureDisplayFilterSchema.optional(),
    }),
    z.strictObject({ filterAdjusted: z.boolean() }),
  ),
  "session.question.answer": defineChannel(
    "session.question.answer",
    z.strictObject({ ...planScope, questionId: questionIdSchema, reply: questionReplySchema }),
    z.strictObject({}),
  ),
  "session.memory.pending": defineChannel(
    "session.memory.pending",
    z.strictObject(planScope),
    memoryProposalSchema.nullable(),
  ),
  "session.memory.decide": defineChannel(
    "session.memory.decide",
    z.strictObject({ ...planScope, proposalId: memoryProposalIdSchema, decision: memoryDecisionSchema }),
    memoryReceiptSchema,
  ),
  "session.bookmark": defineChannel(
    "session.bookmark",
    z.strictObject({
      sessionId: sessionIdSchema,
      messageId: z.string().min(1).max(200),
      bookmarked: z.boolean(),
    }),
    z.strictObject({}),
  ),
  "session.plan.comment.save": defineChannel(
    "session.plan.comment.save",
    z.discriminatedUnion("action", [
      planCommentChangeSchema.options[0].extend(planScope),
      planCommentChangeSchema.options[1].extend(planScope),
      planCommentChangeSchema.options[2].extend(planScope),
    ]),
    z.strictObject({}),
  ),
  "session.plan.comment.delete": defineChannel(
    "session.plan.comment.delete",
    planCommentDeleteSchema.extend(planScope),
    z.strictObject({}),
  ),
  "session.plan.review": defineChannel(
    "session.plan.review",
    planReviewRequestSchema.extend(planScope),
    z.strictObject({
      reviewId: planFeedbackIdSchema,
      turnId: planFeedbackIdSchema,
      messageId: planFeedbackIdSchema,
    }),
  ),
  "session.plan.review.restore": defineChannel(
    "session.plan.review.restore",
    planReviewRestoreSchema.extend(planScope),
    z.strictObject({}),
  ),
  /** Removes the named bookmarks, or every bookmark of the session, atomically; messages stay. */
  "session.bookmarks.remove": defineChannel(
    "session.bookmarks.remove",
    z.union([
      z.strictObject({
        sessionId: sessionIdSchema,
        messageIds: z.array(z.string().min(1).max(200)).min(1).max(10000),
      }),
      z.strictObject({ sessionId: sessionIdSchema, all: z.literal(true) }),
    ]),
    z.strictObject({}),
  ),
  /** Sets (or clears with null) a session-scope Advanced value (REQ-DATA-96ef3dd6). */
  "session.advanced.set": defineChannel(
    "session.advanced.set",
    z.strictObject({
      sessionId: sessionIdSchema,
      key: z.string().min(1).max(64),
      value: z.union([z.number(), z.boolean()]).nullable(),
    }),
    z.strictObject({}),
  ),
  /** The latest prepared chat request's prompt text, blocks and offered tools; null before one in this process. */
  "session.context.prompt": defineChannel(
    "session.context.prompt",
    z.strictObject({ sessionId: sessionIdSchema }),
    z
      .strictObject({
        system: z.string().max(16_000_000),
        sections: z
          .array(
            z.strictObject({
              kind: z.enum(["rules", "workbench", "skills", "programs", "environment", "machine", "bypass"]),
              start: z.number().int().nonnegative(),
              end: z.number().int().nonnegative(),
            }),
          )
          .max(64)
          .optional(),
        tools: z
          .array(
            z.strictObject({
              name: z.string().max(200),
              description: z.string().max(1_000_000),
              parameters: z.record(z.string(), z.unknown()),
            }),
          )
          .max(2000),
      })
      .nullable(),
  ),
  /** Summarize an idle session's history now, regardless of the trigger. */
  "session.compact": defineChannel(
    "session.compact",
    z.strictObject({ sessionId: sessionIdSchema }),
    z.strictObject({ status: z.enum(["none", "completed", "unavailable", "failed"]) }),
  ),
  "session.rename": defineChannel(
    "session.rename",
    z.strictObject({ sessionId: sessionIdSchema, title: z.string().trim().min(1).max(60) }),
    sessionSummarySchema,
  ),
  "session.archive.set": defineChannel(
    "session.archive.set",
    z.strictObject({ sessionId: sessionIdSchema, archived: z.boolean() }),
    sessionSummarySchema,
  ),
  "session.move": defineChannel(
    "session.move",
    z.strictObject({
      workbenchId: workbenchIdSchema,
      sessionId: sessionIdSchema,
      offset: z.union([z.literal(-1), z.literal(1)]),
    }),
    z.strictObject({}),
  ),
  "session.delete": defineChannel(
    "session.delete",
    z.strictObject({ sessionId: sessionIdSchema }),
    z.strictObject({}),
  ),
  "session.image.attach": defineChannel(
    "session.image.attach",
    z.strictObject({
      workbenchId: workbenchIdSchema,
      sessionId: sessionIdSchema,
      source: composerImageSourceSchema,
    }),
    composerImageSchema,
  ),
  "session.image.capability": defineChannel(
    "session.image.capability",
    z.strictObject({
      workbenchId: workbenchIdSchema,
      sessionId: sessionIdSchema,
      modelRef: modelReferenceSchema.nullable().optional(),
    }),
    z.strictObject({ acceptsImages: z.boolean() }),
  ),
  "session.send": defineChannel(
    "session.send",
    z
      .strictObject({
        sessionId: sessionIdSchema,
        text: z.string(),
        images: messageImagesSchema.optional(),
        configuration: turnConfigurationSchema.optional(),
      })
      .refine(({ text, images }) => text.trim().length > 0 || !!images?.length),
    z.strictObject({ turnId: z.string().min(1), messageId: z.string().min(1) }),
  ),
  "session.stop": defineChannel(
    "session.stop",
    z.strictObject({ sessionId: sessionIdSchema }),
    z.strictObject({ stopped: z.boolean() }),
  ),
  "session.reasoning.get": defineChannel(
    "session.reasoning.get",
    z.strictObject({ sessionId: sessionIdSchema, modelRef: modelReferenceSchema.nullable().optional() }),
    z.strictObject({
      modelRef: modelReferenceSchema,
      options: z.array(reasoningOptionSchema).max(16),
      selected: reasoningOptionSchema.nullable(),
    }),
  ),
  "session.reasoning.set": defineChannel(
    "session.reasoning.set",
    z.strictObject({
      sessionId: sessionIdSchema,
      modelRef: modelReferenceSchema,
      reasoning: reasoningOptionSchema.nullable(),
    }),
    z.strictObject({
      modelRef: modelReferenceSchema,
      options: z.array(reasoningOptionSchema).max(16),
      selected: reasoningOptionSchema.nullable(),
    }),
  ),
  "session.model.set": defineChannel(
    "session.model.set",
    z.strictObject({ sessionId: sessionIdSchema, modelRef: modelReferenceSchema.nullable() }),
    sessionSummarySchema,
  ),
  "session.mode.set": defineChannel(
    "session.mode.set",
    z.strictObject({
      sessionId: sessionIdSchema,
      mode: permissionModeSchema,
      acknowledged: z.literal(true).optional(),
    }),
    sessionSummarySchema,
  ),
  "providers.discover": defineChannel(
    "providers.discover",
    providerDiscoveryRequestSchema,
    providerDiscoverySchema,
  ),
  "providers.presets.discover": defineChannel(
    "providers.presets.discover",
    curatedDiscoveryRequestSchema,
    curatedDiscoverySchema,
  ),
  "providers.image.capability": defineChannel(
    "providers.image.capability",
    z.strictObject({ modelRef: modelReferenceSchema.nullable() }),
    z.strictObject({ acceptsImages: z.boolean() }),
  ),
  "providers.models": defineChannel("providers.models", providerModelsRequestSchema, providerCatalogSchema),
  "providers.test": defineChannel("providers.test", providerTestRequestSchema, providerTestResultSchema),
  "providers.list": defineChannel("providers.list", z.strictObject({}), providerListSchema),
  "providers.openaiRateLimits": defineChannel(
    "providers.openaiRateLimits",
    openAiRateLimitsRequestSchema,
    openAiRateLimitsSchema,
  ),
  "providers.minimaxQuota": defineChannel(
    "providers.minimaxQuota",
    z.strictObject({ id: customProviderIdSchema, observationId: z.uuid() }),
    miniMaxQuotaSchema,
  ),
  "providers.save": defineChannel("providers.save", providerSaveSchema, providerSaveResultSchema),
  "providers.remove": defineChannel("providers.remove", providerRemoveSchema, z.strictObject({})),
  "providers.models.enable": defineChannel(
    "providers.models.enable",
    providerModelsEnableSchema,
    z.strictObject({}),
  ),
  "app.info": defineChannel("app.info", z.strictObject({}), appInfoSchema),
  "help.list": defineChannel("help.list", helpListRequestSchema, z.array(helpPageSummarySchema).max(256)),
  "help.read": defineChannel("help.read", helpReadRequestSchema, helpPageSchema),
  "dictation.get": defineChannel("dictation.get", z.strictObject({}), dictationSnapshotSchema),
  "dictation.change": defineChannel("dictation.change", dictationChangeSchema, dictationSnapshotSchema),
  /** Install one model from an archive the user picks in Desktop main's file dialog. */
  "dictation.installFile": defineChannel(
    "dictation.installFile",
    z.strictObject({ id: dictationModelIdSchema }),
    dictationSnapshotSchema,
  ),
  "dictation.begin": defineChannel("dictation.begin", dictationJobSchema, dictationBeginSchema),
  "dictation.recording": defineChannel("dictation.recording", dictationJobSchema, dictationRecordingSchema),
  "dictation.finish": defineChannel("dictation.finish", dictationSubmitSchema, dictationOutcomeSchema),
  "dictation.cancel": defineChannel("dictation.cancel", dictationJobSchema, z.strictObject({})),
  "app.settings.get": defineChannel("app.settings.get", z.strictObject({}), settingsSnapshotSchema),
  "notificationSounds.list": defineChannel(
    "notificationSounds.list",
    z.strictObject({}),
    z.array(importedNotificationSoundSchema),
  ),
  "notificationSounds.import": defineChannel(
    "notificationSounds.import",
    z.strictObject({}),
    notificationSoundImportResultSchema.nullable(),
  ),
  "notificationSounds.read": defineChannel(
    "notificationSounds.read",
    z.strictObject({ id: importedNotificationSoundIdSchema }),
    z.strictObject({ wav: z.base64().max(4 * Math.ceil(notificationSoundMaxBytes / 3)) }).nullable(),
  ),
  "chatImport.list": defineChannel("chatImport.list", z.strictObject({}), chatImportCatalogSchema),
  "chatImport.chooseSource": defineChannel(
    "chatImport.chooseSource",
    z.strictObject({ source: chatImportSourceSchema }),
    chatImportCatalogSchema.nullable(),
  ),
  "chatImport.import": defineChannel("chatImport.import", chatImportRequestSchema, chatImportResultSchema),
  "commands.shells": defineChannel(
    "commands.shells",
    z.strictObject({}),
    z
      .array(commandShellOptionSchema)
      .length(4)
      .refine((options) => new Set(options.map((option) => option.id)).size === 4),
  ),
  "app.settings.update": defineChannel("app.settings.update", settingsPatchSchema, settingsSnapshotSchema),
  "app.settings.delegatedFullAccess.get": defineChannel(
    "app.settings.delegatedFullAccess.get",
    z.strictObject({}),
    z.strictObject({ enabled: z.boolean() }),
  ),
  "app.settings.delegatedFullAccess.set": defineChannel(
    "app.settings.delegatedFullAccess.set",
    z.discriminatedUnion("enabled", [
      z.strictObject({ enabled: z.literal(true), acknowledged: z.literal(true) }),
      z.strictObject({ enabled: z.literal(false) }),
    ]),
    z.strictObject({ enabled: z.boolean() }),
  ),
  "app.chooseFolder": defineChannel(
    "app.chooseFolder",
    // `start` is only where the dialog opens; the picked folder is still validated by its caller.
    z.strictObject({ start: z.string().min(1).max(4096).optional() }),
    z.strictObject({ folder: z.string().min(1).nullable() }),
  ),
  "workbench.inspect": defineChannel(
    "workbench.inspect",
    z.strictObject({ folder: z.string().min(1) }),
    workbenchInspectionSchema,
  ),
  "workbench.create": defineChannel("workbench.create", workbenchCreateSchema, workbenchSnapshotSchema),
  "workbench.scanDocs": defineChannel(
    "workbench.scanDocs",
    z.strictObject({ folder: z.string().min(1), gitignore: z.boolean() }),
    documentScanSchema,
  ),
  "workbench.previewDocs": defineChannel(
    "workbench.previewDocs",
    z.strictObject({
      folder: z.string().min(1),
      include: z.array(z.string()).max(1000),
      exclude: z.array(z.string()).max(1000),
      gitignore: z.boolean(),
      maxFileMB: workbenchDocsSchema.shape.maxFileMB,
      maxFiles: workbenchDocsSchema.shape.maxFiles.unwrap(),
    }),
    documentPreviewSchema,
  ),
  "workbench.relativeFolder": defineChannel(
    "workbench.relativeFolder",
    z.strictObject({ root: z.string().min(1), folder: z.string().min(1) }),
    z.strictObject({ path: z.string().min(1) }),
  ),
  "workbench.open": defineChannel(
    "workbench.open",
    z.strictObject({ folder: z.string().min(1) }),
    workbenchSnapshotSchema,
  ),
  "workbench.close": defineChannel("workbench.close", z.strictObject({}), z.strictObject({})),
  "workbench.storage": defineChannel(
    "workbench.storage",
    z.strictObject({ workbenchId: workbenchIdSchema }),
    z.strictObject({ workbenchId: workbenchIdSchema, bytes: z.number().int().nonnegative() }),
  ),
  "workbench.recent": defineChannel(
    "workbench.recent",
    z.strictObject({
      remove: z.string().min(1).optional(),
      pin: z.strictObject({ folder: z.string().min(1), value: z.boolean() }).optional(),
      move: z
        .strictObject({ folder: z.string().min(1), offset: z.union([z.literal(-1), z.literal(1)]) })
        .optional(),
      reveal: z.string().min(1).optional(),
    }),
    z.array(recentWorkbenchStateSchema),
  ),
  "workbench.config.get": defineChannel("workbench.config.get", z.strictObject({}), workbenchSnapshotSchema),
  "workbench.memory.list": defineChannel(
    "workbench.memory.list",
    documentIndexScopeSchema.extend({
      query: memoryQuerySchema.optional(),
      page: memoryPageSchema.optional(),
    }),
    memoryDisplayListSchema,
  ),
  "workbench.memory.get": defineChannel(
    "workbench.memory.get",
    documentIndexScopeSchema.extend({ noteId: memoryNoteIdSchema }),
    memoryDisplayNoteSchema,
  ),
  "workbench.memory.update": defineChannel(
    "workbench.memory.update",
    documentIndexScopeSchema.extend({
      noteId: memoryNoteIdSchema,
      revision: memoryNoteRevisionSchema,
      draft: memoryNoteInputSchema,
    }),
    memoryDisplayNoteSchema,
  ),
  "workbench.memory.delete": defineChannel(
    "workbench.memory.delete",
    documentIndexScopeSchema.extend({ noteId: memoryNoteIdSchema, revision: memoryNoteRevisionSchema }),
    z.strictObject({}),
  ),
  "workbench.memory.reset": defineChannel(
    "workbench.memory.reset",
    documentIndexScopeSchema.extend({ expectedCount: memoryResetCountSchema }),
    z.strictObject({ deleted: memoryResetCountSchema }),
  ),
  "workbench.memory.source": defineChannel(
    "workbench.memory.source",
    documentIndexScopeSchema.extend({ noteId: memoryNoteIdSchema }),
    z.strictObject({ sessionId: sessionIdSchema }).nullable(),
  ),
  /** The system prompt the open workbench's host builds for draft roles and WORKBENCH.md; records nothing. */
  "workbench.prompt.preview": defineChannel(
    "workbench.prompt.preview",
    z.strictObject({
      workbenchId: workbenchIdSchema.optional(),
      mode: permissionModeSchema,
      roles: promptRolesSchema,
      pinned: z.string().max(1_048_576),
      /** The draft's Environment context: the preview collects a machine snapshot (REQ-UX-843f200d). */
      environment: z.boolean(),
    }),
    z.strictObject({ system: z.string().max(16_000_000) }),
  ),
  "workbench.config.update": defineChannel(
    "workbench.config.update",
    z
      .strictObject({
        patch: workbenchPatchSchema,
        workbenchId: workbenchIdSchema.optional(),
        embeddingSwitch: embeddingSwitchApprovalSchema.optional(),
        removeCommandPrefixes: commandPrefixIdsSchema.optional(),
        addAdditionalFolders: commandPrefixIdsSchema.optional(),
        removeAdditionalFolders: commandPrefixIdsSchema.optional(),
      })
      .refine(
        (value) =>
          (!value.embeddingSwitch ||
            (value.workbenchId !== undefined && value.patch.embeddings !== undefined)) &&
          (!value.removeCommandPrefixes?.length ||
            (value.workbenchId !== undefined && value.patch.agent?.allowed_commands === undefined)) &&
          (!(value.addAdditionalFolders?.length || value.removeAdditionalFolders?.length) ||
            (value.workbenchId !== undefined && value.patch.additional_folders === undefined)),
      ),
    configSnapshotSchema,
  ),
  "workbench.additionalFolders.list": defineChannel(
    "workbench.additionalFolders.list",
    z.strictObject({ workbenchId: workbenchIdSchema }),
    z.array(commandPrefixDisplaySchema).max(64),
  ),
  "workbench.additionalFolders.choose": defineChannel(
    "workbench.additionalFolders.choose",
    z.strictObject({ workbenchId: workbenchIdSchema }),
    commandPrefixDisplaySchema.nullable(),
  ),
  "workbench.commandPrefixes.list": defineChannel(
    "workbench.commandPrefixes.list",
    z.strictObject({ workbenchId: workbenchIdSchema }),
    z.array(commandPrefixDisplaySchema).max(100),
  ),
  "workbench.pinned.get": defineChannel("workbench.pinned.get", z.strictObject({}), pinnedSchema),
  "workbench.pinned.update": defineChannel(
    "workbench.pinned.update",
    z.strictObject({ content: z.string(), workbenchId: workbenchIdSchema.optional() }),
    pinnedSchema,
  ),
  "workbench.files": defineChannel(
    "workbench.files",
    z.strictObject({ query: z.string().max(1024) }),
    // truncated: more files match than the 50 listed (or the search stopped early); typing more narrows it.
    z.strictObject({ paths: z.array(z.string().min(1)).max(50), truncated: z.boolean() }),
  ),
} as const;
export type Channel = keyof typeof channels;
export type Request<C extends Channel> = z.input<(typeof channels)[C]["request"]>;
export type Response<C extends Channel> = z.output<(typeof channels)[C]["response"]>;
export type AppInfo = Response<"app.info">;
export type InvokeResult<C extends Channel> =
  | { ok: true; value: Response<C> }
  | { ok: false; error: VeraError };

export function isChannel(value: unknown): value is Channel {
  return typeof value === "string" && Object.hasOwn(channels, value);
}
export function resultSchema<C extends Channel>(channel: C): z.ZodType<InvokeResult<C>> {
  return z.discriminatedUnion("ok", [
    z.strictObject({ ok: z.literal(true), value: channels[channel].response }),
    z.strictObject({ ok: z.literal(false), error: veraErrorSchema }),
  ]) as z.ZodType<InvokeResult<C>>;
}
