import {
  type CommandBlockShell,
  commandBlockTextSchema,
  type TerminalSummary,
  veraError,
  veraErrorSchema,
} from "@vera/shared";
import { Check, Copy, Play } from "lucide-react";
import { type ReactNode, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../api/index.js";
import { ErrorMessage } from "../error-message.js";
import { TerminalNavigation } from "../terminal-navigation.js";

/** Only explicit, supported shell labels opt a block into execution. */
export function blockShell(language: string): CommandBlockShell | undefined {
  if (["powershell", "pwsh", "ps1"].includes(language.toLowerCase())) return "powershell";
  if (language.toLowerCase() === "bash") return "bash";
  return undefined;
}

/** How long a copy button shows its check mark and the status says "copied". */
export const COPIED_FEEDBACK_MS = 2000;

export function CopyAction({ text, response = false }: { text: string; response?: boolean }) {
  const { t } = useTranslation();
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const pending = useRef(false);
  const live = useRef(true);
  const copiedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      clearTimeout(copiedTimer.current);
      // A chat hidden by <Activity> keeps its state but loses the timer: reset the check mark here.
      setCopied(false);
    };
  }, []);
  const label = response ? t("chatActions.copyResponse") : t("chatActions.copyCode");
  async function copy() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(undefined);
    clearTimeout(copiedTimer.current);
    setCopied(false);
    try {
      await api.invoke("app.clipboard.write", { text });
      if (!live.current) return;
      // F9: the button shows a check mark and a polite status confirms the copy, then both reset.
      setCopied(true);
      copiedTimer.current = setTimeout(() => setCopied(false), COPIED_FEEDBACK_MS);
    } catch {
      if (live.current) setError({ ...veraError("INTERNAL"), messageKey: "chatActions.clipboardFailed" });
    } finally {
      pending.current = false;
      if (live.current) setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className={response ? "copy-response message-action" : "message-action"}
        aria-label={label}
        title={copied ? t("documents.copied") : label}
        data-copied={copied || undefined}
        disabled={busy}
        onClick={() => {
          void copy();
        }}
      >
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      </button>
      {/* Present before the copy, so screen readers announce the change. */}
      <span className="sr-only" aria-live="polite" data-copy-status>
        {copied ? t("documents.copied") : ""}
      </span>
      {error !== undefined && <ErrorMessage error={error} />}
    </>
  );
}

function TerminalChoice({
  terminals,
  shell,
  choose,
  cancel,
}: {
  terminals: TerminalSummary[];
  shell: CommandBlockShell;
  choose(id: string): void;
  cancel(): void;
}) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const [id, setId] = useState(terminals[0]?.id ?? "");
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="terminal-choice"
      aria-label={t("chatActions.destination")}
      onCancel={(event) => {
        event.preventDefault();
        cancel();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          choose(id);
        }}
      >
        <label>
          {t("chatActions.destination")}
          <select value={id} onChange={(event) => setId(event.target.value)}>
            <option value="">{t("chatActions.newCleanTerminal")}</option>
            {terminals.map((terminal) => (
              <option key={terminal.id} value={terminal.id}>
                {t("terminal.name", { number: terminal.number })} — {shell}
              </option>
            ))}
          </select>
        </label>
        <div className="actions">
          <button type="button" onClick={cancel}>
            {t("workbench.cancel")}
          </button>
          <button type="submit" className="primary">
            {t("chatActions.run")}
          </button>
        </div>
      </form>
    </dialog>
  );
}

