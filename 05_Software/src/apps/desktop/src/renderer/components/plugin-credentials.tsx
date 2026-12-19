import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type PluginCredentialList, type PluginCredentialScope, secretMinLength } from "@vera/shared";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../api/index.js";
import { ConsentDialog } from "./consent-dialog.js";
import { ErrorMessage } from "./error-message.js";
import "./web-access.css";

type Draft = { ref: string; username: string; password: string };
const empty: Draft = { ref: "", username: "", password: "" };

/** The texts of one scope's section; every key is a literal so the catalog check sees it. */
function useScopeText(scope: PluginCredentialScope) {
  const { t } = useTranslation();
  if (scope === "mqtt")
    return {
      title: t("settings.mqttCredentials"),
      description: t("mqttCredentials.description"),
      loading: t("mqttCredentials.loading"),
      none: t("mqttCredentials.none"),
      stored: (storage: string) => t("mqttCredentials.stored", { storage }),
      remove: t("mqttCredentials.remove"),
      replace: t("mqttCredentials.replace"),
      add: t("mqttCredentials.add"),
      reference: t("mqttCredentials.reference"),
      referenceHint: t("mqttCredentials.referenceHint"),
      username: t("mqttCredentials.username") as string | undefined,
      secret: t("mqttCredentials.password"),
      save: t("mqttCredentials.save"),
      saved: t("mqttCredentials.saved"),
    };
  if (scope === "codesys")
    return {
      title: t("settings.codesysCredentials"),
      description: t("codesysCredentials.description"),
      loading: t("codesysCredentials.loading"),
      none: t("codesysCredentials.none"),
      stored: (storage: string) => t("codesysCredentials.stored", { storage }),
      remove: t("codesysCredentials.remove"),
      replace: t("codesysCredentials.replace"),
      add: t("codesysCredentials.add"),
      reference: t("codesysCredentials.reference"),
      referenceHint: t("codesysCredentials.referenceHint"),
      username: t("codesysCredentials.username") as string | undefined,
      secret: t("codesysCredentials.password"),
      save: t("codesysCredentials.save"),
      saved: t("codesysCredentials.saved"),
    };
  return {
    title: t("settings.wokwiTokens"),
    description: t("wokwiTokens.description"),
    loading: t("wokwiTokens.loading"),
    none: t("wokwiTokens.none"),
    stored: (storage: string) => t("wokwiTokens.stored", { storage }),
    remove: t("wokwiTokens.remove"),
    replace: t("wokwiTokens.replace"),
    add: t("wokwiTokens.add"),
    reference: t("wokwiTokens.reference"),
    referenceHint: t("wokwiTokens.referenceHint"),
    username: undefined as string | undefined,
    secret: t("wokwiTokens.token"),
    save: t("wokwiTokens.save"),
    saved: t("wokwiTokens.saved"),
  };
}
type ScopeText = ReturnType<typeof useScopeText>;

const channels = {
  list: (scope: PluginCredentialScope) => api.invoke("pluginCredentials.list", { scope }),
  save: (scope: PluginCredentialScope, draft: Draft, storageConsent: boolean | undefined) => {
    const consent = storageConsent === undefined ? {} : { storageConsent };
    const common = { ref: draft.ref, ...consent };
    if (scope === "wokwi")
      return api.invoke("pluginCredentials.save", { scope, ...common, token: draft.password });
    if (scope === "codesys")
      return api.invoke("pluginCredentials.save", {
        scope,
        ...common,
        username: draft.username,
        password: draft.password,
      });
    return api.invoke("pluginCredentials.save", {
      scope,
      ...common,
      password: draft.password,
      ...(draft.username ? { username: draft.username } : {}),
    });
  },
  remove: (scope: PluginCredentialScope, ref: string) =>
    api.invoke("pluginCredentials.remove", { scope, ref }),
};

/**
 * MQTT credentials or Wokwi tokens in the Configuration of their plugin (mqtt-tools, wokwi): secrets never shown back.
 */
