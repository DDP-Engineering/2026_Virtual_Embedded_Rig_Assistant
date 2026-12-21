// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { type CustomRole, promptRoleIds, type SettingsPatch } from "@vera/shared";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api } from "../api/index.js";
import i18n from "../i18n.js";
import { RoleSettings } from "./role-settings.js";

vi.mock("../api/index.js", () => ({ api: { invoke: vi.fn() } }));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
  this.open = false;
};
let root: Root;
let container: HTMLDivElement;
let rerender: (customRoles: CustomRole[] | undefined) => Promise<void>;
beforeEach(async () => {
  await i18n.changeLanguage("en");
  vi.mocked(api.invoke).mockImplementation((async (channel: string, request: Record<string, unknown>) => {
    if (channel === "workbench.prompt.preview")
      return {
        system: `Preview ${(request.roles as string[]).join("+")}: ${JSON.stringify(request.customRoles)}`,
      };
    throw Error(`Unexpected ${channel}`);
  }) as never);
});
afterEach(async () => {
  await act(async () => root?.unmount());
  container?.remove();
  vi.clearAllMocks();
});
const auditor: CustomRole = {
  id: "custom.firmware-auditor",
  name: "Firmware auditor",
  description: "Reviews firmware for unsafe memory use.",
  identity: "a firmware security auditor",
  instructions: ["Check every buffer length."],
  base: "embedded",
};
async function mount(customRoles: CustomRole[] | undefined) {
  const update = vi.fn(async (_patch: SettingsPatch) => true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  rerender = (roles) =>
    act(async () =>
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(RoleSettings, { customRoles: roles, saving: false, update }),
        ),
      ),
    );
  await rerender(customRoles);
  return update;
}
const all = (selector: string) => [...container.querySelectorAll<HTMLElement>(selector)];
const one = (selector: string) => {
  const element = container.querySelector<HTMLElement>(selector);
  expect(element, selector).not.toBeNull();
  return element as HTMLElement;
};
const click = (selector: string) => act(async () => userEvent.setup().click(one(selector)));
const field = (name: string) => one(`[data-role-field="${name}"]`) as HTMLInputElement;
const fill = async (name: string, text: string) => {
  const input = field(name);
  await act(async () => {
    await userEvent.setup().clear(input);
    if (text) await userEvent.setup().type(input, text);
  });
};
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 350)));

it("lists the built-in roles locked with Duplicate and the user's roles with Edit and Delete (REQ-UX-ddbb2fd9)", async () => {
  await mount([auditor]);
  const builtin = all('[data-role-list="builtin"] [data-role-id]');
  expect(builtin.map((item) => item.dataset.roleId)).toEqual([...promptRoleIds]);
  for (const [index, item] of builtin.entries()) {
    expect(item.querySelector('[data-action="duplicate-role"]')?.getAttribute("aria-label")).toBe(
      i18n.t("settings.rolesDuplicateNamed", {
        name: i18n.t(`projects.promptProfile.${promptRoleIds[index]}`),
      }),
    );
    expect(item.querySelector('[data-action="edit-role"], [data-action="delete-role"]')).toBeNull();
    expect(item.querySelector("[data-role-locked]")?.getAttribute("title")).toBe(
      i18n.t("settings.rolesLocked"),
    );
  }
  expect(builtin[0]?.textContent).toContain(i18n.t("projects.promptProfile.architect"));
  const custom = all('[data-role-list="custom"] [data-role-id]');
  expect(custom.map((item) => item.dataset.roleId)).toEqual([auditor.id]);
  expect(custom[0]?.textContent).toContain("Firmware auditor");
  expect(custom[0]?.textContent).toContain(auditor.description);
  expect(custom[0]?.querySelector('[data-action="edit-role"]')?.getAttribute("aria-label")).toBe(
    i18n.t("settings.rolesEditNamed", { name: "Firmware auditor" }),
  );
  expect(custom[0]?.querySelector('[data-action="delete-role"]')?.getAttribute("aria-label")).toBe(
    i18n.t("settings.rolesDeleteNamed", { name: "Firmware auditor" }),
  );
});

