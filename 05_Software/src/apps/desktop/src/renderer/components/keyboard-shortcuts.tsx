import {
  commandBindings,
  type ShortcutCommand,
  type ShortcutOverrides,
  shortcutBindingSchema,
  shortcutCommands,
  shortcutOverridesSchema,
} from "@vera/shared";
import { Keyboard, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { bindingFromEvent, displayBinding } from "../lib/shortcuts.js";
import { SettingsPageHeader, useSettingsDraft } from "./settings-page-header.js";

/** Settings > Keyboard shortcuts: the bindings are a draft written by Save (REQ-UX-032aab57). */
export function ShortcutsSettings({
  bindings,
  disabled,
  save,
  dirtyChanged,
}: {
  bindings?: ShortcutOverrides | undefined;
  disabled: boolean;
  save: (bindings: ShortcutOverrides) => void;
  dirtyChanged?: ((dirty: boolean) => void) | undefined;
}) {
  const { draft, dirty, set, reset } = useSettingsDraft({ bindings: bindings ?? {} }, dirtyChanged);
  return (
    <KeyboardShortcuts
      bindings={draft.bindings}
      disabled={disabled}
      update={(next) => set({ bindings: next })}
      header={{ dirty, onCancel: reset, onSave: () => save(draft.bindings) }}
    />
  );
}

export function KeyboardShortcuts({
  bindings,
  only,
  disabled,
  update,
  header,
}: {
  bindings?: ShortcutOverrides | undefined;
  only?: ShortcutCommand;
  disabled: boolean;
  update: (bindings: ShortcutOverrides) => void;
  header?: { dirty: boolean; onCancel: () => void; onSave: () => void };
}) {
  const { t } = useTranslation();
  const labels = {
    newSession: [t("keyboard.newSession"), t("keyboard.newSessionDesc")],
    newWorkbench: [t("keyboard.newWorkbench"), t("keyboard.newWorkbenchDesc")],
    openWorkbench: [t("keyboard.openWorkbench"), t("keyboard.openWorkbenchDesc")],
    settings: [t("keyboard.settings"), t("keyboard.settingsDesc")],
    shortcuts: [t("keyboard.shortcuts"), t("keyboard.shortcutsDesc")],
    toggleSidebar: [t("keyboard.toggleSidebar"), t("keyboard.toggleSidebarDesc")],
    toggleRightPanel: [t("keyboard.toggleRightPanel"), t("keyboard.toggleRightPanelDesc")],
    openTerminal: [t("keyboard.openTerminal"), t("keyboard.openTerminalDesc")],
    find: [t("keyboard.find"), t("keyboard.findDesc")],
    focusComposer: [t("keyboard.focusComposer"), t("keyboard.focusComposerDesc")],
    dictate: [t("keyboard.dictate"), t("keyboard.dictateDesc")],
    focusModel: [t("keyboard.focusModel"), t("keyboard.focusModelDesc")],
    nextBookmark: [t("keyboard.nextBookmark"), t("keyboard.nextBookmarkDesc")],
    previousBookmark: [t("keyboard.previousBookmark"), t("keyboard.previousBookmarkDesc")],
  };
  const [search, setSearch] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [keySearch, setKeySearch] = useState(false);
  const [record, setRecord] = useState<{ command: ShortcutCommand; index?: number | undefined }>();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const origin = useRef<HTMLElement | null>(null);
  function edit(command: ShortcutCommand, index?: number | undefined) {
    origin.current = document.activeElement as HTMLElement;
    setDraft(index === undefined ? "" : (commandBindings(command, bindings)[index] ?? ""));
    setError("");
    setRecord({ command, index });
  }
  useEffect(() => {
    if (!record) return;
    const node = dialog.current;
    node?.showModal();
    node?.querySelector("input")?.focus();
    return () => {
      node?.close();
      if (origin.current?.isConnected && !origin.current.matches(":disabled")) origin.current.focus();
      else (heading.current ?? searchInput.current)?.focus();
    };
  }, [record]);
  function save() {
    if (!record || disabled) return;
    if (!shortcutBindingSchema.safeParse(draft).success) {
      setError(t("keyboard.invalid"));
      return;
    }
    const entries = [...commandBindings(record.command, bindings)];
    if (record.index === undefined) entries.push(draft);
    else entries[record.index] = draft;
    const next = { ...bindings, [record.command]: entries };
    if (!shortcutOverridesSchema.safeParse(next).success) {
      setError(t("keyboard.conflict"));
      return;
    }
    if (only) origin.current = null;
    update(next);
    setRecord(undefined);
  }
  const Panel = only ? "div" : "section";
  return (
    <Panel
      data-settings-section={only ? undefined : "shortcuts"}
      className={only ? undefined : "surface shortcut-settings"}
    >
      {!only && (
        <>
          {header && (
            <SettingsPageHeader
              title={t("settings.shortcuts")}
              i18n="settings.shortcuts"
              saving={disabled}
              {...header}
            />
          )}
          <div className="shortcut-toolbar">
            <div className="shortcut-search">
              <Search aria-hidden="true" />
              <input
                type="search"
                ref={searchInput}
                value={search}
                aria-label={keySearch ? t("keyboard.searchKeys") : t("keyboard.search")}
                placeholder={keySearch ? t("keyboard.searchKeys") : t("keyboard.search")}
                data-shortcut-capture={keySearch || undefined}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (!keySearch) return;
                  event.stopPropagation();
                  if (event.key === "Escape") {
                    event.preventDefault();
                    setSearch("");
                    return;
                  }
                  if (event.ctrlKey || event.metaKey) {
                    event.preventDefault();
                    const value = bindingFromEvent(event.nativeEvent);
                    if (value) setSearch(displayBinding(value));
                  }
                }}
              />
              <button
                type="button"
                aria-label={t("keyboard.searchKeys")}
                title={t("keyboard.searchKeys")}
                aria-pressed={keySearch}
                onClick={() => {
                  setKeySearch((value) => !value);
                  setSearch("");
                  searchInput.current?.focus();
                }}
              >
                <Keyboard aria-hidden="true" />
              </button>
            </div>
            <button
              type="button"
              className="shortcut-restore"
              disabled={disabled || !Object.keys(bindings ?? {}).length}
              onClick={() => update({})}
            >
              {t("keyboard.resetAll")}
            </button>
          </div>
        </>
      )}
      <div className="shortcut-list">
        {(only ? [only] : shortcutCommands)
          .filter((command) => {
            const text = keySearch
              ? commandBindings(command, bindings).map(displayBinding).join(" ")
              : [...labels[command], ...commandBindings(command, bindings).map(displayBinding)].join(" ");
            return text.toLocaleLowerCase().includes(search.toLocaleLowerCase());
          })
          .map((command) => (
            <article className="shortcut-row" key={command} data-shortcut={command}>
              <div className="shortcut-description">
                <h3 ref={only ? heading : undefined} tabIndex={only ? -1 : undefined}>
                  {labels[command][0]}
                </h3>
                {/* A page that shows one shortcut next to its own settings keeps only the name. */}
                {!only && <p className="muted">{labels[command][1]}</p>}
              </div>
              <div className="shortcut-bindings">
                {commandBindings(command, bindings).length === 0 && (
                  <span className="muted">{t("keyboard.unassigned")}</span>
                )}
                {commandBindings(command, bindings).map((binding, index) => (
                  <div className="shortcut-binding" key={binding}>
                    <kbd>{displayBinding(binding)}</kbd>
                    <button
                      type="button"
                      disabled={disabled}
                      aria-label={t("keyboard.edit", {
                        action: labels[command][0],
                        binding: displayBinding(binding),
                      })}
                      onClick={() => edit(command, index)}
                    >
                      <Pencil aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={disabled}
                      aria-label={t("keyboard.remove", {
                        action: labels[command][0],
                        binding: displayBinding(binding),
                      })}
                      onClick={() =>
                        update({
                          ...bindings,
                          [command]: commandBindings(command, bindings).filter(
                            (_, position) => position !== index,
                          ),
                        })
                      }
                    >
                      <Trash2 aria-hidden="true" />
                    </button>
                  </div>
                ))}
                <div className="shortcut-row-actions">
                  <button
                    type="button"
                    disabled={disabled || commandBindings(command, bindings).length >= 4}
                    aria-label={t("keyboard.add", { action: labels[command][0] })}
                    onClick={() => edit(command)}
                  >
                    <Plus aria-hidden="true" />
                    {t("keyboard.addLabel")}
                  </button>
                  {bindings?.[command] !== undefined && (
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => {
                        const next = { ...bindings };
                        delete next[command];
                        if (!shortcutOverridesSchema.safeParse(next).success) {
                          edit(command);
                          setError(t("keyboard.conflict"));
                          return;
                        }
                        update(next);
                      }}
                    >
                      {t("keyboard.reset")}
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))}
      </div>
      {record && (
        <dialog
          ref={dialog}
          className="pinned-dialog shortcut-recorder"
          aria-labelledby="shortcut-recorder-title"
          onCancel={(event) => {
            event.preventDefault();
            setRecord(undefined);
          }}
        >
          <h2 id="shortcut-recorder-title">{labels[record.command][0]}</h2>
          <p>{t("keyboard.record")}</p>
          <input
            readOnly
            aria-label={t("keyboard.record")}
            value={draft ? displayBinding(draft) : ""}
            placeholder={t("keyboard.press")}
            onKeyDown={(event) => {
              if (event.key === "Tab") return;
              event.preventDefault();
              event.stopPropagation();
              if (event.key === "Escape") {
                setRecord(undefined);
                return;
              }
              if (event.repeat || event.nativeEvent.isComposing) return;
              // Enter alone is no shortcut: with one recorded it is the usual way to confirm.
              if (
                event.key === "Enter" &&
                draft &&
                !disabled &&
                !(event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)
              ) {
                save();
                return;
              }
              const value = bindingFromEvent(event.nativeEvent);
              if (value) {
                setDraft(value);
                setError("");
              } else if (!["Control", "Meta", "Alt", "Shift"].includes(event.key)) {
                setDraft("");
                setError(t("keyboard.invalid"));
              }
            }}
          />
          <p className="muted">{t("keyboard.recordHint")}</p>
          {error && <p role="alert">{error}</p>}
          <footer>
            <button type="button" onClick={() => setRecord(undefined)}>
              {t("projects.cancel")}
            </button>
            <button type="button" className="primary" disabled={disabled || !draft} onClick={save}>
              {t("projects.save")}
            </button>
          </footer>
        </dialog>
      )}
    </Panel>
  );
}