export function PluginCredentialsPanel({ scope }: { scope: PluginCredentialScope }) {
  const text = useScopeText(scope);
  const query = useQuery({
    queryKey: [`${scope}.credentials.list`],
    queryFn: () => channels.list(scope),
  });
  return (
    <section className={`web-access ${scope}-credentials`} data-configuration-form={scope}>
      <h3>{text.title}</h3>
      <p className="muted">{text.description}</p>
      {query.isPending && <p role="status">{text.loading}</p>}
      {query.error && <ErrorMessage error={query.error} />}
      {query.data && <PluginCredentialsForm scope={scope} text={text} list={query.data} />}
    </section>
  );
}

function PluginCredentialsForm({
  scope,
  text,
  list,
}: {
  scope: PluginCredentialScope;
  text: ScopeText;
  list: PluginCredentialList;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const storage = {
    encrypted: t("webAccess.storage.encrypted"),
    unprotected: t("webAccess.storage.unprotected"),
    memory: t("webAccess.storage.memory"),
  };
  const [draft, setDraft] = useState<Draft>(empty);
  const formId = useId();
  // H6: a value too short to be masked is saved as asked, with a note that it stays visible.
  const shortSecret = draft.password.length > 0 && draft.password.length < secretMinLength;
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<unknown>();
  const [consent, setConsent] = useState(false);
  const pending = useRef<Draft>(empty);
  // The plugin page's Configuration states follow every stored or removed reference.
  const refresh = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: [`${scope}.credentials.list`] }),
      client.invalidateQueries({ queryKey: ["plugin-configuration"] }),
    ]);
  const secretField = useRef<HTMLInputElement>(null);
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
      const result = await channels.save(scope, pending.current, storageConsent);
      if (result.status === "consent-required") {
        setConsent(true);
        return false;
      }
      setConsent(false);
      pending.current = empty;
      setDraft(empty);
      await refresh();
      return true;
    });
  const valid = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/.test(draft.ref.trim()) && draft.password.length > 0;
  return (
    <>
      {list.credentials.length === 0 ? (
        <p className="muted" role="note">
          {text.none}
        </p>
      ) : (
        <ul className="plugin-credential-list">
          {list.credentials.map(({ ref, storage: location, keyUnreadable }) => (
            <li key={ref} data-credential={ref}>
              <code>{ref}</code>{" "}
              {keyUnreadable ? (
                <span role="status" data-key-unreadable>
                  {t("webAccess.keyUnreadable")}
                </span>
              ) : (
                <span className="muted">{text.stored(storage[location ?? "encrypted"])}</span>
              )}{" "}
              <button
                type="button"
                data-action="credential-replace"
                disabled={busy}
                onClick={() => {
                  // Saving under a stored reference replaces that credential.
                  setDraft({ ref, username: "", password: "" });
                  setSaved(false);
                  secretField.current?.focus();
                }}
              >
                {text.replace}
              </button>{" "}
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await channels.remove(scope, ref);
                    await refresh();
                    return false;
                  })
                }
              >
                {text.remove}
              </button>
            </li>
          ))}
        </ul>
      )}
      <fieldset disabled={busy}>
        <legend>{text.add}</legend>
        <label>
          {text.reference}
          <input
            value={draft.ref}
            spellCheck={false}
            autoComplete="off"
            pattern="[a-z0-9](?:[a-z0-9\-]{0,62}[a-z0-9])?"
            onChange={(event) => setDraft({ ...draft, ref: event.target.value })}
          />
        </label>
        <p className="muted">{text.referenceHint}</p>
        {text.username !== undefined && (
          <label>
            {text.username}
            <input
              value={draft.username}
              spellCheck={false}
              autoComplete="off"
              onChange={(event) => setDraft({ ...draft, username: event.target.value })}
            />
          </label>
        )}
        <label>
          {text.secret}
          <input
            ref={secretField}
            type="password"
            autoComplete="off"
            value={draft.password}
            onChange={(event) => setDraft({ ...draft, password: event.target.value })}
            aria-describedby={shortSecret ? `${formId}-short` : undefined}
          />
        </label>
        {shortSecret && (
          <p id={`${formId}-short`} className="muted" data-short-secret>
            {t("secretMasking.short", { count: secretMinLength })}
          </p>
        )}
        <div className="workbench-actions">
          <button
            type="button"
            disabled={!valid}
            onClick={() => {
              pending.current = { ...draft, ref: draft.ref.trim() };
              void save();
            }}
          >
            {text.save}
          </button>
          {saved && <span role="status">{text.saved}</span>}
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
