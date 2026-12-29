import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import {
  type IrreversibleRule,
  irreversibleRules,
  type PermissionMode,
  permissionModeSchema,
} from "@vera/shared";
import { TriangleAlert } from "lucide-react";
import { type RefObject, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { api } from "../api/index.js";
import { ErrorMessage } from "./error-message.js";

async function openWorkbenchRules(client: QueryClient, workbenchId: string): Promise<IrreversibleRule[]> {
  const plugins = await client.fetchQuery({
    queryKey: ["plugins.list", workbenchId],
    queryFn: () => api.invoke("plugins.list", { workbenchId }),
    staleTime: 0,
  });
  return irreversibleRules(
    plugins,
    plugins.flatMap(({ enabled, id }) => (enabled ? [id] : [])),
  );
}

export function PermissionPicker({
  mode,
  disabled,
  change,
  label,
  workbenchId,
  rules,
}: {
  mode: PermissionMode;
  disabled: boolean;
  change: (mode: PermissionMode) => void | Promise<void>;
  label?: string;
  /** The open workbench whose irreversible commands the confirmation lists. */
  workbenchId?: string | undefined;
  /** Gives these commands for a workbench that need not be open. */
  rules?: (() => Promise<IrreversibleRule[]>) | undefined;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [warning, setWarning] = useState(false);
  const [irreversible, setIrreversible] = useState<IrreversibleRule[]>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>();
  const picker = useRef<HTMLSelectElement>(null);
  const alive = useRef(false);
  const busy = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  async function choose(next: PermissionMode, confirmed = false) {
    if (disabled || busy.current || next === mode) return;
    busy.current = true;
    setPending(true);
    setError(undefined);
    try {
      if (next === "bypass" && !confirmed) {
        const load = rules ?? (async () => (workbenchId ? openWorkbenchRules(client, workbenchId) : []));
        const found = await load().catch(() => undefined);
        if (!alive.current) return;
        setIrreversible(found);
        setWarning(true);
      } else {
        await change(next);
        if (alive.current) setWarning(false);
      }
    } catch (failure) {
      if (alive.current) setError(failure);
    } finally {
      busy.current = false;
      if (alive.current) setPending(false);
    }
  }
  function cancel() {
    if (busy.current) return;
    setWarning(false);
    setError(undefined);
  }
  return (
    <>
      <label className="permission-field">
        <span className={label ? undefined : "sr-only"}>{label ?? t("approval.mode")}</span>
        <select
          ref={picker}
          data-permission-picker
          aria-label={label ?? t("approval.mode")}
          className={mode === "bypass" ? "bypass-selected" : undefined}
          value={mode}
          disabled={disabled || pending || warning}
          onChange={(event) => void choose(permissionModeSchema.parse(event.target.value))}
        >
          <option value="read-only">{t("approval.readOnly")}</option>
          <option value="ask">{t("approval.ask")}</option>
          <option value="auto-edit">{t("approval.autoEdit")}</option>
          <option value="bypass">⚠ {t("bypass.option")}</option>
        </select>
      </label>
      {!warning && error !== undefined && <ErrorMessage error={error} />}
      {warning &&
        createPortal(
          <BypassWarning
            opener={picker}
            irreversible={irreversible}
            pending={pending}
            disabled={disabled}
            error={error}
            cancel={cancel}
            confirm={() => void choose("bypass", true)}
          />,
          document.body,
        )}
    </>
  );
}

/** The confirmation before Bypass applies. It gives the focus back to `opener`. */
export function BypassWarning({
  opener,
  irreversible,
  pending = false,
  disabled = false,
  error,
  cancel,
  confirm,
}: {
  opener: RefObject<HTMLSelectElement | null>;
  /** Undefined when the rules could not be read: the dialog then says so. */
  irreversible: IrreversibleRule[] | undefined;
  pending?: boolean;
  disabled?: boolean;
  error?: unknown;
  cancel: () => void;
  confirm: () => void;
}) {
  const { t } = useTranslation();
  const title = useId(),
    description = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    node?.querySelector<HTMLButtonElement>('[data-action="cancel-bypass"]')?.focus();
    return () => {
      node?.close();
      if (opener.current?.isConnected) opener.current.focus();
    };
  }, [opener]);
  return (
    <dialog
      ref={dialog}
      className="pinned-dialog bypass-warning"
      aria-labelledby={title}
      aria-describedby={description}
      aria-busy={pending}
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) cancel();
      }}
    >
      <header>
        <h2 id={title}>
          <TriangleAlert aria-hidden="true" />
          {t("bypass.title")}
        </h2>
      </header>
      <p id={description}>{t("bypass.warning")}</p>
      {!irreversible && <p data-bypass-unknown>{t("bypass.irreversibleUnknown")}</p>}
      {!!irreversible?.length && (
        <details className="bypass-irreversible" data-bypass-irreversible>
          <summary>{t("plugins.technicalDetails")}</summary>
          <p>{t("bypass.irreversible")}</p>
          <ul>
            {irreversible.map((rule, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: Rules are a fixed list for the dialog's lifetime and may repeat.
              <li key={index}>
                <strong>{rule.plugin}</strong> <code>{rule.match}</code>
                {rule.note && <span> — {rule.note}</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
      {error !== undefined && <ErrorMessage error={error} />}
      <footer>
        <button type="button" data-action="cancel-bypass" disabled={pending} onClick={cancel}>
          {t("workbench.cancel")}
        </button>
        <button
          type="button"
          className="primary"
          data-action="confirm-bypass"
          disabled={pending || disabled}
          onClick={confirm}
        >
          {t("bypass.confirm")}
        </button>
      </footer>
    </dialog>
  );
}
