import {
  type CommandPrefixDisplay,
  documentVolumeLimitFor,
  type EmbeddingModelId,
  embeddingModelIds,
  memoryPreferenceSchema,
  questionTimeoutLimits,
  resolveMemoryEnabled,
  type WorkbenchConfig,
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
import { useSettingsSnapshot } from "../hooks/use-preferences.js";
import { MemoryNotes } from "./memory-notes.js";
import { ModelSelect } from "./model-select.js";
import { PermissionPicker } from "./permission-picker.js";
import { WorkbenchAdvanced } from "./workbench-advanced.js";
import { WorkbenchCommandPrefixes } from "./workbench-command-prefixes.js";
import { WorkbenchDocuments } from "./workbench-documents.js";
import { WorkbenchFolders } from "./workbench-folders.js";
import { WorkbenchInterface } from "./workbench-interface.js";
import { WorkbenchPlugins } from "./workbench-plugins.js";
import { WorkbenchPrivacy } from "./workbench-privacy.js";
import { WorkbenchCoreTools } from "./workbench-tools.js";

export const configSections = [
  "general",
  "interface",
  "instructions",
  "documents",
  "embeddings",
  "agent",
  "skills",
  "tools",
  "plugins",
  "privacy",
  "advanced",
] as const;
export type ConfigSection = (typeof configSections)[number];

/**
 * The workbench configuration sections shared by New Workbench (an unsaved draft) and the
 * workbench editor (the open workbench). Callers own the draft and how it is saved.
 */
export function WorkbenchConfigForm({
  label,
  config,
  setConfig,
  instructions,
  setInstructions,
  folder,
  nameField = true,
  readOnly = false,
  disabled = false,
  instructionsReadOnly = false,
  notices,
  instructionsNotice,
  skills,
  browsePlugins,
  workbenchId,
  indexLease,
  openMemorySource,
  shown = true,
  general,
  locked = false,
  request,
  addedFolders = [],
  removedFolders = [],
  changeFolders,
  removedCommandPrefixes = [],
  removeCommandPrefix,
  advanced = false,
}: {
  /** Shows the Advanced section (Show advanced settings is on; Edit workbench only). */
  advanced?: boolean;
  label: string;
  config: WorkbenchConfig;
  setConfig: Dispatch<SetStateAction<WorkbenchConfig>>;
  instructions: string;
  setInstructions: (value: string) => void;
  folder: string;
  nameField?: boolean;
  readOnly?: boolean;
  disabled?: boolean;
  instructionsReadOnly?: boolean;
  notices?: ReactNode;
  instructionsNotice?: ReactNode;
  skills: ReactNode;
  browsePlugins?: (() => void) | undefined;
  workbenchId?: string | undefined;
  indexLease?: number | undefined;
  openMemorySource?: ((id: string) => void) | undefined;
  shown?: boolean;
  /** Fields shown first in General (New workbench: folder and name). */
  general?: ReactNode;
  /** Only General is available, e.g. until New workbench has a folder. */
  locked?: boolean;
  /** Shows this section; a new request object switches to it again (Docs tab "Edit exclusions"). */
  request?: { section: ConfigSection } | undefined;
  addedFolders?: readonly CommandPrefixDisplay[];
  removedFolders?: readonly string[];
  changeFolders?: (added: CommandPrefixDisplay[], removed: string[]) => void;
  removedCommandPrefixes?: readonly string[];
  removeCommandPrefix?: (id: string) => void;
}) {
  const { t } = useTranslation();
  const sectionHeadingId = useId();
  const overlapErrorId = useId();
  const memoryHeadingId = useId();
  const invalidOverlap = config.embeddings.overlap >= config.embeddings.chunkSize;
  const questionToggleId = useId();
  const questionTimeout = config.agent.question_timeout_minutes;
  // The draft's Document volume warning over the application one (REQ-UX-d64e808a).
  const appSettings = useSettingsSnapshot().data?.settings;
  const appAdvanced = appSettings?.advanced;
  const volumeLimit = documentVolumeLimitFor({ workbench: config.advanced, app: appAdvanced });
  const embeddingModelLabels: Record<EmbeddingModelId, string> = {
    "Xenova/bge-small-en-v1.5": t("projects.embeddingBge"),
    "Xenova/multilingual-e5-small": t("projects.embeddingE5"),
  };
  const labels = {
    general: t("projects.general"),
    interface: t("projects.interface"),
    documents: t("projects.documents"),
    agent: t("projects.agent"),
    instructions: t("projects.instructions"),
    tools: t("projects.tools"),
    skills: t("projects.skills"),
    embeddings: t("projects.indexing"),
    plugins: t("projects.plugins"),
    privacy: t("settings.data"),
    advanced: t("settings.advanced"),
  };
  const [section, setSection] = useState<ConfigSection>(request?.section ?? "general");
  const content = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!request) return;
    setSection(request.section);
    if (content.current) content.current.scrollTop = 0;
  }, [request]);
  const instructionsInput = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (section === "instructions" && !disabled) instructionsInput.current?.focus();
  }, [section, disabled]);
  const toggleTool = (name: string, allowed: boolean) =>
    setConfig((current) => ({
      ...current,
      tools: {
        ...current.tools,
        disabled: allowed
          ? current.tools.disabled.filter((entry) => entry !== name)
          : [...current.tools.disabled.filter((entry) => entry !== name), name],
      },
    }));
  return (
    <div className="workbench-editor-layout">
      <nav aria-label={label}>
        {configSections
          .filter((key) => key !== "advanced" || advanced)
          .map((key) => (
            <button
              key={key}
              type="button"
              aria-current={section === key ? "page" : undefined}
              data-project-section={key}
              disabled={locked && key !== "general"}
              onClick={() => {
                setSection(key);
                if (content.current) content.current.scrollTop = 0;
              }}
            >
              {labels[key]}
            </button>
          ))}
      </nav>
      <section
        ref={content}
        className="workbench-editor-content"
        data-workbench-section={section}
        aria-labelledby={sectionHeadingId}
      >
        <h3 id={sectionHeadingId} className="workbench-settings-heading">
          {labels[section]}
        </h3>
        {notices}
        <fieldset disabled={(readOnly && section !== "instructions" && section !== "plugins") || disabled}>
          {section === "interface" && <WorkbenchInterface config={config} setConfig={setConfig} />}
          {section === "advanced" && advanced && (
            <WorkbenchAdvanced
              config={config}
              setConfig={setConfig}
              disabled={disabled || readOnly}
              saved={workbenchId ? { workbenchId, readOnly } : undefined}
            />
          )}
          {section === "privacy" && (
            <WorkbenchPrivacy
              key={workbenchId ?? folder}
              config={config}
              setConfig={setConfig}
              disabled={disabled || readOnly}
            />
          )}
          {section === "general" && (
            <>
              {general}
              {nameField && (
                <label className="workbench-setting-row">
                  {t("projects.name")}
                  <input
                    data-project-name
                    maxLength={80}
                    value={config.name}
                    onChange={(e) => setConfig({ ...config, name: e.target.value })}
                  />
                </label>
              )}
              {!general && (
                <div className="workbench-setting-row">
                  <span>{t("create.folder")}</span>
                  <span className="path-text">{folder}</span>
                </div>
              )}
              <label className="workbench-setting-row workbench-description">
                {t("projects.description")}
                <textarea
                  value={config.description ?? ""}
                  onChange={(e) => setConfig({ ...config, description: e.target.value })}
                />
              </label>
              {workbenchId && changeFolders && (
                <WorkbenchFolders
                  workbenchId={workbenchId}
                  added={addedFolders}
                  removed={removedFolders}
                  change={changeFolders}
                  disabled={disabled || readOnly}
                />
              )}
            </>
          )}
          {section === "documents" && (
            <WorkbenchDocuments
              key={folder}
              folder={folder}
              docs={config.docs}
              setDocs={(docs) => setConfig((current) => ({ ...current, docs }))}
              disabled={disabled || readOnly}
              volumeLimit={volumeLimit}
            />
          )}
          {section === "agent" && (
            <div className="workbench-agent-settings">
              <div className="workbench-setting-rows">
                <label htmlFor="project-model" className="workbench-setting-row">
                  <span>{t("projects.model")}</span>
                  <ModelSelect
                    id="project-model"
                    disabled={disabled || readOnly}
                    value={config.agent.model}
                    change={(model) =>
                      setConfig((current) => ({ ...current, agent: { ...current.agent, model } }))
                    }
                  />
                </label>
                <PermissionPicker
                  mode={config.agent.permission_mode}
                  disabled={disabled || readOnly}
                  label={t("projects.permissions")}
                  change={(permission_mode) =>
                    setConfig((current) => ({ ...current, agent: { ...current.agent, permission_mode } }))
                  }
                />
              </div>
              <div className="workbench-setting-rows workbench-settings-group">
                <label className="workbench-setting-row">
                  <span>{t("chatDetail.label")}</span>
                  <select
                    data-chat-detail
                    value={config.chat.detail}
                    onChange={(e) =>
                      setConfig((current) => ({
                        ...current,
                        chat: {
                          ...current.chat,
                          detail: e.target.value as WorkbenchConfig["chat"]["detail"],
                        },
                      }))
                    }
                  >
                    <option value="verbose">{t("chatDetail.verbose")}</option>
                    <option value="normal">{t("chatDetail.normal")}</option>
                    <option value="minimal">{t("chatDetail.minimal")}</option>
                  </select>
                </label>
                <label className="workbench-setting-row">
                  <span>{t("nextSteps.preference")}</span>
                  <select
                    value={config.chat.suggest_next_steps ?? "inherit"}
                    onChange={(event) => {
                      const suggest_next_steps = event.target
                        .value as WorkbenchConfig["chat"]["suggest_next_steps"];
                      setConfig((current) => ({ ...current, chat: { ...current.chat, suggest_next_steps } }));
                    }}
                  >
                    <option value="inherit">{t("nextSteps.inherit")}</option>
                    <option value="on">{t("nextSteps.on")}</option>
                    <option value="off">{t("nextSteps.off")}</option>
                  </select>
                </label>
                <div className="workbench-question-setting workbench-setting-row">
                  <label htmlFor={questionToggleId}>{t("question.timeoutEnabled")}</label>
                  <div className="workbench-question-controls">
                    <input
                      id={questionToggleId}
                      type="checkbox"
                      role="switch"
                      aria-checked={questionTimeout != null}
                      checked={questionTimeout != null}
                      onChange={(event) => {
                        const question_timeout_minutes = event.currentTarget.checked
                          ? questionTimeoutLimits.initial
                          : null;
                        setConfig((current) => ({
                          ...current,
                          agent: { ...current.agent, question_timeout_minutes },
                        }));
                      }}
                    />
                    <input
                      aria-label={t("question.timeoutMinutes")}
                      type="number"
                      disabled={questionTimeout == null}
                      min={questionTimeoutLimits.min}
                      max={questionTimeoutLimits.max}
                      step={1}
                      value={
                        Number.isNaN(questionTimeout)
                          ? ""
                          : (questionTimeout ?? questionTimeoutLimits.initial)
                      }
                      onChange={(event) => {
                        const question_timeout_minutes = event.currentTarget.valueAsNumber;
                        setConfig((current) => ({
                          ...current,
                          agent: { ...current.agent, question_timeout_minutes },
                        }));
                      }}
                    />
                    <span aria-hidden="true">{t("question.timeoutUnit")}</span>
                  </div>
                </div>
              </div>
              {workbenchId && removeCommandPrefix && (
                <WorkbenchCommandPrefixes
                  workbenchId={workbenchId}
                  removed={removedCommandPrefixes}
                  disabled={disabled || readOnly}
                  remove={removeCommandPrefix}
                />
              )}
            </div>
          )}
          {section === "instructions" && (
            <>
              {instructionsNotice}
              <label>
                <code>WORKBENCH.md</code>
                <textarea
                  ref={instructionsInput}
                  id="pinned-content"
                  readOnly={readOnly || instructionsReadOnly}
                  className="project-instructions"
                  data-project-instructions
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                />
              </label>
            </>
          )}
          {section === "tools" && (
            <WorkbenchCoreTools
              disabled={config.tools.disabled}
              modelRef={config.agent.model}
              toggle={toggleTool}
            />
          )}
          {section === "embeddings" && (
            <div className="index-columns">
              <div className="index-card">
                <h4>{t("projects.embeddingsGroup")}</h4>
                <label>
                  {t("projects.embeddingModel")}
                  <select
                    value={config.embeddings.model}
                    onChange={(event) => {
                      const model = embeddingModelIds.find((id) => id === event.target.value);
                      if (model)
                        setConfig((current) => ({
                          ...current,
                          embeddings: { ...current.embeddings, model },
                        }));
                    }}
                  >
                    {embeddingModelIds.map((model) => (
                      <option value={model} key={model}>
                        {embeddingModelLabels[model]}
                      </option>
                    ))}
                  </select>
                </label>
                {/* Chunk size and overlap share a row, level with Results per search. */}
                <div className="index-number-row">
                  <label>
                    {t("projects.chunkSize")}
                    <input
                      type="number"
                      min={200}
                      max={1400}
                      data-project-chunk
                      value={config.embeddings.chunkSize}
                      onChange={(e) =>
                        setConfig({
                          ...config,
                          embeddings: { ...config.embeddings, chunkSize: Number(e.target.value) },
                        })
                      }
                    />
                  </label>
                  <label>
                    {t("projects.overlap")}
                    <input
                      type="number"
                      min={0}
                      max={Math.min(600, config.embeddings.chunkSize - 1)}
                      aria-invalid={invalidOverlap || undefined}
                      aria-describedby={invalidOverlap ? overlapErrorId : undefined}
                      data-project-overlap
                      value={config.embeddings.overlap}
                      onChange={(e) =>
                        setConfig({
                          ...config,
                          embeddings: { ...config.embeddings, overlap: Number(e.target.value) },
                        })
                      }
                    />
                  </label>
                </div>
                {invalidOverlap && (
                  <p role="alert" id={overlapErrorId}>
                    {t("projects.overlapInvalid")}
                  </p>
                )}
              </div>
              <div className="index-card">
                <h4>{t("retrieval.title")}</h4>
                <label>
                  {t("retrieval.mode")}
                  <select
                    data-retrieval-mode
                    value={config.retrieval.mode}
                    onChange={(e) =>
                      setConfig((current) => ({
                        ...current,
                        retrieval: {
                          ...current.retrieval,
                          mode: e.target.value as WorkbenchConfig["retrieval"]["mode"],
                        },
                      }))
                    }
                  >
                    <option value="hybrid">{t("retrieval.hybrid")}</option>
                    <option value="keyword">{t("retrieval.keyword")}</option>
                    <option value="semantic">{t("retrieval.semantic")}</option>
                  </select>
                </label>
                <label>
                  {t("retrieval.results")}
                  <input
                    type="number"
                    min={1}
                    max={20}
                    data-retrieval-results
                    value={config.retrieval.results}
                    onChange={(e) =>
                      setConfig((current) => ({
                        ...current,
                        retrieval: { ...current.retrieval, results: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
              </div>
            </div>
          )}
          {section === "plugins" && shown && (
            <WorkbenchPlugins
              browsePlugins={browsePlugins}
              workbenchId={workbenchId}
              readOnly={readOnly}
              disabled={disabled}
              enabled={config.plugins.enabled}
              disabledTools={config.tools.disabled}
              toggleTool={toggleTool}
              toggle={(id, selected) =>
                setConfig((current) => ({
                  ...current,
                  plugins: {
                    ...current.plugins,
                    enabled: selected
                      ? [...new Set([...current.plugins.enabled, id])]
                      : current.plugins.enabled.filter((entry) => entry !== id),
                  },
                }))
              }
            />
          )}
        </fieldset>
        {section === "privacy" && indexLease !== undefined && (
          <section className="workbench-settings-group" aria-labelledby={memoryHeadingId}>
            <h4 id={memoryHeadingId}>{t("memory.title")}</h4>
            <label className="workbench-setting-row">
              {t("memory.agentAccess")}
              <select
                disabled={disabled || readOnly}
                value={config.memory ?? "inherit"}
                onChange={(event) => {
                  const memory = memoryPreferenceSchema.parse(event.currentTarget.value);
                  setConfig((current) => ({ ...current, memory }));
                }}
              >
                <option value="inherit">
                  {resolveMemoryEnabled(appSettings?.memoryEnabled, "inherit")
                    ? t("memory.inheritOn")
                    : t("memory.inheritOff")}
                </option>
                <option value="on">{t("memory.on")}</option>
                <option value="off">{t("memory.off")}</option>
              </select>
            </label>
            {shown && workbenchId && openMemorySource && (
              <MemoryNotes
                key={`${workbenchId}/${indexLease}`}
                workbenchId={workbenchId}
                indexLease={indexLease}
                readOnly={readOnly}
                openSource={openMemorySource}
              />
            )}
          </section>
        )}
        {section === "skills" && skills}
      </section>
    </div>
  );
}
