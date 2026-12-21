// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import {
  mergeWorkbench,
  veraError,
  type WorkbenchSnapshot,
  workbenchPatchSchema,
  workbenchSchema,
} from "@vera/shared";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api } from "../api/index.js";
import i18n from "../i18n.js";
import { WorkbenchCreate } from "./workbench-create.js";
import { WorkbenchEditor } from "./workbench-editor.js";

vi.mock("../api/index.js", () => ({ api: { invoke: vi.fn() } }));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
let root: Root;
let container: HTMLDivElement;
let client: QueryClient;
beforeEach(async () => {
  await i18n.changeLanguage("en");
});
afterEach(async () => {
  await act(async () => root?.unmount());
  container?.remove();
  client?.clear();
  vi.clearAllMocks();
});
const snapshot = (agent: Record<string, unknown> = {}, readOnly = false): WorkbenchSnapshot => ({
  config: workbenchSchema.parse({ format: 1, id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C", name: "Bench", agent }),
  folder: "/bench",
  indexLease: 1,
  readOnly,
  warnings: [],
});
const auditor = {
  id: "custom.firmware-auditor",
  name: "Firmware auditor",
  description: "Reviews firmware for unsafe memory use.",
  identity: "a firmware security auditor",
  instructions: [],
  base: "embedded",
};
function stub(wb: WorkbenchSnapshot, customRoles: unknown[] = []) {
  const faults = { preview: false };
  vi.mocked(api.invoke).mockImplementation((async (channel: string, request: Record<string, unknown>) => {
    if (channel === "app.settings.get") return { settings: { customRoles } };
    if (channel === "workbench.pinned.get") return { content: "Bench notes", oversized: false };
    if (channel === "plugins.list") return [];
    if (channel === "workbench.config.get") return wb;
    if (channel === "workbench.config.update")
      return { ...wb, config: mergeWorkbench(wb.config, workbenchPatchSchema.parse(request.patch)) };
    if (channel === "workbench.prompt.preview") {
      if (faults.preview) throw veraError("NOT_FOUND");
      return {
        system: `Prompt ${(request.roles as string[]).join("+") || "none"}${request.environment ? " with machine" : ""}: ${request.pinned}`,
      };
    }
    if (channel === "app.clipboard.write") return {};
    if (channel === "app.chooseFolder") return { folder: "/new-bench" };
    if (channel === "workbench.inspect")
      return { folder: "/new-bench", name: "New bench", existing: false, instructions: null, skills: [] };
    if (channel === "workbench.scanDocs") return { folders: [] };
    if (channel === "workbench.create")
      return {
        ...wb,
        folder: "/new-bench",
        config: mergeWorkbench(wb.config, workbenchPatchSchema.parse(request.config)),
      };
    throw Error(`Unexpected ${channel}`);
  }) as never);
  return faults;
}
async function mount(element: ReturnType<typeof createElement>) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => root.render(createElement(QueryClientProvider, { client }, element)));
}
const click = async (selector: string) => {
  const element = container.querySelector<HTMLElement>(selector);
  expect(element, selector).not.toBeNull();
  await act(async () => userEvent.setup().click(element as HTMLElement));
};
const calls = (channel: string) => vi.mocked(api.invoke).mock.calls.filter(([name]) => name === channel);
const core = () => container.querySelector<HTMLInputElement>("input[data-prompt-core]");
const roleSelect = () => container.querySelector<HTMLSelectElement>("select[data-prompt-role-select]");
const choose = async (value: string) =>
  act(async () => userEvent.setup().selectOptions(roleSelect() as HTMLSelectElement, value));
const roleIds = [
  "architect",
  "electronics",
  "procurement",
  "simulation",
  "hardware",
  "embedded",
  "developer",
  "debugger",
  "automation",
  "tester",
  "compliance",
  "manufacturing",
  "reviewer",
  "writer",
];
const environment = () => container.querySelector<HTMLInputElement>("input[data-environment-context]");
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 350)));
const openInstructions = async (wb: WorkbenchSnapshot) => {
  await mount(createElement(WorkbenchEditor, { workbench: wb, saved: vi.fn(), close: vi.fn() }));
  await click('[data-project-section="instructions"]');
};

