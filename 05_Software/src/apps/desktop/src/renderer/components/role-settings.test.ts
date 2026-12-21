// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import {
  builtinRoleIdentities,
  builtinRoleInstructions,
  type CustomRole,
  promptRoleIds,
  type SettingsPatch,
} from "@vera/shared";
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
const roleSelect = () => one("[data-role-select]") as HTMLSelectElement;
const choose = (role: string) => act(async () => userEvent.setup().selectOptions(roleSelect(), role));
const label = (action: string) => one(`[data-action="${action}-role"]`).getAttribute("aria-label");
const disabled = (action: string) => (one(`[data-action="${action}-role"]`) as HTMLButtonElement).disabled;
const previewCalls = () =>
  vi.mocked(api.invoke).mock.calls.filter(([channel]) => channel === "workbench.prompt.preview");
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 350)));

it("shows every role in one drop-down and the selected role's fields read-only, with Edit and Delete only for the user's roles (REQ-UX-ddbb2fd9)", async () => {
  await mount([auditor]);
  expect([...roleSelect().options].map((option) => option.value)).toEqual([...promptRoleIds, auditor.id]);
  expect([...roleSelect().querySelectorAll("optgroup")].map((group) => group.label)).toEqual([
    i18n.t("settings.rolesBuiltin"),
    i18n.t("settings.rolesCustom"),
  ]);
  expect(roleSelect().value).toBe("electronics");
  await choose("tester");
  const tester = i18n.t("projects.promptProfile.tester");
  expect(field("name").value).toBe(tester);
  expect(field("description").value).toBe(i18n.t("projects.promptProfile.testerDescription"));
  expect(field("identity").value).toBe(builtinRoleIdentities.tester);
  expect(field("instructions").value).toBe(builtinRoleInstructions.tester.join("\n"));
  for (const name of ["name", "description", "identity", "instructions"])
    expect(field(name).readOnly).toBe(true);
  expect(container.querySelector('[data-role-field="base"]')).toBeNull();
  expect(one("[data-role-locked]").textContent).toBe(i18n.t("settings.rolesLocked"));
  expect([disabled("clone"), disabled("edit"), disabled("delete")]).toEqual([false, true, true]);
  expect([label("clone"), label("edit"), label("delete")]).toEqual([
    i18n.t("settings.rolesCloneNamed", { name: tester }),
    i18n.t("settings.rolesEditNamed", { name: tester }),
    i18n.t("settings.rolesDeleteNamed", { name: tester }),
  ]);

  await choose(auditor.id);
  expect(field("name").value).toBe("Firmware auditor");
  expect(field("instructions").value).toBe("Check every buffer length.");
  expect((field("base") as unknown as HTMLSelectElement).value).toBe("embedded");
  expect((field("base") as unknown as HTMLSelectElement).disabled).toBe(true);
  expect(container.querySelector("[data-role-locked]")).toBeNull();
  expect([disabled("clone"), disabled("edit"), disabled("delete")]).toEqual([false, false, false]);
  expect(label("edit")).toBe(i18n.t("settings.rolesEditNamed", { name: "Firmware auditor" }));
  expect(field("base").closest(".role-field-pair")).toBe(field("name").closest(".role-field-pair"));
  expect(container.querySelector("small, .role-settings-intro")).toBeNull();
  expect((one("[data-settings-header] [data-settings-save]") as HTMLButtonElement).disabled).toBe(true);
  expect((one("[data-settings-header] [data-settings-cancel]") as HTMLButtonElement).disabled).toBe(true);
});

it("previews the selected saved role, built-in or custom, with the saved roles (REQ-UX-ddbb2fd9)", async () => {
  await mount([auditor]);
  await choose("tester");
  await click("[data-role-form] [data-prompt-preview] summary");
  await settle();
  expect(previewCalls().at(-1)?.[1]).toMatchObject({ roles: ["tester"], customRoles: [auditor] });
  expect(one("[data-role-form] [data-prompt-preview]").textContent).toContain("Preview tester");
  await choose(auditor.id);
  await settle();
  expect(previewCalls().at(-1)?.[1]).toMatchObject({ roles: [auditor.id], customRoles: [auditor] });
  expect(one("[data-role-form] [data-prompt-preview]").textContent).toContain(`Preview ${auditor.id}`);
});

