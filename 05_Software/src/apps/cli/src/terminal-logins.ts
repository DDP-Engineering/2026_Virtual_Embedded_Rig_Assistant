import {
  credentialReferenceSchema,
  type LoginCredential,
  type LoginCredentialList,
  loginCredentialListSchema,
  loginCredentialSchema,
  type TerminalCall,
  type TerminalLoginsRequest,
} from "@vera/shared";
import type { ControlCopy } from "./terminal-control-copy.js";
import { loginCopy } from "./terminal-login-copy.js";
import { type MenuRow, NestedMenu } from "./terminal-menu.js";

type Draft = { ref: string; username: string; password: string; host: string; note: string; stored: boolean };
const limits = { username: 256, host: 2048, note: 1024 } as const;

/** The user's logins, kept by Desktop. The password is typed only into a hidden field and never shown back. */
export async function openLogins(
  call: (request: TerminalCall) => Promise<unknown>,
  copy: ControlCopy,
  title: string,
  close: () => Promise<void>,
) {
  const s = copy.settings,
    c = loginCopy[copy.experience.language];
  const send = async (request: TerminalLoginsRequest) =>
    loginCredentialListSchema.parse(await call({ op: "logins", request }));
  let list: LoginCredentialList = await send({ action: "list" });
  const menu = new NestedMenu(copy, title, rows, close);
  function rows(): MenuRow[] {
    return [
      ...list.credentials.map((entry) => ({
        label:
          [entry.ref, entry.username, entry.host, entry.keyUnreadable && c.unreadable]
            .filter(Boolean)
            .join("  ·  ") + "  ›",
        select: () =>
          edit({
            ref: entry.ref,
            username: entry.username ?? "",
            password: "",
            host: entry.host ?? "",
            note: entry.note ?? "",
            stored: !entry.keyUnreadable,
          }),
      })),
      {
        label: c.add + "  ›",
        select: () => edit({ ref: "", username: "", password: "", host: "", note: "", stored: false }),
      },
    ];
  }
  function text(field: "username" | "host" | "note", draft: Draft) {
    menu.field(
      c[field],
      false,
      (value) => {
        if (value.length > limits[field] || /\p{Cc}/u.test(value)) return false;
        draft[field] = value.trim();
        return true;
      },
      c.textInvalid,
      draft[field],
    );
  }
  function edit(draft: Draft) {
    const known = list.credentials.some((entry) => entry.ref === draft.ref);
    menu.push(draft.ref || c.add, () => [
      {
        label: c.name + "  ·  " + (draft.ref || c.unset) + (known ? "" : "  ›"),
        select: () => {
          if (known) return;
          menu.field(
            c.name,
            false,
            (value) => {
              if (!credentialReferenceSchema.safeParse(value.trim()).success) return false;
              draft.ref = value.trim();
              return true;
            },
            c.nameInvalid,
            draft.ref,
          );
        },
      },
      {
        label: c.username + "  ·  " + (draft.username || c.unset) + "  ›",
        select: () => text("username", draft),
      },
      {
        label:
          c.password + "  ·  " + (draft.password ? "••••" : draft.stored ? c.unchanged : c.unset) + "  ›",
        select: () =>
          menu.field(
            c.password,
            true,
            (value) => {
              if (!value || value.length > 1024 || /\p{Cc}/u.test(value)) return false;
              draft.password = value;
              return true;
            },
            c.textInvalid,
          ),
      },
      { label: c.host + "  ·  " + (draft.host || c.unset) + "  ›", select: () => text("host", draft) },
      { label: c.note + "  ·  " + (draft.note || c.unset) + "  ›", select: () => text("note", draft) },
      { label: c.save, select: () => save(draft, known) },
      ...(known ? [{ label: c.remove, select: () => remove(draft.ref) }] : []),
      { label: c.back, select: () => menu.back() },
    ]);
  }
  async function save(draft: Draft, known: boolean) {
    if (!draft.ref || !draft.username) {
      menu.message = c.nameRequired;
      return;
    }
    if (!known && list.credentials.some((entry) => entry.ref === draft.ref)) {
      menu.message = c.exists;
      return;
    }
    if (!draft.password && !draft.stored) {
      menu.message = c.passwordRequired;
      return;
    }
    const login: LoginCredential = loginCredentialSchema.parse({
      ref: draft.ref,
      username: draft.username,
      ...(draft.password && { password: draft.password }),
      ...(draft.host && { host: draft.host }),
      ...(draft.note && { note: draft.note }),
    });
    list = await send({ action: "save", login });
    // Cleared only once saved: a failed save keeps the typed password for the next attempt.
    draft.password = "";
    menu.back();
    menu.message = s.saved;
  }
  function remove(ref: string) {
    menu.confirm(c.remove + "  ·  " + ref, async () => {
      list = await send({ action: "remove", ref });
      menu.back();
      menu.message = s.saved;
    });
  }
  return menu;
}