it("creates a role from a new draft, previews the unsaved draft and saves the whole list (REQ-UX-ddbb2fd9, REQ-FUNC-a77b769f)", async () => {
  const update = await mount(undefined);
  expect(one('[data-role-list="custom"]').textContent).toContain(i18n.t("settings.rolesEmpty"));
  await click('[data-action="new-role"]');
  expect(document.activeElement).toBe(field("name"));
  await click("[data-role-editor] [data-prompt-preview] summary");
  await settle();
  expect(one("[data-prompt-preview-blocked]").textContent).toBe(i18n.t("settings.rolesPreviewIncomplete"));
  expect(vi.mocked(api.invoke)).not.toHaveBeenCalled();
  await fill("name", "Release notes");
  await fill("description", "Writes short release notes.");
  await fill("identity", "a release note writer");
  await act(async () =>
    userEvent.setup().selectOptions(field("base") as unknown as HTMLSelectElement, "writer"),
  );
  await fill("instructions", "Use one line per change.{enter}{enter}Name the version.");
  await settle();
  expect(container.querySelector("[data-prompt-preview-blocked]")).toBeNull();
  const preview = vi
    .mocked(api.invoke)
    .mock.calls.filter(([channel]) => channel === "workbench.prompt.preview")
    .at(-1);
  const draft = {
    id: "custom.release-notes",
    name: "Release notes",
    description: "Writes short release notes.",
    identity: "a release note writer",
    instructions: ["Use one line per change.", "Name the version."],
    base: "writer",
  };
  expect(preview?.[1]).toMatchObject({ roles: ["custom.release-notes"], customRoles: [draft] });
  expect(preview?.[1]).not.toHaveProperty("pinned");
  expect(update).not.toHaveBeenCalled();
  await click('[data-action="save-role"]');
  expect(update).toHaveBeenCalledWith({ customRoles: [draft] });
});

it("duplicates a built-in role as a custom role based on it, keeps an edited role's id and refuses an empty field", async () => {
  const update = await mount([auditor]);
  await click('[data-role-id="tester"] [data-action="duplicate-role"]');
  expect(field("name").value).toBe(
    i18n.t("settings.rolesCopyName", { name: i18n.t("projects.promptProfile.tester") }),
  );
  expect(field("description").value).toBe(i18n.t("projects.promptProfile.testerDescription"));
  expect(field("identity").value).toBe("a tester");
  expect((field("base") as unknown as HTMLSelectElement).value).toBe("tester");
  await click('[data-action="save-role"]');
  expect(update.mock.calls.at(-1)?.[0].customRoles?.map((role) => [role.id, role.base])).toEqual([
    [auditor.id, "embedded"],
    ["custom.tester-copy", "tester"],
  ]);

  await click(`[data-role-id="${auditor.id}"] [data-action="edit-role"]`);
  await fill("name", "Firmware reviewer");
  await click('[data-action="save-role"]');
  expect(update.mock.calls.at(-1)?.[0].customRoles?.[0]).toEqual({ ...auditor, name: "Firmware reviewer" });

  const calls = update.mock.calls.length;
  await click(`[data-role-id="${auditor.id}"] [data-action="edit-role"]`);
  await fill("identity", "");
  await click('[data-action="save-role"]');
  expect(update).toHaveBeenCalledTimes(calls);
  expect(field("identity").getAttribute("aria-invalid")).toBe("true");
  expect(one("[data-role-editor] [role=alert]").textContent).toBe(i18n.t("settings.rolesInvalid"));
});

it("deletes a custom role after confirmation and keeps it when the confirmation is cancelled", async () => {
  const update = await mount([auditor]);
  await click(`[data-role-id="${auditor.id}"] [data-action="delete-role"]`);
  expect(one("dialog[data-confirmation]").textContent).toContain(
    i18n.t("settings.rolesDeleteTitle", { name: "Firmware auditor" }),
  );
  expect(one("dialog[data-confirmation]").textContent).toContain(i18n.t("settings.rolesDeleteMessage"));
  await click("dialog[data-confirmation] [data-confirmation-cancel]");
  expect(update).not.toHaveBeenCalled();
  await click(`[data-role-id="${auditor.id}"] [data-action="delete-role"]`);
  await click("dialog[data-confirmation] [data-confirmation-accept]");
  expect(update).toHaveBeenCalledWith({ customRoles: [] });
  await rerender([]);
  expect(document.activeElement).toBe(one('[data-settings-section="roles"] h2'));
});

it("returns focus to the control that opened the editor and explains a preview without a workbench", async () => {
  vi.mocked(api.invoke).mockImplementation((async (channel: string) => {
    if (channel === "workbench.prompt.preview") throw { code: "NOT_FOUND", messageKey: "errors.NOT_FOUND" };
    throw Error(`Unexpected ${channel}`);
  }) as never);
  await mount([auditor]);
  await click(`[data-role-id="${auditor.id}"] [data-action="edit-role"]`);
  expect(document.activeElement).toBe(field("name"));
  await click("[data-role-editor] [data-prompt-preview] summary");
  await settle();
  expect(one("[data-prompt-preview-unavailable]").textContent).toBe(
    i18n.t("projects.promptProfile.previewNoWorkbench"),
  );
  await click('[data-action="cancel-role"]');
  expect(document.activeElement).toBe(one(`[data-role-id="${auditor.id}"] [data-action="edit-role"]`));
  await click('[data-role-id="tester"] [data-action="duplicate-role"]');
  await click('[data-action="cancel-role"]');
  expect(document.activeElement).toBe(one('[data-role-id="tester"] [data-action="duplicate-role"]'));
});