/** Actions retain source text independently of syntax highlighting and rendered citations. */
export function CodeBlock({
  text,
  language,
  streaming,
  children,
}: {
  text: string;
  language: string;
  streaming: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const navigation = useContext(TerminalNavigation);
  const shell = blockShell(language);
  const dispatchable = useMemo(() => commandBlockTextSchema.safeParse(text).success, [text]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [choices, setChoices] = useState<TerminalSummary[]>();
  const pending = useRef(false);
  const live = useRef(true);
  const dispatching = useRef(false);
  const origin = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  useLayoutEffect(() => {
    if (busy || choices || !restoreFocus.current) return;
    restoreFocus.current = false;
    origin.current?.focus();
  }, [busy, choices]);
  const owner = navigation?.workbenchId;
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  // A source change or A → B → A switch must invalidate an earlier request too.
  const scope = useMemo(() => ({ owner, text, streaming, shell }), [owner, text, streaming, shell]);
  const currentScope = useRef(scope);
  currentScope.current = scope;
  useEffect(() => {
    void scope;
    pending.current = false;
    dispatching.current = false;
    setBusy(false);
    setChoices(undefined);
    setError(undefined);
    restoreFocus.current = false;
  }, [scope]);
  const valid = () => live.current && owner !== undefined && currentScope.current === scope;
  function finish() {
    pending.current = false;
    dispatching.current = false;
    setBusy(false);
    setChoices(undefined);
  }
  async function dispatch(id: string, fresh = false) {
    if (!valid() || !shell || !dispatchable || streaming || !pending.current || dispatching.current) return;
    dispatching.current = true;
    setChoices(undefined);
    try {
      await api.invoke("terminal.execute", { workbenchId: owner as string, id, shell, text });
      if (valid()) {
        if (fresh) navigation?.reveal(id, true);
        else navigation?.reveal(id);
      }
    } catch (failure) {
      if (valid()) setError(failure);
    } finally {
      if (valid()) finish();
    }
  }
  async function createAndDispatch() {
    if (!valid() || !shell || !dispatchable || streaming || !pending.current || dispatching.current) return;
    dispatching.current = true;
    setChoices(undefined);
    try {
      const terminal = await api.invoke("terminal.create", {
        workbenchId: owner as string,
        cols: 80,
        rows: 24,
        shell,
      });
      if (!valid()) return;
      dispatching.current = false;
      await dispatch(terminal.id, true);
    } catch (failure) {
      if (valid()) {
        setError(failure);
        finish();
      }
    }
  }
  async function runNew() {
    if (!valid() || !dispatchable || streaming || pending.current || !navigation?.available) return;
    pending.current = true;
    setBusy(true);
    setError(undefined);
    await createAndDispatch();
  }
  async function run() {
    if (!valid() || !shell || !dispatchable || streaming || pending.current || !navigation?.available) return;
    pending.current = true;
    setBusy(true);
    setError(undefined);
    const active = navigation.active;
    try {
      const rows = await api.invoke("terminal.list", { workbenchId: owner as string });
      if (!valid()) return;
      const compatible = rows.filter((row) => row.dispatchEligible && row.running && row.shell === shell);
      if (active && compatible.some((row) => row.id === active)) await dispatch(active);
      else if (compatible.length > 1) {
        setChoices(compatible);
      } else if (compatible[0]) await dispatch(compatible[0].id);
      else await createAndDispatch();
    } catch (failure) {
      if (valid()) {
        setError(failure);
        finish();
      }
    }
  }
  const failure = veraErrorSchema.safeParse(error);
  const needsNew = failure.success && failure.data.messageKey === "chatActions.promptNotReady";
  return (
    <div className="chat-code-block">
      <div className="code-block-actions">
        <CopyAction text={text} />
        {shell && (
          <button
            ref={origin}
            type="button"
            className="message-action"
            data-run-block
            aria-label={t("chatActions.runShell", { shell })}
            // Disabled with the Terminal tab hidden: the tooltip says how to enable it (U18).
            title={
              navigation?.available ? t("chatActions.runShell", { shell }) : t("chatActions.runNeedsTerminal")
            }
            disabled={!dispatchable || streaming || busy || !navigation?.available}
            onClick={() => {
              void run();
            }}
          >
            <Play aria-hidden="true" />
          </button>
        )}
      </div>
      <pre>{children}</pre>
      {error !== undefined && <ErrorMessage error={error} />}
      {needsNew && (
        <button
          type="button"
          disabled={!dispatchable || busy || streaming || !navigation?.available}
          onClick={() => {
            void runNew();
          }}
        >
          {t("chatActions.runNewTerminal")}
        </button>
      )}
      {choices && shell && (
        <TerminalChoice
          terminals={choices}
          shell={shell}
          choose={(id) => {
            if (id) void dispatch(id);
            else void createAndDispatch();
          }}
          cancel={() => {
            restoreFocus.current = true;
            finish();
          }}
        />
      )}
    </div>
  );
}