it("shows Core locked, then Environment context, then a Role drop-down of No role and every role, and saves one role", async () => {
  const wb = snapshot();
  stub(wb);
  const saved = vi.fn();
  await mount(createElement(WorkbenchEditor, { workbench: wb, saved, close: vi.fn() }));
  await click('[data-project-section="instructions"]');
  expect(core()?.checked).toBe(true);
  expect(core()?.disabled).toBe(true);
  expect(core()?.getAttribute("role")).toBe("switch");
  expect(core()?.closest("label")?.title).toBe(i18n.t("projects.promptProfile.coreDescription"));
  const row = core()?.closest(".prompt-profile-row");
  const controls = [...(row?.querySelectorAll("input, select") ?? [])];
  expect(controls).toEqual([core(), environment(), roleSelect()]);
  const label = roleSelect()?.closest("label");
  expect(label?.firstChild?.textContent).toBe(i18n.t("projects.promptProfile.role"));
  expect(label?.title).toBe(i18n.t("projects.promptProfile.note"));
  expect(roleSelect()?.multiple).toBe(false);
  expect(roleSelect()?.value).toBe("electronics");
  expect(roleSelect()?.title).toBe(i18n.t("projects.promptProfile.electronicsDescription"));
  const options = [...(roleSelect()?.options ?? [])];
  expect(options.map((option) => option.value)).toEqual(["none", ...roleIds]);
  expect(options[0]?.textContent).toBe(i18n.t("projects.promptProfile.roleNone"));
  expect(options[0]?.title).toBe(i18n.t("projects.promptProfile.roleNoneDescription"));
  for (const [index, id] of roleIds.entries()) {
    expect(options[index + 1]?.textContent).toBe(i18n.t(`projects.promptProfile.${id}`));
    expect(options[index + 1]?.title).toBe(i18n.t(`projects.promptProfile.${id}Description`));
  }
  await choose("architect");
  await choose("tester");
  expect(roleSelect()?.value).toBe("tester");
  expect(roleSelect()?.title).toBe(i18n.t("projects.promptProfile.testerDescription"));
  await click("[data-project-save]");
  expect(calls("workbench.config.update")[0]?.[1]).toMatchObject({
    patch: { agent: { prompt_role: "tester" } },
  });
  expect(saved.mock.calls[0]?.[0].config.agent.prompt_role).toBe("tester");
});

it("saves No role as none", async () => {
  const wb = snapshot();
  stub(wb);
  await openInstructions(wb);
  await choose("none");
  await click("[data-project-save]");
  expect(calls("workbench.config.update")[0]?.[1]).toMatchObject({
    patch: { agent: { prompt_role: "none" } },
  });
});

it("sends no role for an untouched workbench, shows an older Core profile as No role and disables the drop-down when read-only", async () => {
  const wb = snapshot();
  stub(wb);
  await openInstructions(wb);
  await click('[data-project-section="general"]');
  await act(async () =>
    userEvent.setup().type(container.querySelector("[data-project-name]") as HTMLInputElement, " 2"),
  );
  await click("[data-project-save]");
  const [, request] = calls("workbench.config.update")[0] ?? [];
  expect((request as { patch: { agent: object } }).patch.agent).not.toHaveProperty("prompt_role");

  await act(async () => root.unmount());
  container.remove();
  const locked = snapshot({ prompt_profile: "core" }, true);
  stub(locked);
  await openInstructions(locked);
  expect(core()?.checked).toBe(true);
  expect(roleSelect()?.value).toBe("none");
  expect(roleSelect()?.disabled).toBe(true);
});

it("previews the draft role and WORKBENCH.md read-only, rebuilds on change and copies it", async () => {
  const wb = snapshot();
  stub(wb);
  await openInstructions(wb);
  expect(calls("workbench.prompt.preview")).toHaveLength(0);
  await click("[data-prompt-preview] summary");
  await settle();
  expect(calls("workbench.prompt.preview").at(-1)?.[1]).toEqual({
    workbenchId: wb.config.id,
    mode: "ask",
    roles: ["electronics"],
    pinned: "Bench notes",
    environment: true,
  });
  const pre = () => container.querySelector("[data-prompt-preview] pre");
  expect(pre()?.textContent).toBe("Prompt electronics with machine: Bench notes");
  expect(pre()?.closest("textarea")).toBeNull();

  await choose("none");
  await settle();
  expect(pre()?.textContent).toBe("Prompt none with machine: Bench notes");
  await choose("tester");
  await act(async () =>
    userEvent
      .setup()
      .type(container.querySelector("[data-project-instructions]") as HTMLTextAreaElement, "!"),
  );
  await settle();
  expect(pre()?.textContent).toBe("Prompt tester with machine: Bench notes!");

  await click('[data-action="copy-prompt-preview"]');
  expect(calls("app.clipboard.write").at(-1)?.[1]).toEqual({
    text: "Prompt tester with machine: Bench notes!",
  });
});

it("says the preview is unavailable when it cannot be built and keeps the drop-down usable", async () => {
  const wb = snapshot();
  const faults = stub(wb);
  faults.preview = true;
  await openInstructions(wb);
  await click("[data-prompt-preview] summary");
  await settle();
  expect(container.querySelector("[data-prompt-preview-unavailable]")?.textContent).toBe(
    i18n.t("projects.promptProfile.previewUnavailable"),
  );
  expect(container.querySelector('[data-action="copy-prompt-preview"]')).toBeNull();
  await choose("tester");
  expect(roleSelect()?.value).toBe("tester");
});

