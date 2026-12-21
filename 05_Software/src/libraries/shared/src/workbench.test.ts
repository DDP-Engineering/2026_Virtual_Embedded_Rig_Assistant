import { expect, it } from "vitest";
import { resolveNextSteps } from "./next-steps.js";
import {
  defaultRightPanelTabs,
  documentFolderPattern,
  documentPatternFolder,
  mergeWorkbench,
  resolveEnvironmentContext,
  resolveFileOpenMode,
  resolvePromptRoles,
  rightPanelTabIds,
  workbenchSchema as schema,
  configWarnings as warnings,
  workbenchPatchSchema,
} from "./workbench.js";

it("defaults to four ordered content tabs and validates each workbench's selection", () => {
  const base = schema.parse({ format: 1, id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C", name: "Board" });
  expect(defaultRightPanelTabs).toEqual(["docs", "changes", "plan", "terminal"]);
  expect(base.interface.right_panel_tabs).toEqual(defaultRightPanelTabs);
  expect(rightPanelTabIds).toEqual(["docs", "changes", "plan", "bookmarks", "runs", "terminal", "context"]);
  for (const right_panel_tabs of [[], ["docs"], [...rightPanelTabIds]]) {
    const config = mergeWorkbench(base, workbenchPatchSchema.parse({ interface: { right_panel_tabs } }));
    expect(mergeWorkbench(config, { name: "Other", interface: {} }).interface.right_panel_tabs).toEqual(
      right_panel_tabs,
    );
    expect(config.agent).toEqual(base.agent);
    expect(config.tools).toEqual(base.tools);
    expect(warnings(config)).toEqual([]);
  }
  for (const right_panel_tabs of [["close"], ["Files"], ["terminal", "terminal"], null, "docs", [1]]) {
    expect(schema.safeParse({ ...base, interface: { right_panel_tabs } }).success).toBe(false);
    expect(workbenchPatchSchema.safeParse({ interface: { right_panel_tabs } }).success).toBe(false);
  }
  const extended = schema.parse({ ...base, interface: { extra: true } });
  expect(warnings(extended)).toContainEqual({ code: "UNKNOWN_KEY", path: "interface.extra" });
  expect(workbenchPatchSchema.safeParse({ interface: { extra: true } }).success).toBe(false);
});

it("resolves Files preferences through the live app default and validates workbench overrides", () => {
  const base = schema.parse({ format: 1, id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C", name: "Board" });
  expect(resolveFileOpenMode(undefined, base.interface.file_open_mode)).toBe("separate");
  expect(resolveFileOpenMode("preview", base.interface.file_open_mode)).toBe("preview");
  const own = mergeWorkbench(base, { interface: { file_open_mode: "separate" } });
  expect(resolveFileOpenMode("preview", own.interface.file_open_mode)).toBe("separate");
  const inherited = mergeWorkbench(own, { interface: { file_open_mode: "inherit" } });
  expect(resolveFileOpenMode("preview", inherited.interface.file_open_mode)).toBe("preview");
  expect(resolveFileOpenMode("separate", inherited.interface.file_open_mode)).toBe("separate");
  expect(workbenchPatchSchema.safeParse({ interface: { file_open_mode: "always" } }).success).toBe(false);
  expect(schema.safeParse({ ...base, interface: { file_open_mode: null } }).success).toBe(false);
});

it("resolves suggestion overrides for new sessions and validates workbench choices", () => {
  const base = schema.parse({ format: 1, id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C", name: "Board" });
  expect(resolveNextSteps(undefined, base.chat.suggest_next_steps)).toBe(false);
  expect(resolveNextSteps(true, base.chat.suggest_next_steps)).toBe(true);
  const off = mergeWorkbench(base, { chat: { suggest_next_steps: "off" } });
  expect(resolveNextSteps(true, off.chat.suggest_next_steps)).toBe(false);
  const on = mergeWorkbench(off, { chat: { suggest_next_steps: "on" } });
  expect(resolveNextSteps(false, on.chat.suggest_next_steps)).toBe(true);
  const inherit = mergeWorkbench(on, { chat: { suggest_next_steps: "inherit" } });
  expect(resolveNextSteps(false, inherit.chat.suggest_next_steps)).toBe(false);
  expect(workbenchPatchSchema.safeParse({ chat: { suggest_next_steps: true } }).success).toBe(false);
});

it("opts in to Git per workbench through the format-1 interface patch", () => {
  const seed = { format: 1, id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C", name: "Board" };
  const base = schema.parse(seed);
  expect(base.interface.git_status).toBe(false);
  const enabled = mergeWorkbench(base, workbenchPatchSchema.parse({ interface: { git_status: true } }));
  expect(schema.parse(enabled).interface.git_status).toBe(true);
  expect(mergeWorkbench(enabled, { interface: { right_panel_tabs: [] } }).interface.git_status).toBe(true);
  expect(schema.parse({ ...seed, name: "Another board" }).interface.git_status).toBe(false);
  expect(workbenchPatchSchema.safeParse({ interface: { git_status: "true" } }).success).toBe(false);
});

it("defaults chat detail to normal, merges independently and rejects invalid levels", () => {
  const base = schema.parse({ format: 1, id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C", name: "Board" });
  expect(base.chat).toEqual({ detail: "normal" });
  for (const detail of ["verbose", "normal", "minimal"] as const) {
    const config = mergeWorkbench(base, workbenchPatchSchema.parse({ chat: { detail } }));
    expect(config.chat).toEqual({ detail });
    expect(mergeWorkbench(config, { name: "Other" }).chat).toEqual({ detail });
    expect(warnings(config)).toEqual([]);
  }
  for (const detail of ["invalid", null, 1]) {
    expect(schema.safeParse({ ...base, chat: { detail } }).success).toBe(false);
    expect(workbenchPatchSchema.safeParse({ chat: { detail } }).success).toBe(false);
  }
  const extended = schema.parse({ ...base, chat: { detail: "normal", extra: true } });
  expect(warnings(extended)).toContainEqual({ code: "UNKNOWN_KEY", path: "chat.extra" });
  expect(workbenchPatchSchema.safeParse({ chat: { extra: true } }).success).toBe(false);
});

it("validates format1, defaults and retains nested extensions with warning paths", () => {
  const config = schema.parse({
    format: 1,
    id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C",
    name: "Board",
    vendor: { enabled: true },
    agent: { extension: 42 },
  });
  expect(config.docs).toEqual({ include: ["docs/**"], exclude: [], gitignore: true, maxFiles: 10000 });
  expect(config.agent).toEqual({ permission_mode: "ask", model: null, allowed_commands: [], extension: 42 });
  expect(config.vendor).toEqual({ enabled: true });
  expect(warnings(config)).toEqual([
    { code: "UNKNOWN_KEY", path: "vendor" },
    { code: "UNKNOWN_KEY", path: "agent.extension" },
  ]);
  for (const patch of [{ format: 2 }, { name: "" }, { id: "wb_bad" }, { agent: { permission_mode: "bad" } }])
    expect(schema.safeParse({ ...config, ...patch }).success).toBe(false);
});

it("validates both registered embedding models in format 1 and defaults to BGE", () => {
  const base = { format: 1, id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C", name: "Board" };
  expect(schema.parse(base).embeddings.model).toBe("Xenova/bge-small-en-v1.5");
  for (const model of ["Xenova/bge-small-en-v1.5", "Xenova/multilingual-e5-small"]) {
    expect(schema.parse({ ...base, embeddings: { model } }).embeddings.model).toBe(model);
    expect(workbenchPatchSchema.parse({ embeddings: { model } }).embeddings?.model).toBe(model);
  }
});

it("holds bounded retrieval defaults that patches merge and validation rejects out of range", () => {
  const base = schema.parse({ format: 1, id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C", name: "Board" });
  expect(base.retrieval).toEqual({ results: 8, mode: "hybrid" });
  const merged = mergeWorkbench(base, { retrieval: { results: 12, mode: "keyword" } });
  expect(merged.retrieval).toEqual({ results: 12, mode: "keyword" });
  for (const retrieval of [
    { results: 0, mode: "hybrid" },
    { results: 21, mode: "hybrid" },
    { results: 8, mode: "fuzzy" },
  ])
    expect(workbenchPatchSchema.safeParse({ retrieval }).success).toBe(false);
  expect(schema.safeParse({ ...base, retrieval: { results: 1.5, mode: "hybrid" } }).success).toBe(false);
  const extended = schema.parse({ ...base, retrieval: { results: 4, mode: "semantic", rerank: true } });
  expect(warnings(extended)).toContainEqual({ code: "UNKNOWN_KEY", path: "retrieval.rerank" });
});

it("defaults plugins.enabled to empty and merges a plugins patch like the other sections", () => {
  const base = schema.parse({ format: 1, id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C", name: "Board" });
  expect(base.plugins).toEqual({ enabled: [] });
  const merged = mergeWorkbench(base, { plugins: { enabled: ["esp32-esptool"] } });
  expect(merged.plugins).toEqual({ enabled: ["esp32-esptool"] });
  expect(mergeWorkbench(merged, { name: "Renamed" }).plugins).toEqual({ enabled: ["esp32-esptool"] });
  expect(workbenchPatchSchema.safeParse({ plugins: { enabled: [""] } }).success).toBe(false);
  expect(workbenchPatchSchema.safeParse({ plugins: { other: [] } }).success).toBe(false);
});

it("warns about enabled plugins that are not installed and unknown plugins keys", () => {
  const config = schema.parse({
    format: 1,
    id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C",
    name: "Board",
    plugins: { enabled: ["esp32-esptool", "ghost"], other: true },
  });
  expect(warnings(config, { skills: [], tools: [], plugins: ["esp32-esptool"] })).toEqual([
    { code: "UNKNOWN_KEY", path: "plugins.other" },
    { code: "UNKNOWN_NAME", path: "plugins.enabled.ghost" },
  ]);
});

it("turns docs.gitignore on by default and lets a patch turn it off", () => {
  const config = schema.parse({ format: 1, id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C", name: "Board" });
  expect(config.docs.gitignore).toBe(true);
  const off = mergeWorkbench(config, { docs: { gitignore: false } });
  expect(off.docs).toEqual({ include: ["docs/**"], exclude: [], gitignore: false, maxFiles: 10000 });
  expect(warnings(off)).toEqual([]);
  expect(workbenchPatchSchema.safeParse({ docs: { gitignore: "yes" } }).success).toBe(false);
});

it("holds an optional file size limit and a file count that defaults to 10,000", () => {
  const config = schema.parse({ format: 1, id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C", name: "Board" });
  expect(config.docs.maxFiles).toBe(10000);
  expect(config.docs).not.toHaveProperty("maxFileMB");
  for (const maxFileMB of [25, 0.5, 500]) {
    const parsed = schema.parse({ ...config, docs: { ...config.docs, maxFileMB, maxFiles: 500 } });
    expect(parsed.docs).toMatchObject({ maxFileMB, maxFiles: 500 });
  }
  const limited = mergeWorkbench(config, { docs: { maxFileMB: 25, maxFiles: 500 } });
  expect(limited.docs).toMatchObject({ maxFileMB: 25, maxFiles: 500 });
  expect(limited.format).toBe(1);
  expect(warnings(limited)).toEqual([]);
  const cleared = mergeWorkbench(limited, { docs: { maxFileMB: null } });
  expect(cleared.docs).not.toHaveProperty("maxFileMB");
  expect(cleared.docs.maxFiles).toBe(500);
});

it("rejects a zero, negative or non-numeric file size limit and a file count that is no positive integer", () => {
  const config = schema.parse({ format: 1, id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C", name: "Board" });
  for (const maxFileMB of [0, -5, 500.5, Number.NaN, Number.POSITIVE_INFINITY, "25"]) {
    expect(schema.safeParse({ ...config, docs: { ...config.docs, maxFileMB } }).success).toBe(false);
    expect(workbenchPatchSchema.safeParse({ docs: { maxFileMB } }).success).toBe(false);
  }
  for (const maxFiles of [0, -1, 2.5, "10", Number.NaN]) {
    expect(schema.safeParse({ ...config, docs: { ...config.docs, maxFiles } }).success).toBe(false);
    expect(workbenchPatchSchema.safeParse({ docs: { maxFiles } }).success).toBe(false);
  }
  expect(
    schema.safeParse({ ...config, docs: { ...config.docs, maxFileMB: 0.001, maxFiles: 1 } }).success,
  ).toBe(true);
});

it("validates bounded absolute additional folders in format1", () => {
  const base = { format: 1, id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C", name: "Folders" };
  expect(schema.parse(base).additional_folders).toEqual([]);
  for (const path of ["/home/user/repo", "D:/Projects/repo", "D:\\Projects\\repo", "//server/share/repo"])
    expect(workbenchPatchSchema.safeParse({ additional_folders: [path] }).success).toBe(true);
  for (const path of [
    "relative",
    "../repo",
    "C:repo",
    "\\repo",
    "//?/C:/repo",
    "/repo/../other",
    "/repo/aux.txt",
    "/repo/trailing.",
    "/repo/stream:x",
    "/repo/a\nb",
  ])
    expect(schema.safeParse({ ...base, additional_folders: [path] }).success, path).toBe(false);
  expect(workbenchPatchSchema.safeParse({ additional_folders: ["/repo", "/repo"] }).success).toBe(false);
  expect(
    workbenchPatchSchema.safeParse({ additional_folders: Array.from({ length: 65 }, (_, i) => `/repo${i}`) })
      .success,
  ).toBe(false);
});

it("selects the workbench folder's own documents with the pattern for the folder itself", () => {
  expect(documentFolderPattern(".")).toBe("*");
  expect(documentPatternFolder("*")).toBe(".");
  expect(documentPatternFolder("**")).toBeUndefined();
});

it("stores one prompt role under agent, resolves an absent one from the older profile and rejects other values", () => {
  const base = schema.parse({ format: 1, id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C", name: "Board" });
  expect(base.agent.prompt_role).toBeUndefined();
  expect(resolvePromptRoles(base)).toEqual(["electronics"]);
  const core = mergeWorkbench(base, workbenchPatchSchema.parse({ agent: { prompt_profile: "core" } }));
  expect(resolvePromptRoles(core)).toEqual([]);
  const policy = mergeWorkbench(core, workbenchPatchSchema.parse({ agent: { prompt_profile: "policy" } }));
  expect(resolvePromptRoles(policy)).toEqual(["electronics"]);
  const none = mergeWorkbench(base, workbenchPatchSchema.parse({ agent: { prompt_role: "none" } }));
  expect(none.agent.prompt_role).toBe("none");
  expect(resolvePromptRoles(none)).toEqual([]);
  expect(warnings(none)).toEqual([]);
  const tester = mergeWorkbench(core, workbenchPatchSchema.parse({ agent: { prompt_role: "tester" } }));
  expect(resolvePromptRoles(tester)).toEqual(["tester"]);
  expect(
    mergeWorkbench(tester, workbenchPatchSchema.parse({ agent: { model: null } })).agent.prompt_role,
  ).toBe("tester");
  for (const value of ["core", ["tester"], ["tester", "architect"], "", null]) {
    expect(schema.safeParse({ ...base, agent: { ...base.agent, prompt_role: value } }).success).toBe(false);
    expect(workbenchPatchSchema.safeParse({ agent: { prompt_role: value } }).success).toBe(false);
  }
  for (const value of ["minimal", true, null]) {
    expect(schema.safeParse({ ...base, agent: { ...base.agent, prompt_profile: value } }).success).toBe(
      false,
    );
    expect(workbenchPatchSchema.safeParse({ agent: { prompt_profile: value } }).success).toBe(false);
  }
  for (const value of ["none", "electronics", "writer"])
    expect(workbenchPatchSchema.safeParse({ agent: { prompt_role: value } }).success).toBe(true);
});

it("stores a custom role as the workbench role and resolves an undefined one to Electronics assistant (REQ-DATA-975621a4, REQ-DATA-4e15c1c3, REQ-FUNC-69f5fa9e)", () => {
  const base = schema.parse({ format: 1, id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C", name: "Board" });
  const auditor = mergeWorkbench(
    base,
    workbenchPatchSchema.parse({ agent: { prompt_role: "custom.firmware-auditor" } }),
  );
  expect(auditor.agent.prompt_role).toBe("custom.firmware-auditor");
  expect(resolvePromptRoles(auditor, [{ id: "custom.firmware-auditor" }])).toEqual([
    "custom.firmware-auditor",
  ]);
  expect(resolvePromptRoles(auditor, [{ id: "custom.other" }])).toEqual(["electronics"]);
  expect(resolvePromptRoles(auditor)).toEqual(["electronics"]);
  for (const value of [
    "custom.",
    "custom.Bad",
    "custom.two words",
    `custom.${"a".repeat(60)}`,
    ["custom.a"],
  ]) {
    expect(schema.safeParse({ ...base, agent: { ...base.agent, prompt_role: value } }).success).toBe(false);
    expect(workbenchPatchSchema.safeParse({ agent: { prompt_role: value } }).success).toBe(false);
  }
});

it("stores Environment context under agent, resolves an absent one to on and rejects non-boolean values", () => {
  const base = schema.parse({ format: 1, id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C", name: "Board" });
  expect(base.agent.environment_context).toBeUndefined();
  expect(resolveEnvironmentContext(base)).toBe(true);
  const on = mergeWorkbench(base, workbenchPatchSchema.parse({ agent: { environment_context: true } }));
  expect(on.agent.environment_context).toBe(true);
  expect(resolveEnvironmentContext(on)).toBe(true);
  expect(warnings(on)).toEqual([]);
  const off = mergeWorkbench(on, workbenchPatchSchema.parse({ agent: { environment_context: false } }));
  expect(off.agent.environment_context).toBe(false);
  expect(resolveEnvironmentContext(off)).toBe(false);
  expect(
    mergeWorkbench(on, workbenchPatchSchema.parse({ agent: { model: null } })).agent.environment_context,
  ).toBe(true);
  for (const value of ["yes", 1, null]) {
    expect(schema.safeParse({ ...base, agent: { ...base.agent, environment_context: value } }).success).toBe(
      false,
    );
    expect(workbenchPatchSchema.safeParse({ agent: { environment_context: value } }).success).toBe(false);
  }
});
