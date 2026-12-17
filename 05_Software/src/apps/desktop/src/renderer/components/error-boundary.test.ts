// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { api } from "../api/index.js";
import i18n from "../i18n.js";
import { ErrorBoundary, stackComponents } from "./error-boundary.js";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

it("replaces a failed render with a message and a Reload button", async () => {
  await i18n.changeLanguage("en");
  // React logs the error it hands to the boundary.
  vi.spyOn(console, "error").mockImplementation(() => {});
  const reload = vi.fn();
  vi.stubGlobal("location", { reload });
  const Broken = () => {
    throw new Error("render failed");
  };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(createElement(ErrorBoundary, null, createElement(Broken))));
    expect(container.querySelector('[role="alert"] p')?.textContent).toBe(
      "VERA could not display this window.",
    );
    const button = container.querySelector<HTMLButtonElement>("button.primary");
    expect(button?.textContent).toBe("Reload");
    await act(async () => button?.click());
    expect(reload).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

it("contains a failed panel, keeps its neighbours, and renders it again on Try again", async () => {
  await i18n.changeLanguage("en");
  vi.spyOn(console, "error").mockImplementation(() => {});
  let broken = true;
  const Panel = () => {
    if (broken) throw new Error("panel failed");
    return createElement("p", { id: "panel" }, "panel ok");
  };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        createElement(
          "div",
          null,
          createElement(ErrorBoundary, { panel: true }, createElement(Panel)),
          createElement("p", { id: "neighbour" }, "composer"),
        ),
      ),
    );
    expect(container.querySelector('[role="alert"] p')?.textContent).toBe(
      "VERA could not display this part of the window.",
    );
    expect(container.querySelector("#neighbour")?.textContent).toBe("composer");
    broken = false;
    await act(async () => container.querySelector<HTMLButtonElement>('[role="alert"] button')?.click());
    expect(container.querySelector("#panel")?.textContent).toBe("panel ok");
    expect(container.querySelector('[role="alert"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

it("logs what failed, by component name only, through the application log", async () => {
  await i18n.changeLanguage("en");
  vi.spyOn(console, "error").mockImplementation(() => {});
  const invoke = vi.spyOn(api, "invoke").mockResolvedValue({} as never);
  const BrokenPanel = () => {
    throw new TypeError("cannot read x\nsecond line");
  };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(createElement(ErrorBoundary, { panel: true }, createElement(BrokenPanel))),
    );
    expect(invoke).toHaveBeenCalledWith("app.renderError", {
      name: "TypeError",
      message: "cannot read x",
      components: expect.arrayContaining(["BrokenPanel"]),
      panel: true,
    });
    const [, request] = invoke.mock.calls.find(([channel]) => channel === "app.renderError") ?? [];
    expect(JSON.stringify(request)).not.toMatch(/https?:|file:|[/]src[/]/);
  } finally {
    invoke.mockRestore();
    await act(async () => root.unmount());
    container.remove();
  }
});

it("keeps only the component names of a stack, never where they are", () => {
  expect(
    stackComponents(
      "\n    at BrokenPanel (file:///C:/Users/someone/app/renderer.js:10:5)\n    at div\n    at ErrorBoundary (http://localhost/x.js:1:1)",
    ),
  ).toEqual(["BrokenPanel", "div", "ErrorBoundary"]);
  expect(stackComponents("\n    in Panel (created by App)\n    in App")).toEqual(["Panel", "App"]);
  expect(stackComponents(undefined)).toEqual([]);
});
