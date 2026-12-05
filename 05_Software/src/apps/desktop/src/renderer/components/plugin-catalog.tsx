import { type UseQueryResult, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  type CatalogChannel,
  type CatalogPlugin,
  catalogUrl,
  type PluginCatalogView,
  type PluginPlatform,
  pluginText,
  type SettingsSnapshot,
} from "@vera/shared";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../api/index.js";
import { ErrorMessage } from "./error-message.js";
import { PluginDetails, reviewHelp } from "./plugin-contents.js";
import { CatalogDependencies } from "./plugin-dependencies.js";
import { catalogRequirements, isNewCatalogEntry } from "./plugin-library.js";
import { MaturityBadge, PluginRequirementBadges, pluginActivityLabels } from "./plugin-library-controls.js";
import { useSettingsDraft } from "./settings-page-header.js";

/** Under the `plugins` prefix, so every plugin change also reloads the catalog's installed states. */
export const catalogKey = ["plugins", "catalog"] as const;
const settingsKey = ["app.settings"];

/**
 * The plugins of `ids` that are not installed, each after the catalog plugins it requires (also when
 * they were not selected), in selection order.
 */
export function installOrder(view: PluginCatalogView, ids: readonly string[]): string[] {
  const byId = new Map(view.plugins.map((plugin) => [plugin.id, plugin]));
  const order: string[] = [];
  const visit = (id: string, path: Set<string>) => {
    const plugin = byId.get(id);
    if (!plugin || plugin.installed || order.includes(id) || path.has(id)) return;
    path.add(id);
    for (const required of plugin.requires) visit(required, path);
    order.push(id);
  };
  for (const id of ids) visit(id, new Set());
  return order;
}

