import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { LoginCredentialList } from "@vera/shared";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../api/index.js";
import { ConsentDialog } from "./consent-dialog.js";
import { ErrorMessage } from "./error-message.js";
import "./web-access.css";

type Draft = { ref: string; username: string; password: string; host: string; note: string };
const empty: Draft = { ref: "", username: "", password: "", host: "", note: "" };
const QUERY = ["loginCredentials.list"];

/** The user's logins, which the agent reads with credential_get (REQ-UX-4d0fa72e); passwords are never shown back. */
export function LoginCredentialsPanel() {
  const { t } = useTranslation();
  const query = useQuery({ queryKey: QUERY, queryFn: () => api.invoke("loginCredentials.list", {}) });
  return (
    <section className="surface web-access login-credentials" data-settings-section="logins">
      <h2>{t("settings.logins")}</h2>
      {query.isPending && <p role="status">{t("logins.loading")}</p>}
      {query.error && <ErrorMessage error={query.error} />}
      {query.data && <LoginCredentialsForm list={query.data} />}
    </section>
  );
}

function LoginCredentialsForm({ list }: { list: LoginCredentialList }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const storage = {
    encrypted: t("webAccess.storage.encrypted"),
    unprotected: t("webAccess.storage.unprotected"),
    memory: t("webAccess.storage.memory"),
  };
  const [draft, setDraft] = useState<Draft>(empty);
  /** The stored login being edited, and whether its password can be kept. */
  const [editing, setEditing] = useState<{ ref: string; keep: boolean }>();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<unknown>();
  const [consent, setConsent] = useState(false);
  const pending = useRef<Draft>(empty);
  const usernameField = useRef<HTMLInputElement>(null);
  const reset = () => {
    pending.current = empty;
    setDraft(empty);
    setEditing(undefined);
  };
  const run = async (action: () => Promise<boolean>) => {
    setBusy(true);
    setSaved(false);
    setError(undefined);
    try {
      setSaved(await action());
    } catch (failure) {
      // The typed password stays in the form only; nothing keeps a copy after a failed save.
      pending.current = empty;
      setError(failure);
    } finally {
      setBusy(false);
    }
  };
  const save = (storageConsent?: boolean) =>
    run(async () => {
      const { ref, username, password, host, note } = pending.current;
      const result = await api.invoke("loginCredentials.save", {
        ref,
        username,
        ...(password && { password }),
        ...(host && { host }),
        ...(note && { note }),
        ...(storageConsent === undefined ? {} : { storageConsent }),
      });
      if (result.status === "consent-required") {
        setConsent(true);
        return false;
      }
      setConsent(false);
      reset();
      await client.invalidateQueries({ queryKey: QUERY });
      return true;
    });
  const valid =
    /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/.test(draft.ref.trim()) &&
    draft.username.trim().length > 0 &&
    (draft.password.length > 0 || editing?.keep === true);
  const input = (key: keyof Draft, label: string, attributes: { type?: string; readOnly?: boolean } = {}) => (
    <label>
      {label}
      <input
        ref={key === "username" ? usernameField : undefined}
        value={draft[key]}
        spellCheck={false}
        autoComplete="off"
        {...attributes}
        {...(key === "password" && editing?.keep ? { placeholder: t("logins.keepPassword") } : {})}
        onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
      />
    </label>
  );
  return (
    <>
      {list.credentials.length === 0 ? (
        <p className="muted" role="note">
          {t("logins.none")}
        </p>
      ) : (
        <ul className="plugin-credential-list">
          {list.credentials.map(({ ref, username, host, note, storage: location, keyUnreadable }) => (
            <li key={ref} data-login={ref}>
              <code>{ref}</code> {[username, host, note].filter(Boolean).join(" · ")}{" "}
              {keyUnreadable ? (
                <span role="status" data-key-unreadable>
                  {t("webAccess.keyUnreadable")}
                </span>
              ) : (
                <span className="muted">
                  {t("logins.stored", { storage: storage[location ?? "encrypted"] })}
                </span>
              )}{" "}
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setDraft({
                    ref,
                    username: username ?? "",
                    password: "",
                    host: host ?? "",
                    note: note ?? "",
                  });
                  setEditing({ ref, keep: !keyUnreadable });
                  setSaved(false);
                  usernameField.current?.focus();
                }}
              >
                {t("logins.edit")}
              </button>{" "}
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await api.invoke("loginCredentials.remove", { ref });
                    if (editing?.ref === ref) reset();
                    await client.invalidateQueries({ queryKey: QUERY });
                    return false;
                  })
                }
              >
                {t("logins.remove")}
              </button>
            </li>
          ))}
        </ul>
      )}
      <fieldset disabled={busy}>
        <legend>{editing ? t("logins.editTitle", { ref: editing.ref }) : t("logins.add")}</legend>
        {input("ref", t("logins.name"), { readOnly: editing !== undefined })}
        {input("username", t("logins.username"))}
        {input("password", t("logins.password"), { type: "password" })}
        {input("host", t("logins.host"))}
        {input("note", t("logins.note"))}
        <div className="workbench-actions">
          <button
            type="button"
            className="primary"
            disabled={!valid}
            onClick={() => {
              pending.current = {
                ref: draft.ref.trim(),
                username: draft.username.trim(),
                password: draft.password,
                host: draft.host.trim(),
                note: draft.note.trim(),
              };
              void save();
            }}
          >
            {t("logins.save")}
          </button>
          {editing && (
            <button type="button" onClick={reset}>
              {t("logins.cancel")}
            </button>
          )}
          {saved && <span role="status">{t("logins.saved")}</span>}
        </div>
      </fieldset>
      {error !== undefined && <ErrorMessage error={error} />}
      {consent && (
        <ConsentDialog
          pending={busy}
          choice={(choice) => save(choice)}
          cancel={() => {
            pending.current = empty;
            setConsent(false);
          }}
        />
      )}
    </>
  );
}
