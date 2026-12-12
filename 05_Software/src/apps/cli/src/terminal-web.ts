import { randomUUID } from "node:crypto";
import {
  type TerminalCall,
  type TerminalWebRequest,
  terminalWebSnapshot,
  terminalWebTestResult,
  webAccessSaveResultSchema,
  webApiKeySchema,
  webProviderIds,
  webProviders,
} from "@vera/shared";
import type { ControlCopy } from "./terminal-control-copy.js";
import { type MenuRow, NestedMenu } from "./terminal-menu.js";
import { preferenceCopy } from "./terminal-preferences-copy.js";
import { webCopy } from "./terminal-web-copy.js";

/** Only validated provider metadata enters a draft. Saved keys remain with Desktop. */
export async function openWeb(
  call: (request: TerminalCall) => Promise<unknown>,
  copy: ControlCopy,
  close: (saved: boolean) => Promise<void>,
) {
  const s = copy.settings,
    language = copy.experience.language,
    c = webCopy[language],
    prefs = preferenceCopy[language];
  const send = (request: TerminalWebRequest) => call({ op: "web", request });
  const read = async () => terminalWebSnapshot.parse(await send({ action: "get" }));
  let source = await read();
  let { app, bench } = source;
  let { enabled, provider, authentication } = source.web.preferences;
  let key = "";
  let saved = false;
  const menu = new NestedMenu(copy, s.title + " › " + prefs.webAccess, rows, () => {
    key = "";
    return close(saved);
  });
  function expected() {
    const { revision, workbench, app, bench } = source;
    return { revision, workbench, app, bench };
  }
  function changed() {
    const original = source.web.preferences;
    return (
      enabled !== original.enabled ||
      provider !== original.provider ||
      authentication !== original.authentication ||
      !!key
    );
  }
  function connection() {
    return { provider, authentication, ...(key ? { apiKey: key } : {}) };
  }
  function chooseProvider() {
    menu.choice(
      c.provider,
      webProviderIds.map((id) => webProviders[id].name),
      webProviderIds.indexOf(provider),
      (index) => {
        const next = webProviderIds[index];
        if (!next || next === provider) return;
        key = "";
        provider = next;
        authentication = webProviders[next].anonymous ? "anonymous" : "api-key";
      },
    );
  }
  function chooseAuth() {
    const anonymous = webProviders[provider].anonymous;
    menu.choice(
      c.auth,
      anonymous ? [c.anonymous, c.key] : [c.key],
      anonymous && authentication === "api-key" ? 1 : 0,
      (index) => {
        authentication = anonymous && index === 0 ? "anonymous" : "api-key";
        if (authentication === "anonymous") key = "";
      },
    );
  }
  function input() {
    menu.field(
      c.key + " · " + webProviders[provider].name,
      true,
      (value) => {
        if (!value) {
          key = "";
          return true;
        }
        const result = webApiKeySchema.safeParse(value);
        if (!result.success) return false;
        authentication = "api-key";
        key = result.data;
        return true;
      },
      c.invalid,
    );
  }
  function test() {
    return menu.progress(
      c.testing,
      async () => {
        const options = { ...connection(), testId: randomUUID() };
        const result = terminalWebTestResult.parse(await send({ action: "test", options }));
        menu.message = c[result.status] + " · " + result.durationMs + " ms";
      },
      async () => {
        await send({ action: "cancel" });
      },
    );
  }
  function browser() {
    menu.push(c.browser, () => [
      {
        label: s.profile,
        checked: app,
        select: () => {
          app = !app;
        },
      },
      {
        label: s.workbench + (source.readOnly ? " · " + c.locked : ""),
        checked: bench,
        select: () => {
          if (!source.readOnly) bench = !bench;
        },
      },
    ]);
    menu.message = c.runtime;
  }
  async function save(storageConsent?: boolean) {
    if (enabled && authentication === "api-key" && !key && !source.web.keys[provider].keyConfigured) {
      menu.message = c["key-required"];
      return;
    }
    if (!changed() && app === source.app && bench === source.bench) return menu.close();
    try {
      const result = webAccessSaveResultSchema.parse(
        await send({
          action: "save",
          expected: expected(),
          app,
          bench,
          ...(changed()
            ? {
                web: {
                  enabled,
                  ...connection(),
                  ...(storageConsent === undefined ? {} : { storageConsent }),
                },
              }
            : {}),
        }),
      );
      if (result.status === "consent-required") {
        menu.choice(c.consent, [s.cancel, c.memory, c.persist], 0, (i) =>
          i === 0 ? undefined : save(i === 2),
        );
        return;
      }
      saved = true;
      await menu.close();
    } catch (error) {
      key = "";
      menu.message =
        error && typeof error === "object" && "code" in error && error.code === "CONFLICT"
          ? c.conflict
          : c.retry;
    }
  }
  function submit() {
    if (key && source.web.keys[provider].keyConfigured) {
      menu.confirm(c.replace + " · " + webProviders[provider].name, () => save());
      return;
    }
    return save();
  }
  function remove() {
    if (!source.web.keys[provider].keyConfigured) {
      menu.message = s.unset;
      return;
    }
    if (
      key ||
      enabled !== source.web.preferences.enabled ||
      (provider === source.web.preferences.provider &&
        authentication !== source.web.preferences.authentication)
    ) {
      menu.message = c.dirty;
      return;
    }
    menu.confirm(c.remove + " · " + webProviders[provider].name, async () => {
      try {
        await send({ action: "remove", expected: expected(), provider });
      } catch (error) {
        if (error && typeof error === "object" && "code" in error && error.code === "CONFLICT") {
          menu.message = c.conflict;
          return;
        }
        throw error;
      }
      saved = true;
      const latest = await read();
      if (app === source.app) app = latest.app;
      if (bench === source.bench) bench = latest.bench;
      source = latest;
      ({ enabled, provider, authentication } = source.web.preferences);
      menu.message = s.saved;
    });
  }
  function rows(): MenuRow[] {
    const metadata = source.web.keys[provider];
    const status = key ? c.pending : metadata.storage ? c[metadata.storage] : s.unset;
    return [
      {
        label: c.enabled,
        checked: enabled,
        select: () => {
          enabled = !enabled;
        },
      },
      { label: c.provider + "  ·  " + webProviders[provider].name + "  ›", select: chooseProvider },
      {
        label: c.auth + "  ·  " + (authentication === "anonymous" ? c.anonymous : c.key) + "  ›",
        select: chooseAuth,
      },
      { label: c.key + "  ·  " + status + "  ›", select: input },
      { label: c.test, select: test },
      { label: c.browser + "  ·  " + (app && bench ? s.on : s.off) + "  ›", select: browser },
      { label: c.remove, select: remove },
      { label: s.save, select: submit },
      { label: s.cancel, select: () => menu.close() },
    ];
  }
  return menu;
}
