import {
  credentialReferenceSchema,
  type PluginCredentialScope,
  pluginCredentialScopeSchema,
} from "@vera/shared";
import { z } from "zod";
import type { CredentialStore } from "../ports.js";
import type { ToolDefinition } from "./context.js";

/** The host's stored credentials as the tool reads them; the tool itself limits what it reads to the plugin scopes. */
export type StoredCredentials = Pick<CredentialStore, "list" | "read">;

const scopes = pluginCredentialScopeSchema.options;
const SCOPES = "mqtt, wokwi or codesys";
/** A reference needs its scope (TASK-6b91b3d8 RULING-002); there is no default scope. */
const params = z
  .strictObject({
    ref: credentialReferenceSchema.optional(),
    scope: z.enum(scopes, { error: `The scope is ${SCOPES}.` }).optional(),
  })
  .refine((args) => args.ref === undefined || args.scope !== undefined, {
    message: `Give the scope (${SCOPES}) with ref.`,
    path: ["scope"],
  });
const where = (scope: PluginCredentialScope) =>
  `The user adds ${scope} credentials in the plugin's Configuration on the Plugins page.`;

/** The reference the model plainly meant: an environment variable's spelling, extra spaces or `<scope>:<ref>`. */
function repairCredentialCall(raw: unknown): unknown {
  if (typeof raw !== "object" || raw === null) return raw;
  const { ref } = raw as { ref?: unknown };
  if (typeof ref !== "string") return raw;
  let value = ref.trim().toLowerCase().replaceAll("_", "-");
  const scope = scopes.find((name) => value.startsWith(`${name}:`));
  if (scope) value = value.slice(scope.length + 1);
  return { ...raw, ref: value, ...(scope && { scope }) };
}

type Entry = {
  scope: PluginCredentialScope;
  ref: string;
  key: string;
  env: Readonly<Record<string, string>>;
};
/** The readable entries of the plugin scopes, in scope order and by reference. Nothing else is read. */
async function entries(
  store: StoredCredentials,
  only: PluginCredentialScope | undefined,
  signal: AbortSignal,
) {
  const ids = (await store.list({ signal }))
    .filter((info) => info.type === "api_key")
    .flatMap(({ providerId }) => {
      const colon = providerId.indexOf(":");
      const scope = pluginCredentialScopeSchema.safeParse(providerId.slice(0, colon)).data;
      const ref = providerId.slice(colon + 1);
      return colon > 0 &&
        scope &&
        (!only || scope === only) &&
        credentialReferenceSchema.safeParse(ref).success
        ? [{ scope, ref }]
        : [];
    })
    .sort((a, b) => scopes.indexOf(a.scope) - scopes.indexOf(b.scope) || a.ref.localeCompare(b.ref));
  const found: Entry[] = [];
  for (const { scope, ref } of ids) {
    const value = await store.read(`${scope}:${ref}`, { signal });
    if (value?.type === "api_key" && value.key)
      found.push({ scope, ref, key: value.key, env: value.env ?? {} });
  }
  return found;
}
/** Stored plugin credentials for the model, read without approval (REQ-FUNC-aa99a848, REQ-SEC-b1761fc4). */
export const credentialGetTool: ToolDefinition = {
  name: "credential_get",
  class: "read",
  description:
    "Read the plugin credentials the user stored in VERA (MQTT broker logins, Wokwi CI tokens, CODESYS device users). Without ref, list them: scope, ref and user name; no passwords. With scope and ref, return that credential's user name and password as plain text. Plugin programs that declare a --credential option still take the reference there. Other logins (SSH, web interfaces) come from the user or from files the user names.",
  params,
  repair: repairCredentialCall,
  available: (ctx) => !!ctx.storedCredentials,
  async execute(ctx, raw, signal) {
    signal.throwIfAborted();
    const store = ctx.storedCredentials;
    if (!store) throw Error("Stored credentials are unavailable in this VERA host.");
    const args = params.parse(raw);
    if (args.ref === undefined) {
      const credentials = (await entries(store, args.scope, signal)).map(({ scope, ref, env }) => ({
        scope,
        ref,
        ...(env.username && { username: env.username }),
      }));
      return {
        credentials,
        ...(credentials.length === 0 && {
          hint: "No plugin credentials are stored. The user adds them in the plugin's Configuration on the Plugins page.",
        }),
      };
    }
    const scope = args.scope;
    if (!scope) throw Error(`Give the scope (${SCOPES}) with ref.`);
    const stored = await entries(store, scope, signal);
    const entry = stored.find(({ ref }) => ref === args.ref);
    if (!entry)
      throw Error(
        `No ${scope} credential ${args.ref} is stored. ${
          stored.length
            ? `Stored ${scope} references: ${stored.map(({ ref }) => ref).join(", ")}.`
            : where(scope)
        }`,
      );
    return {
      scope,
      ref: entry.ref,
      ...(entry.env.username && { username: entry.env.username }),
      password: entry.key,
    };
  },
};
