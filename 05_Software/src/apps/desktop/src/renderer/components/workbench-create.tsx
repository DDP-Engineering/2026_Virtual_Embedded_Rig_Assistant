import { useQueryClient } from "@tanstack/react-query";
import {
  documentFolderPattern,
  pinnedContextLimit,
  questionTimeoutMinutesSchema,
  type WorkbenchConfig,
  type WorkbenchInspection,
  type WorkbenchSnapshot,
  workbenchDocsSchema,
  workbenchPatchSchema,
  workbenchSchema,
  workbenchTemplate,
} from "@vera/shared";
import { Fragment, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../api/index.js";
import { ErrorMessage } from "./error-message.js";
import { Pager, usePaged } from "./pager.js";
import { WorkbenchConfigForm } from "./workbench-config-form.js";

/** Defaults for the draft; the real identity is assigned when the workbench is created. */
const draftDefaults = () => workbenchSchema.parse({ format: 1, id: `wb_0${"0".repeat(25)}`, name: "draft" });
const lines = (value: readonly string[]) => value.map((s) => s.trim()).filter(Boolean);

/**
 * A folder path that wraps after its separators, not inside a folder name (F9); a single name longer
 * than the line still breaks, as a last resort.
 */
function WrappingPath({ path }: { path: string }) {
  let offset = 0;
  return (
    <>
      {path.split(/(?<=[\\/])/).map((part) => {
        const start = offset;
        offset += part.length;
        return (
          <Fragment key={start}>
            {start > 0 && <wbr />}
            {part}
          </Fragment>
        );
      })}
    </>
  );
}

export function WorkbenchCreate({
  created,
  busy = false,
  shown = true,
  folder,
}: {
  created: (snapshot: WorkbenchSnapshot) => void;
  /** A folder chosen elsewhere (Open Workbench on a folder that is not a workbench yet); each request adopts it. */
  folder?: { path: string; request: number } | undefined;
  busy?: boolean;
  /** While hidden the draft is kept but its fields are not rendered, so element ids stay unique. */
  shown?: boolean;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [inspection, setInspection] = useState<WorkbenchInspection>();
  const [name, setName] = useState("");
  const [config, setConfig] = useState<WorkbenchConfig>(draftDefaults);
  const [instructions, setInstructions] = useState<string>();
  const [skillsDisabled, setSkillsDisabled] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>();
  const skillsPage = usePaged(inspection?.skills ?? []);
  const disabled = pending || busy;
  // An invalid limit in Documents & RAG keeps Create off until it is corrected.
  const valid =
    workbenchDocsSchema.safeParse(config.docs).success &&
    workbenchPatchSchema.safeParse({ embeddings: config.embeddings, retrieval: config.retrieval }).success &&
    questionTimeoutMinutesSchema.optional().safeParse(config.agent.question_timeout_minutes).success;
  async function perform(action: () => Promise<void>) {
    if (disabled) return;
    setPending(true);
    setError(undefined);
    try {
      await action();
    } catch (failure) {
      setError(failure);
    } finally {
      setPending(false);
    }
  }
  const nameTyped = useRef(false);
  /** Inspect a chosen folder and take it as the draft's folder. */
  async function adopt(chosen: string) {
    const found = await api.invoke("workbench.inspect", { folder: chosen });
    if (!found.existing) {
      // Detected documentation folders become the draft selection; none, or a failed scan
      // (shown again in the Documents section), keeps the defaults.
      const scan = await client
        .fetchQuery({
          queryKey: ["workbench.scanDocs", found.folder, config.docs.gitignore],
          queryFn: () =>
            api.invoke("workbench.scanDocs", {
              folder: found.folder,
              gitignore: config.docs.gitignore,
            }),
          staleTime: 0,
        })
        .catch(() => undefined);
      setConfig((current) => ({
        ...current,
        docs: {
          ...current.docs,
          include: scan?.folders.length
            ? scan.folders.map((entry) => documentFolderPattern(entry.path))
            : draftDefaults().docs.include,
        },
      }));
    }
    // Instructions edited from one folder's agent file belong to that folder: another folder starts
    // from its own file. An edit of the plain template is kept.
    if (
      inspection &&
      found.folder !== inspection.folder &&
      (inspection.agentInstructions || found.agentInstructions)
    )
      setInstructions(undefined);
    setInspection(found);
    // The name follows the chosen folder until the user types one.
    if (!nameTyped.current) setName(found.name.slice(0, 80));
    setSkillsDisabled([]);
  }
  const adoptLatest = useRef(adopt);
  adoptLatest.current = adopt;
  useEffect(() => {
    if (!folder) return;
    setPending(true);
    setError(undefined);
    adoptLatest
      .current(folder.path)
      .catch(setError)
      .finally(() => setPending(false));
  }, [folder]);
  async function done(snapshot: WorkbenchSnapshot) {
    created(snapshot);
    await client.invalidateQueries({ queryKey: ["workbench.recent"] });
  }
  const kept = inspection?.instructions ?? null;
  // A folder prepared for another coding agent starts from that agent's instructions file.
  const agent = kept === null ? (inspection?.agentInstructions ?? null) : null;
  const shownInstructions =
    kept ?? instructions ?? agent?.text ?? workbenchTemplate(name.trim() || inspection?.name || "");
  // As in the workbench editor: an agent file up to 128 KiB is taken, but the model gets only the limit.
  const instructionLimit = pinnedContextLimit(config.advanced);
  const oversized = new TextEncoder().encode(shownInstructions).byteLength > instructionLimit.bytes;
  function create() {
    if (!inspection || inspection.existing || !name.trim() || !valid) return;
    return perform(async () => {
      const snapshot = await api.invoke("workbench.create", {
        folder: inspection.folder,
        name,
        config: {
          description: config.description ?? "",
          docs: {
            include: lines(config.docs.include),
            exclude: lines(config.docs.exclude),
            gitignore: config.docs.gitignore,
            maxFileMB: config.docs.maxFileMB ?? null,
            maxFiles: config.docs.maxFiles,
          },
          embeddings: config.embeddings,
          retrieval: { results: config.retrieval.results, mode: config.retrieval.mode },
          agent: config.agent,
          tools: { disabled: config.tools.disabled },
          skills: { disabled: skillsDisabled },
          plugins: { enabled: config.plugins.enabled },
          chat: { detail: config.chat.detail, suggest_next_steps: config.chat.suggest_next_steps },
          interface: {
            right_panel_tabs: config.interface.right_panel_tabs,
            git_status: config.interface.git_status,
            file_open_mode: config.interface.file_open_mode,
          },
          ...(config.privacy ? { privacy: config.privacy } : {}),
        },
        ...(kept === null ? { instructions: shownInstructions } : {}),
      });
      await done(snapshot);
    });
  }
  const generalFields = (
    <>
      <div className="create-folder">
        <span className="create-label">{t("create.folder")}</span>
        <button
          type="button"
          data-action="choose-create"
          disabled={disabled}
          onClick={() =>
            void perform(async () => {
              const result = await api.invoke("app.chooseFolder", {});
              if (result.folder) await adopt(result.folder);
            })
          }
        >
          {t("workbench.chooseFolder")}
        </button>
        {inspection ? (
          <span className="path-text" data-selected-folder>
            <WrappingPath path={inspection.folder} />
          </span>
        ) : (
          <span className="muted">{t("create.noFolder")}</span>
        )}
      </div>
      {inspection?.existing && (
        <div role="status" data-existing-workbench>
          <p>{t("create.existing")}</p>
          <button
            type="button"
            data-action="open-existing"
            disabled={disabled}
            onClick={() =>
              void perform(async () => {
                await done(await api.invoke("workbench.open", { folder: inspection.folder }));
              })
            }
          >
            {t("create.openExisting")}
          </button>
        </div>
      )}
      <label htmlFor="workbench-name" className="workbench-setting-row">
        {t("workbench.name")}
        <input
          id="workbench-name"
          maxLength={80}
          required
          value={name}
          onChange={(event) => {
            nameTyped.current = true;
            setName(event.target.value);
          }}
          disabled={disabled}
        />
      </label>
    </>
  );
  // Until a new folder is chosen only General (folder and name) is available.
  const ready = !!inspection && !inspection.existing;
  return (
    <section className="surface workbench-create" data-workbench-create>
      <header>
        {/* The page title already says "New workbench": this heading names the draft only once it has a name. */}
        {name.trim() && <h3>{name.trim()}</h3>}
        <div className="workbench-actions">
          <button
            type="button"
            data-action="create-workbench"
            className="primary"
            disabled={disabled || !ready || !name.trim() || !valid}
            onClick={() => void create()}
          >
            {t("welcome.create")}
          </button>
        </div>
      </header>
      {/* Create submits only from its button: Enter in a draft field must not create the workbench. */}
      {/* No visible "working" line: it would push the buttons down. aria-busy tells assistive tech instead. */}
      <form className="workbench-form" aria-busy={pending} onSubmit={(event) => event.preventDefault()}>
        {shown && (
          <WorkbenchConfigForm
            label={t("projects.new")}
            config={config}
            setConfig={setConfig}
            instructions={shownInstructions}
            setInstructions={setInstructions}
            folder={inspection?.folder ?? ""}
            nameField={false}
            disabled={disabled}
            locked={!ready}
            instructionsReadOnly={kept !== null}
            instructionsNotice={
              kept !== null ? (
                <p role="status">{t("create.instructionsKept")}</p>
              ) : (
                agent &&
                instructions === undefined && (
                  <p role="status" data-agent-instructions>
                    {t("create.instructionsFromAgent", { file: agent.file })}
                  </p>
                )
              )
            }
            notices={
              <>
                {error !== undefined && <ErrorMessage error={error} />}
                {oversized && (
                  <p role="status" data-instructions-oversized>
                    {t("workbench.pinnedOversized", { limit: instructionLimit.kib })}
                  </p>
                )}
              </>
            }
            general={generalFields}
            skills={
              <fieldset disabled={disabled} className="workbench-create-skills" data-create-skills>
                <legend>{t("projects.skills")}</legend>
                {!inspection?.skills.length && <p className="muted">{t("create.noSkills")}</p>}
                {skillsPage.rows.map((skill) => (
                  <label key={skill.name} className="workbench-tool-option" data-create-skill={skill.name}>
                    <input
                      type="checkbox"
                      disabled={!!skill.error}
                      checked={!skill.error && !skillsDisabled.includes(skill.name)}
                      onChange={(e) =>
                        setSkillsDisabled((current) =>
                          e.target.checked
                            ? current.filter((entry) => entry !== skill.name)
                            : [...current.filter((entry) => entry !== skill.name), skill.name],
                        )
                      }
                    />
                    <span>
                      <strong>{skill.name}</strong>
                      {skill.description && <span className="muted"> — {skill.description}</span>}
                    </span>
                  </label>
                ))}
                <Pager {...skillsPage.pager} />
              </fieldset>
            }
          />
        )}
        {/* Hidden: the draft's folder and name stay, without the form's ids. */}
        {!shown && generalFields}
      </form>
    </section>
  );
}