it("clones a built-in role with its description, identity and instructions, previews the draft and selects the saved copy (REQ-UX-ddbb2fd9, REQ-FUNC-a77b769f)", async () => {
  const update = await mount([auditor]);
  await choose("tester");
  await click('[data-action="clone-role"]');
  expect(document.activeElement).toBe(field("name"));
  expect(field("name").readOnly).toBe(false);
  expect(roleSelect().disabled).toBe(true);
  expect((one("[data-settings-header] [data-settings-save]") as HTMLButtonElement).disabled).toBe(false);
  expect((one("[data-settings-header] [data-settings-cancel]") as HTMLButtonElement).disabled).toBe(false);
  const tester = i18n.t("projects.promptProfile.tester");
  expect(field("name").value).toBe(i18n.t("settings.rolesCopyName", { name: tester }));
  expect(field("description").value).toBe(i18n.t("projects.promptProfile.testerDescription"));
  expect(field("identity").value).toBe(builtinRoleIdentities.tester);
  expect(field("instructions").value).toBe(builtinRoleInstructions.tester.join("\n"));
  expect((field("base") as unknown as HTMLSelectElement).value).toBe("tester");
  await fill("name", "Release tester");
  const copy = {
    id: "custom.release-tester",
    name: "Release tester",
    description: i18n.t("projects.promptProfile.testerDescription"),
    identity: builtinRoleIdentities.tester,
    instructions: [...builtinRoleInstructions.tester],
    base: "tester",
  };
  await click("[data-role-form] [data-prompt-preview] summary");
  await settle();
  expect(previewCalls().at(-1)?.[1]).toMatchObject({ roles: [copy.id], customRoles: [auditor, copy] });
  expect(previewCalls().at(-1)?.[1]).not.toHaveProperty("pinned");
  expect(update).not.toHaveBeenCalled();
  await click("[data-settings-save]");
  expect(update).toHaveBeenCalledWith({ customRoles: [auditor, copy] });
  await rerender([auditor, copy as CustomRole]);
  expect(roleSelect().value).toBe(copy.id);
  expect(document.activeElement).toBe(roleSelect());
  expect(field("name").readOnly).toBe(true);
});

it("renames a custom role under its id and refuses an incomplete form without saving (REQ-UX-ddbb2fd9)", async () => {
  const update = await mount([auditor]);
  await choose(auditor.id);
  await click('[data-action="edit-role"]');
  expect(one("[data-role-form] h3").textContent).toBe(
    i18n.t("settings.rolesEditTitle", { name: "Firmware auditor" }),
  );
  await fill("name", "Firmware reviewer");
  await click("[data-settings-save]");
  expect(update).toHaveBeenLastCalledWith({ customRoles: [{ ...auditor, name: "Firmware reviewer" }] });
  await rerender([{ ...auditor, name: "Firmware reviewer" }]);
  expect(roleSelect().value).toBe(auditor.id);
  expect(roleSelect().selectedOptions[0]?.textContent).toBe("Firmware reviewer");

  await click('[data-action="edit-role"]');
  await fill("identity", "");
  await click("[data-role-form] [data-prompt-preview] summary");
  await settle();
  expect(one("[data-prompt-preview-blocked]").textContent).toBe(i18n.t("settings.rolesPreviewIncomplete"));
  await click("[data-settings-save]");
  expect(update).toHaveBeenCalledTimes(1);
  expect(field("identity").getAttribute("aria-invalid")).toBe("true");
  expect(one("[data-role-form] [role=alert]").textContent).toBe(i18n.t("settings.rolesInvalid"));
});

it("deletes a custom role after confirmation and returns the selection to Electronics assistant (REQ-UX-ddbb2fd9)", async () => {
  const update = await mount([auditor]);
  await choose(auditor.id);
  await click('[data-action="delete-role"]');
  expect(one("dialog[data-confirmation]").textContent).toContain(
    i18n.t("settings.rolesDeleteTitle", { name: "Firmware auditor" }),
  );
  expect(one("dialog[data-confirmation]").textContent).toContain(i18n.t("settings.rolesDeleteMessage"));
  await click("dialog[data-confirmation] [data-confirmation-cancel]");
  expect(update).not.toHaveBeenCalled();
  await click('[data-action="delete-role"]');
  await click("dialog[data-confirmation] [data-confirmation-accept]");
  expect(update).toHaveBeenCalledWith({ customRoles: [] });
  await rerender([]);
  expect(roleSelect().value).toBe("electronics");
  expect(document.activeElement).toBe(roleSelect());
});

it("discards an edit on Cancel, returns focus to the drop-down and explains a preview without a workbench", async () => {
  vi.mocked(api.invoke).mockImplementation((async (channel: string) => {
    if (channel === "workbench.prompt.preview") throw { code: "NOT_FOUND", messageKey: "errors.NOT_FOUND" };
    throw Error(`Unexpected ${channel}`);
  }) as never);
  await mount([auditor]);
  await choose(auditor.id);
  await click('[data-action="edit-role"]');
  expect(document.activeElement).toBe(field("name"));
  await fill("name", "Changed");
  await click("[data-role-form] [data-prompt-preview] summary");
  await settle();
  expect(one("[data-prompt-preview-unavailable]").textContent).toBe(
    i18n.t("projects.promptProfile.previewNoWorkbench"),
  );
  await click("[data-settings-cancel]");
  expect(document.activeElement).toBe(roleSelect());
  expect(field("name").value).toBe("Firmware auditor");
  expect(field("name").readOnly).toBe(true);
});
