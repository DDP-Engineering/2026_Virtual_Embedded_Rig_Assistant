// @vitest-environment jsdom
// REQ-UX-b429f75e REQ-REL-4565527c
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import i18n from "../i18n.js";
import { ImportChats } from "./import-chats.js";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
const ids = [
  "0b8d6c1e-3f4a-4b5c-8d6e-7f8091a2b3c4",
  "1c9e7d2f-4a5b-4c6d-9e7f-8091a2b3c4d5",
  "2daf8e3a-5b6c-4d7e-af80-91a2b3c4d5e6",
  "3eb09f4b-6c7d-4e8f-b091-a2b3c4d5e6f7",
] as const;
const invoke = vi.hoisted(() => vi.fn());
vi.mock("../api/index.js", () => ({ api: { invoke } }));

afterEach(() => {
  document.body.replaceChildren();
  invoke.mockReset();
});

// F9: a chat still being written or a broken rewound Claude chat read only "Import failed".
it("shows why each selected chat could not be imported", async () => {
  await i18n.changeLanguage("en");
  invoke.mockImplementation(async (channel: string) => {
    if (channel === "chatImport.list")
      return {
        sources: [{ source: "claude", availability: "ready", limited: false }],
        destinations: [{ key: "a".repeat(64), name: "Bench", folder: "D:\\bench" }],
        chats: ids.map((id, index) => ({
          id,
          source: "claude",
          title: `Chat ${index}`,
          project: "",
          modifiedAt: 1_700_000_000_000 - index,
          size: 10,
        })),
      };
    if (channel === "chatImport.import")
      return [
        { id: ids[0], status: "failed", reason: "in-progress" },
        { id: ids[1], status: "failed", reason: "rewound" },
        { id: ids[2], status: "failed", reason: "too-large" },
        { id: ids[3], status: "failed" },
      ];
    throw new Error(`unexpected ${channel}`);
  });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const user = userEvent.setup();
  await act(async () =>
    root.render(
      createElement(QueryClientProvider, { client: new QueryClient() }, createElement(ImportChats)),
    ),
  );
  await vi.waitFor(() => expect(container.querySelectorAll("tbody tr")).toHaveLength(ids.length));
  const destination = container.querySelectorAll("select")[1]!;
  await act(async () => user.selectOptions(destination, "a".repeat(64)));
  for (const box of container.querySelectorAll<HTMLInputElement>('tbody input[type="checkbox"]'))
    await act(async () => user.click(box));
  await act(async () => user.click(container.querySelector<HTMLButtonElement>("button.primary")!));
  const outcome = (index: number) =>
    container.querySelectorAll("tbody tr")[index]?.querySelector(".chat-import-row-meta small:last-child")
      ?.textContent;
  expect(outcome(0)).toBe(i18n.t("importChats.inProgress"));
  expect(outcome(1)).toBe(i18n.t("importChats.rewound"));
  expect(outcome(2)).toBe(i18n.t("importChats.tooLarge"));
  expect(outcome(3)).toBe(i18n.t("importChats.failed"));
  expect(i18n.t("importChats.inProgress")).toBe(
    "This chat is still being written. Import it again when it ends.",
  );
  await act(async () => root.unmount());
});