it("offers the role without a preview when creating a workbench, and creates it with Tester", async () => {
  stub(snapshot());
  await mount(createElement(WorkbenchCreate, { created: vi.fn() }));
  await click('[data-action="choose-create"]');
  await click('[data-project-section="instructions"]');
  expect(roleSelect()?.value).toBe("electronics");
  expect(container.querySelector("[data-prompt-preview]")).toBeNull();
  await choose("tester");
  await click('[data-action="create-workbench"]');
  expect(calls("workbench.create")[0]?.[1]).toMatchObject({ config: { agent: { prompt_role: "tester" } } });
});

it("offers Environment context on by default as a switch in the compact row with its tooltip, saves it and sends none untouched", async () => {
  const wb = snapshot();
  stub(wb);
  const saved = vi.fn();
  await mount(createElement(WorkbenchEditor, { workbench: wb, saved, close: vi.fn() }));
  await click('[data-project-section="instructions"]');
  expect(environment()?.checked).toBe(true);
  const label = environment()?.closest("label");
  expect(label?.textContent).toBe(i18n.t("projects.promptProfile.environment"));
  expect(label?.title).toBe(i18n.t("projects.promptProfile.environmentDescription"));
  expect(label?.closest(".prompt-profile-row")).toBe(roleSelect()?.closest(".prompt-profile-row"));
  expect(environment()?.getAttribute("role")).toBe("switch");
  await click("input[data-environment-context]");
  await click("[data-project-save]");
  expect(calls("workbench.config.update")[0]?.[1]).toMatchObject({
    patch: { agent: { environment_context: false } },
  });
  expect(saved.mock.calls[0]?.[0].config.agent.environment_context).toBe(false);

  await act(async () => root.unmount());
  container.remove();
  vi.clearAllMocks();
  stub(wb);
  await openInstructions(wb);
  await click('[data-project-section="general"]');
  await act(async () =>
    userEvent.setup().type(container.querySelector("[data-project-name]") as HTMLInputElement, " 2"),
  );
  await click("[data-project-save]");
  const [, request] = calls("workbench.config.update")[0] ?? [];
  expect((request as { patch: { agent: object } }).patch.agent).not.toHaveProperty("environment_context");

  await act(async () => root.unmount());
  container.remove();
  const locked = snapshot({ environment_context: false }, true);
  stub(locked);
  await openInstructions(locked);
  expect(environment()?.checked).toBe(false);
  expect(environment()?.disabled).toBe(true);
});

it("asks for the preview with the draft's Environment context and rebuilds when it changes", async () => {
  const wb = snapshot();
  stub(wb);
  await openInstructions(wb);
  await click("[data-prompt-preview] summary");
  await settle();
  const pre = () => container.querySelector("[data-prompt-preview] pre");
  expect(pre()?.textContent).toBe("Prompt electronics with machine: Bench notes");
  await click("input[data-environment-context]");
  await settle();
  expect(calls("workbench.prompt.preview").at(-1)?.[1]).toMatchObject({ environment: false });
  expect(pre()?.textContent).toBe("Prompt electronics: Bench notes");
});

it("creates a workbench with Environment context turned off", async () => {
  stub(snapshot());
  await mount(createElement(WorkbenchCreate, { created: vi.fn() }));
  await click('[data-action="choose-create"]');
  await click('[data-project-section="instructions"]');
  expect(environment()?.checked).toBe(true);
  await click("input[data-environment-context]");
  await click('[data-action="create-workbench"]');
  expect(calls("workbench.create")[0]?.[1]).toMatchObject({
    config: { agent: { environment_context: false } },
  });
});

it("lists custom roles after the built-ins with their descriptions, saves one and shows an undefined one as missing (REQ-UX-b774047e)", async () => {
  const wb = snapshot();
  stub(wb, [auditor]);
  await openInstructions(wb);
  await settle();
  const options = [...(roleSelect()?.options ?? [])];
  expect(options.map((option) => option.value)).toEqual(["none", ...roleIds, auditor.id]);
  expect(options.at(-1)?.textContent).toBe("Firmware auditor");
  expect(options.at(-1)?.title).toBe(auditor.description);
  await choose(auditor.id);
  expect(roleSelect()?.title).toBe(auditor.description);
  await click("[data-project-save]");
  expect(calls("workbench.config.update")[0]?.[1]).toMatchObject({
    patch: { agent: { prompt_role: auditor.id } },
  });

  await act(async () => root.unmount());
  container.remove();
  const missing = snapshot({ prompt_role: "custom.gone" });
  stub(missing, [auditor]);
  await openInstructions(missing);
  await settle();
  expect(roleSelect()?.value).toBe("custom.gone");
  const selected = roleSelect()?.selectedOptions[0];
  expect(selected?.textContent).toBe(i18n.t("projects.promptProfile.roleMissing", { id: "custom.gone" }));
  expect(roleSelect()?.title).toBe(i18n.t("projects.promptProfile.roleMissingDescription"));
  await click("[data-prompt-preview] summary");
  await settle();
  expect(calls("workbench.prompt.preview").at(-1)?.[1]).toMatchObject({ roles: ["electronics"] });
});
