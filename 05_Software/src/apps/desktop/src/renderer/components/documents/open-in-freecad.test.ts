// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { veraError } from "@vera/shared";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { api } from "../../api/index.js";
import "../../i18n.js";
import { ErrorMessage } from "../error-message.js";
import { useFileActions } from "./file-actions.js";
import type { TreeMenuItem } from "./tree-menu.js";

let items: TreeMenuItem[] = [];
let error: unknown;
function Probe({ path }: { path: string }) {
  const actions = useFileActions("wb_1", path);
  items = actions.items({ path, type: "file", ignored: false }, () => {});
  error = actions.error;
  return error ? createElement(ErrorMessage, { error }) : null;
}
const openIn = () => items.find((item) => item.action === "open-in")?.items ?? [];

it("offers FreeCAD first for a model while the workbench has it, and only then (REQ-FUNC-b93a399c)", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  let found = true;
  const missing = { ...veraError("NOT_FOUND"), messageKey: "documents.freecadMissing" };
  const noProgram = { ...veraError("INTERNAL"), messageKey: "documents.noProgram" };
  const invoke = vi.spyOn(api, "invoke").mockImplementation((async (channel: string) => {
    if (channel === "docs.freecad") return { found };
    if (channel === "docs.openInFreecad") throw missing;
    if (channel === "app.openPath") throw noProgram;
    return { apps: [] };
  }) as typeof api.invoke);
  const show = async (path: string) => {
    const client = new QueryClient();
    await act(async () =>
      root.render(
        createElement(QueryClientProvider, { client, key: Math.random() }, createElement(Probe, { path })),
      ),
    );
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
    return openIn().map((item) => item.action);
  };
  try {
    for (const path of ["mech/a.FCStd", "b.step", "b.stp", "c.brep", "c.brp", "print/d.STL"])
      expect(await show(path), path).toEqual(["open-in-freecad", "open-external"]);
    await act(async () => openIn()[0]?.run?.());
    expect(invoke).toHaveBeenCalledWith("docs.openInFreecad", { workbenchId: "wb_1", path: "print/d.STL" });
    expect(container.textContent).toContain("FreeCAD was not found.");
    await act(async () => openIn()[1]?.run?.());
    expect(container.textContent).toContain("this computer has no program for its type");
    invoke.mockClear();
    expect(await show("notes.md")).toEqual(["open-external"]);
    expect(invoke.mock.calls.some(([channel]) => channel === "docs.freecad")).toBe(false);
    found = false;
    expect(await show("mech/a.FCStd")).toEqual(["open-external"]);
  } finally {
    await act(async () => root.unmount());
    invoke.mockRestore();
  }
});
