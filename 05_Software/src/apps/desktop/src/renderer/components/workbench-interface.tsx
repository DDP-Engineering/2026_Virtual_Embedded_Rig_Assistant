import {
  defaultRightPanelTabs,
  type FileOpenMode,
  rightPanelTabIds,
  type WorkbenchConfig,
} from "@vera/shared";
import { type Dispatch, type SetStateAction, useId } from "react";
import { useTranslation } from "react-i18next";
import { rightPanelTabs } from "./right-panel-tabs.js";

/** Presentation preferences in the parent's Save/Cancel workbench draft. */
export function WorkbenchInterface({
  config,
  setConfig,
}: {
  config: WorkbenchConfig;
  setConfig: Dispatch<SetStateAction<WorkbenchConfig>>;
}) {
  const { t } = useTranslation();
  const tabsHeading = useId();
  return (
    <>
      <div className="workbench-setting-rows">
        <label className="workbench-setting-row">
          {t("documents.fileOpenMode")}
          <select
            data-workbench-file-open-mode
            value={config.interface.file_open_mode ?? "inherit"}
            onChange={(event) => {
              const file_open_mode = event.target.value as FileOpenMode | "inherit";
              setConfig((current) => ({ ...current, interface: { ...current.interface, file_open_mode } }));
            }}
          >
            <option value="inherit">{t("documents.inheritFileOpenMode")}</option>
            <option value="separate">{t("documents.separateTab")}</option>
            <option value="preview">{t("documents.previewTab")}</option>
          </select>
        </label>
        <label className="workbench-setting-row">
          {t("gitStatus.preference")}
          <input
            type="checkbox"
            role="switch"
            data-git-status-toggle
            checked={config.interface.git_status}
            aria-checked={config.interface.git_status}
            onChange={(event) => {
              const checked = event.target.checked;
              setConfig((current) => ({
                ...current,
                interface: { ...current.interface, git_status: checked },
              }));
            }}
          />
        </label>
      </div>
      <section className="workbench-settings-group" aria-labelledby={tabsHeading}>
        <header className="workbench-group-header">
          <h4 id={tabsHeading}>{t("projects.rightPanelTabs")}</h4>
          <button
            type="button"
            data-restore-panel-tabs
            onClick={() =>
              setConfig((current) => ({
                ...current,
                interface: { ...current.interface, right_panel_tabs: [...defaultRightPanelTabs] },
              }))
            }
          >
            {t("projects.restorePanelTabs")}
          </button>
        </header>
        <ul className="workbench-tab-options">
          {rightPanelTabs(t).map(({ id, label }) => {
            const enabled = config.interface.right_panel_tabs.includes(id);
            return (
              <li key={id}>
                <label>
                  {label}
                  <input
                    type="checkbox"
                    role="switch"
                    data-panel-tab-toggle={id}
                    checked={enabled}
                    aria-checked={enabled}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      setConfig((current) => ({
                        ...current,
                        interface: {
                          ...current.interface,
                          right_panel_tabs: rightPanelTabIds.filter((tab) =>
                            tab === id ? checked : current.interface.right_panel_tabs.includes(tab),
                          ),
                        },
                      }));
                    }}
                  />
                </label>
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}
