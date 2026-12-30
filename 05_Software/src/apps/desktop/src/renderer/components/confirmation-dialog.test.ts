// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import "../i18n.js";
import { useConfirmation } from "./confirmation-dialog.js";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
HTMLDialogElement.prototype.showModal = function () {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close = () => {};

it.each([
  [true, "cancel"],
  [false, "accept"],
])("makes one button primary (losesWork %s: %s) and focuses Cancel", async (losesWork, primary) => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  let ask: ReturnType<typeof useConfirmation>["confirm"] | undefined;
  function Probe() {
    const { confirm, confirmation } = useConfirmation();
    ask = confirm;
    return confirmation;
  }
  await act(async () => root.render(createElement(Probe)));
  let answer: Promise<boolean> | undefined;
  await act(async () => {
    answer = ask?.({ title: "Discard?", accept: "Discard", losesWork });
  });
  const buttons = [...container.querySelectorAll("button.primary")];
  expect(buttons).toEqual([container.querySelector(`[data-confirmation-${primary}]`)]);
  expect(document.activeElement).toBe(container.querySelector("[data-confirmation-cancel]"));
  await act(async () => container.querySelector<HTMLButtonElement>("[data-confirmation-accept]")?.click());
  expect(await answer).toBe(true);
  await act(async () => root.unmount());
  container.remove();
});