/** The catalog URL and release channel take effect together after Save. */
function CatalogSourceSettings({
  changed,
  dirtyChanged,
}: {
  changed: () => void;
  dirtyChanged?: ((dirty: boolean) => void) | undefined;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const urlField = useId();
  const channelField = useId();
  const settings = useQuery({
    queryKey: settingsKey,
    queryFn: () => api.invoke("app.settings.get", {}),
  });
  const current = settings.data?.settings.plugins;
  const { draft, edits, dirty, set, reset } = useSettingsDraft(
    { url: current?.catalog ?? "", channel: current?.channel ?? "stable" },
    dirtyChanged,
  );
  const [invalid, setInvalid] = useState(false);
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const locked = busy || !settings.isSuccess;
  async function save() {
    if (locked || !dirty) return;
    const url = draft.url.trim();
    if (url && !catalogUrl(url)) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setError(undefined);
    setBusy(true);
    const { catalog: _previous, ...rest } = current ?? {};
    try {
      const snapshot: SettingsSnapshot = await api.invoke("app.settings.update", {
        plugins: {
          ...rest,
          ...(url ? { catalog: url } : {}),
          ...(edits.channel === undefined ? {} : { channel: draft.channel }),
        },
      });
      await client.cancelQueries({ queryKey: settingsKey });
      client.setQueryData(settingsKey, snapshot);
      reset();
      changed();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className="workbench-actions settings-form-actions">
        <button
          type="button"
          data-action="catalog-url-cancel"
          disabled={locked || !dirty}
          onClick={() => {
            reset();
            setInvalid(false);
            setError(undefined);
          }}
        >
          {t("workbench.cancel")}
        </button>
        <button type="submit" className="primary" data-action="catalog-url-save" disabled={locked || !dirty}>
          {t("workbench.save")}
        </button>
      </div>
      <div className="catalog-settings-row">
        <div className="catalog-url">
          <label htmlFor={urlField}>{t("plugins.catalog.url")}</label>
          <input
            id={urlField}
            type="url"
            data-catalog-url
            value={draft.url}
            disabled={locked}
            placeholder={t("plugins.catalog.urlPlaceholder")}
            aria-invalid={invalid}
            onChange={(event) => {
              set({ url: event.currentTarget.value });
              setInvalid(false);
            }}
          />
          <p className="muted">{t("plugins.catalog.urlHint")}</p>
          {invalid && <p role="alert">{t("plugins.catalog.urlInvalid")}</p>}
          <button
            type="button"
            data-action="catalog-url-default"
            disabled={locked || !draft.url}
            onClick={() => {
              set({ url: "" });
              setInvalid(false);
            }}
          >
            {t("plugins.catalog.useDefault")}
          </button>
        </div>
        <div className="catalog-channel">
          <label htmlFor={channelField}>{t("plugins.catalog.channel")}</label>
          <select
            id={channelField}
            data-catalog-channel
            value={draft.channel}
            disabled={locked}
            onChange={(event) => set({ channel: event.currentTarget.value as CatalogChannel })}
          >
            <option value="stable">{t("plugins.catalog.channels.stable")}</option>
            <option value="pre-release">{t("plugins.catalog.channels.pre-release")}</option>
          </select>
        </div>
      </div>
      {error !== undefined && <ErrorMessage error={error} />}
    </form>
  );
}
/** Why the catalog section does not show the configured remote catalog. */
function CatalogProblem({ problem }: { problem: NonNullable<PluginCatalogView["problem"]> }) {
  const { t } = useTranslation();
  const text =
    problem === "invalid"
      ? t("plugins.catalog.problemInvalid")
      : problem === "unsigned"
        ? t("plugins.catalog.problemUnsigned")
        : problem === "untrusted"
          ? t("plugins.catalog.problemUntrusted")
          : t("plugins.catalog.problemUnreachable");
  return (
    <p role="status" data-catalog-problem={problem}>
      {text}
    </p>
  );
}

/**
 * A catalog plugin before installing it: name, version, type and summary, with a warning when the host
 * platform is known and not supported, and one when a rule can write to or permanently change a device.
 */
export function CatalogItem({
  plugin,
  platform,
  installed,
  busy,
  install,
}: {
  plugin: CatalogPlugin;
  /** The host's plugin platform; undefined while unknown, which shows no platform warning. */
  platform?: PluginPlatform | undefined;
  /** The ids of the installed plugins, for the required plugins in the details. */
  installed: ReadonlySet<string>;
  busy: boolean;
  /** `programs`: Install with dependencies also installs the programs of every installed plugin. */
  install: (id: string, programs: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  // The package itself, read only when the details open: everything the review shows, before install.
  const preview = useQuery({
    queryKey: ["plugins", "catalogPreview", plugin.id, plugin.sha256],
    queryFn: () => api.invoke("plugins.catalogPreview", { id: plugin.id }),
    enabled: open,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
  const hasDependencies = plugin.requires.length > 0 || plugin.dependencies.length > 0;
  const dependencies = hasDependencies && (
    <section className="plugin-section" data-plugin-section="dependencies">
      <CatalogDependencies entry={plugin} platform={platform} installed={installed} />
    </section>
  );
  const unsupported = platform !== undefined && !plugin.platforms.includes(platform);
  const risky = plugin.risk === "device-write" || plugin.risk === "irreversible";
  return (
    <li className="plugin-card" data-catalog-plugin={plugin.id}>
      <div className="plugin-card-top">
        <p className="plugin-heading">
          <strong>{plugin.name}</strong>
          {isNewCatalogEntry(plugin.addedAt) && (
            <span className="risk-badge">{t("plugins.library.newBadge")}</span>
          )}
          <span>{plugin.version}</span>
          <MaturityBadge version={plugin.version} />
          <span className="risk-badge" data-tier={plugin.tier}>
            {plugin.tier === "official" ? t("plugins.tier.official") : t("plugins.tier.community")}
          </span>
          <PluginRequirementBadges requirements={catalogRequirements(plugin)} />
        </p>
        <div className="workbench-actions plugin-top-actions">
          {!plugin.installed && (
            <>
              <button
                type="button"
                data-action="catalog-install"
                disabled={busy}
                onClick={() => install(plugin.id, false)}
              >
                {t("plugins.catalog.installAction")}
              </button>
              {hasDependencies && (
                <button
                  type="button"
                  data-action="catalog-install-all"
                  disabled={busy}
                  onClick={() => install(plugin.id, true)}
                >
                  {t("plugins.catalog.installWithDependencies")}
                </button>
              )}
            </>
          )}
          {plugin.update && (
            <button
              type="button"
              data-action="catalog-update"
              disabled={busy}
              onClick={() => install(plugin.id, false)}
            >
              {t("plugins.catalog.update", { version: plugin.version })}
            </button>
          )}
        </div>
      </div>
      <p>{pluginText(plugin, i18n.language).summary}</p>
      {unsupported && (
        <p role="note" data-catalog-warning="platform">
          {t("plugins.catalog.platformWarning", { platforms: plugin.platforms.join(", ") })}
        </p>
      )}
      {risky && (
        <p role="note" data-catalog-warning="risk" data-risk={plugin.risk}>
          {plugin.risk === "irreversible"
            ? t("plugins.catalog.riskWarning.irreversible")
            : t("plugins.catalog.riskWarning.device-write")}
        </p>
      )}
      {plugin.installed && (
        <p className="muted" data-installed>
          {t("plugins.catalog.installed", { version: plugin.installed.version ?? "?" })}
        </p>
      )}
      <details className="plugin-details" open={open}>
        {/* biome-ignore lint/a11y/noStaticElementInteractions: summary is the native disclosure control; React owns open. */}
        <summary
          data-action="plugin-expand"
          onClick={(event) => {
            event.preventDefault();
            setOpen((value) => !value);
          }}
        >
          {t("plugins.library.details")}
        </summary>
        {open && (
          <div className="plugin-expanded">
            {preview.isError && <ErrorMessage error={preview.error} />}
            {preview.data?.manifest ? (
              <PluginDetails
                card
                manifest={preview.data.manifest}
                composition={preview.data.composition}
                help={reviewHelp(preview.data, i18n.language)}
                facts={<PluginDiscoveryFacts entry={plugin} />}
              >
                {dependencies}
              </PluginDetails>
            ) : (
              <>
                {preview.isPending && <p className="muted">{t("plugins.details.loading")}</p>}
                <dl className="plugin-facts">
                  <dt>{t("plugins.id")}</dt>
                  <dd>
                    <code>{plugin.id}</code>
                  </dd>
                  <dt>{t("plugins.library.ecosystem")}</dt>
                  <dd>{plugin.ecosystem}</dd>
                  <PluginDiscoveryFacts entry={plugin} />
                </dl>
                {dependencies}
              </>
            )}
          </div>
        )}
      </details>
    </li>
  );
}

/** Publication facts are distinct from installation/check times, including unknown dates. */
export function PluginDiscoveryFacts({ entry }: { entry?: CatalogPlugin | undefined }) {
  const { t } = useTranslation();
  const activities = pluginActivityLabels(t);
  return (
    <>
      <dt>{t("plugins.library.activity")}</dt>
      <dd>
        {entry?.activities.length
          ? entry.activities.map((value) => activities[value]).join(", ")
          : t("plugins.library.unclassified")}
      </dd>
      <dt>{t("plugins.library.addedAt")}</dt>
      <dd>{entry?.addedAt ?? t("plugins.library.dateUnavailable")}</dd>
      <dt>{t("plugins.library.updatedAt")}</dt>
      <dd>{entry?.updatedAt ?? t("plugins.library.dateUnavailable")}</dd>
    </>
  );
}

/** Explicit refresh action shares the global management toolbar. */
export function CatalogUpdateCheck() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<unknown>();
  async function check() {
    setChecking(true);
    setError(undefined);
    try {
      client.setQueryData(catalogKey, await api.invoke("plugins.catalog", { refresh: true }));
    } catch (failure) {
      setError(failure);
    } finally {
      setChecking(false);
    }
  }
  return (
    <>
      <button type="button" data-action="catalog-check" disabled={checking} onClick={() => void check()}>
        {checking ? t("plugins.catalog.checking") : t("plugins.catalog.check")}
      </button>
      {error !== undefined && <ErrorMessage error={error} />}
    </>
  );
}

/** Source settings stay above the library; packs are installed through Install a pack (plugin-packs.tsx). */
export function CatalogSettings({
  catalog,
  dirtyChanged,
}: {
  catalog: UseQueryResult<PluginCatalogView>;
  dirtyChanged?: ((dirty: boolean) => void) | undefined;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const view = catalog.data;
  return (
    <section className="plugin-catalog" data-plugin-catalog aria-label={t("plugins.catalog.title")}>
      {catalog.isPending && <p role="status">{t("home.loading")}</p>}
      {catalog.isError && <ErrorMessage error={catalog.error} />}
      {view && view.source !== "bundled" && (
        <p className="muted" data-catalog-source={view.source}>
          {view.source === "remote"
            ? t("plugins.catalog.remote", { url: view.url ?? "" })
            : t("plugins.catalog.none")}
        </p>
      )}
      {view?.problem && <CatalogProblem problem={view.problem} />}
      <details className="plugin-catalog-settings">
        <summary>{t("plugins.library.catalogSettings")}</summary>
        <CatalogSourceSettings
          changed={() => void client.invalidateQueries({ queryKey: catalogKey })}
          dirtyChanged={dirtyChanged}
        />
      </details>
    </section>
  );
}
