import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

type Confirmation = {
  title: string;
  message?: string;
  accept: string;
  /** Accepting loses the user's unsaved work: Cancel is the primary button. */
  losesWork?: boolean;
};

function ConfirmationDialog({
  title,
  message,
  accept,
  losesWork,
  finish,
}: Confirmation & { finish(accepted: boolean): void }) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const label = useId();
  const description = useId();
  useEffect(() => {
    const opener = document.activeElement;
    const node = dialog.current;
    node?.showModal();
    cancel.current?.focus();
    return () => {
      node?.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className="pinned-dialog"
      data-confirmation
      aria-labelledby={label}
      aria-describedby={message ? description : undefined}
      onCancel={(event) => {
        event.preventDefault();
        finish(false);
      }}
    >
      <h3 id={label}>{title}</h3>
      {message && <p id={description}>{message}</p>}
      <footer className="workbench-actions">
        <button
          ref={cancel}
          type="button"
          className={losesWork ? "primary" : undefined}
          data-confirmation-cancel
          onClick={() => finish(false)}
        >
          {t("workbench.cancel")}
        </button>
        <button
          type="button"
          className={losesWork ? undefined : "primary"}
          data-confirmation-accept
          onClick={() => finish(true)}
        >
          {accept}
        </button>
      </footer>
    </dialog>
  );
}

export function useConfirmation() {
  const [dialog, setDialog] = useState<Confirmation>();
  const pending = useRef<((accepted: boolean) => void) | undefined>(undefined);
  const confirm = useCallback((options: Confirmation) => {
    if (pending.current) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      pending.current = resolve;
      setDialog(options);
    });
  }, []);
  useEffect(
    () => () => {
      pending.current?.(false);
      pending.current = undefined;
    },
    [],
  );
  const finish = (accepted: boolean) => {
    const resolve = pending.current;
    pending.current = undefined;
    setDialog(undefined);
    resolve?.(accepted);
  };
  return { confirm, confirmation: dialog && <ConfirmationDialog {...dialog} finish={finish} /> };
}
