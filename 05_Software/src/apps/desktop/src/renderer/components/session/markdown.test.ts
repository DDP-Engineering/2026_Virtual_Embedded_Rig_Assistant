// @vitest-environment jsdom
// REQ-UX-34535128 REQ-UX-4bea0002
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import rehypeHighlight from "rehype-highlight";
import { expect, it, vi } from "vitest";
import { api } from "../../api/index.js";
import { ExternalSourceScope } from "./external-source-link.js";
import { Markdown } from "./markdown.js";
import "../../i18n.js";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("../../api/index.js", () => ({ api: { invoke: vi.fn().mockResolvedValue({}) } }));
vi.mock("rehype-highlight", { spy: true });
/** The chat area's document viewer; absent unless a test opens one. */
const viewer = vi.hoisted(() => ({ open: undefined as ((target: unknown) => void) | undefined }));
vi.mock("../documents/viewer-context.js", () => ({ useDocumentViewer: () => viewer.open }));

it("initializes highlighting once across history rows and keeps their code independent", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        createElement(
          "div",
          null,
          createElement(Markdown, { text: "```c\nint first = 5;\n```" }),
          createElement(Markdown, { text: "```unknown-lang\nsecond\n```" }),
          createElement(Markdown, { text: "```js\nconst third = 7;\n```" }),
        ),
      ),
    );
    const code = container.querySelectorAll("pre code");
    expect(code).toHaveLength(3);
    expect(code[0]?.querySelector(".hljs-type")?.textContent).toBe("int");
    expect(code[1]?.textContent?.trim()).toBe("second");
    expect(code[2]?.querySelector(".hljs-keyword")?.textContent).toBe("const");
    expect(rehypeHighlight).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
  }
});
HTMLDialogElement.prototype.showModal = function () {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close = function () {
  this.removeAttribute("open");
};
it("offers scoped local path actions in prose, inline code and Markdown destinations", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const workbenchId = "wb_00000000000000000000000001";
  const sessionId = "ses_00000000000000000000000002";
  try {
    vi.mocked(api.invoke).mockClear();
    await act(async () =>
      root.render(
        createElement(Markdown, {
          workbenchId,
          sessionId,
          text: [
            "Report: D:\\swap\\Vision-C\\Raport.html.",
            "Folder: `D:\\swap\\Images and tests\\Quality report.HTM`.",
            "Also see Raport.html. v1.example remains text.",
            "[Local](/tmp/work/demo.pdf) [Relative](results/bench.pdf)",
            "[File URL](file:///D:/swap/Other%20report.html) [Share](file://server/path.html)",
            "[Device](file:////./pipe/file.html) [Outside](../secret.pdf) [Web](https://example.com/doc)",
            "```text\nD:\\swap\\Unlinked.html\n```",
          ].join("\n\n"),
        }),
      ),
    );
    const buttons = [...container.querySelectorAll<HTMLButtonElement>("[data-workbench-file]")];
    expect(buttons.map((button) => button.dataset.workbenchFile)).toEqual([
      "D:/swap/Vision-C/Raport.html",
      "D:/swap/Images and tests/Quality report.HTM",
      "Raport.html",
      "/tmp/work/demo.pdf",
      "results/bench.pdf",
      "D:/swap/Other report.html",
    ]);
    expect(buttons[0]?.textContent).toContain("Open in browser");
    expect(container.querySelector("[data-web-source]")).toBeTruthy();
    expect(api.invoke).not.toHaveBeenCalled();
    await act(async () => buttons[0]?.click());
    expect(api.invoke).toHaveBeenCalledExactlyOnceWith("session.localFile.open", {
      workbenchId,
      sessionId,
      path: "D:/swap/Vision-C/Raport.html",
    });
  } finally {
    await act(async () => root.unmount());
  }
});
// F2 of the 2026-12-18 review: identifiers, numbers and units were linked; `file:line` was not.
it("links paths with a line suffix and leaves identifiers, numbers, units and split paths as text", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        createElement(Markdown, {
          workbenchId: "wb_00000000000000000000000001",
          sessionId: "ses_00000000000000000000000002",
          text: [
            "Code: `GPIOA.ODR`, `huart1.Init`, `192.168.1.10`, `3.14`, `5.1.26100.10068`, `*.map`, `.map`.",
            "Prose: 3.3V/5.0V at 9600/115.2k, version 5.1.26100.10068.",
            "Lines: `src/main.c:5`, src/config.h:3, `src/uart.c#L10-L20` and `docs/notes.md`.",
            "Installed in C:\\Program Files\\App\\x.txt today; see logs/run.txt and `notes.txt`.",
            "Ran `node scripts/unicode.js`, `echo y | node scripts/ask.js` and `python tools/flash.py --port COM3`.",
            "Spaced paths: `docs/My notes.md` and `D:\\Lab files\\bench.txt`.",
          ].join("\n\n"),
        }),
      ),
    );
    const buttons = [...container.querySelectorAll<HTMLButtonElement>("[data-workbench-file]")];
    expect(buttons.map((button) => button.dataset.workbenchFile)).toEqual([
      "src/main.c",
      "src/config.h",
      "src/uart.c",
      "docs/notes.md",
      "logs/run.txt",
      "notes.txt",
      "docs/My notes.md",
      "D:/Lab files/bench.txt",
    ]);
    // A command is shown as code, not as a link to the file it runs.
    expect(container.textContent).toContain("node scripts/unicode.js");
    // The visible text keeps the line the reply named.
    expect(buttons[0]?.textContent).toContain("src/main.c:5");
  } finally {
    await act(async () => root.unmount());
  }
});

it("opens source URLs on click, shows the dialog only after a failure, and keeps non-web URLs inert", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        createElement(Markdown, {
          text: "[Source](https://example.com/doc) [File](file:///secret) [JS](javascript:alert)",
        }),
      ),
    );
    const link = container.querySelector<HTMLButtonElement>('[data-web-source="https://example.com/doc"]');
    expect(link).toBeTruthy();
    expect(container.querySelectorAll("a")).toHaveLength(0);
    link!.focus();
    await act(async () => link!.click());
    expect(api.invoke).toHaveBeenCalledExactlyOnceWith("app.openExternal", {
      url: "https://example.com/doc",
      confirmed: true,
    });
    expect(document.querySelector("dialog[open]")).toBeNull();
    // A link that could not be opened shows its address with a way to try again.
    vi.mocked(api.invoke).mockRejectedValueOnce(new Error("no browser"));
    await act(async () => link!.click());
    expect(document.querySelector("dialog[open]")?.textContent).toContain("https://example.com/doc");
    await act(async () => document.querySelector<HTMLButtonElement>("[data-web-cancel]")!.click());
    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(document.activeElement).toBe(link);
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
it("keeps an open link confirmation when the Markdown under its scope is re-created", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const text = "[Source](https://example.com/doc)";
  const render = (key: string) =>
    act(async () =>
      root.render(createElement(ExternalSourceScope, null, createElement(Markdown, { key, text }))),
    );
  try {
    await render("streaming");
    const link = container.querySelector<HTMLButtonElement>("[data-web-source]");
    vi.mocked(api.invoke).mockRejectedValueOnce(new Error("no browser"));
    await act(async () => link?.click());
    await render("done");
    expect(link?.isConnected).toBe(false);
    expect(document.querySelector("dialog[open]")?.textContent).toContain("https://example.com/doc");
    await act(async () => document.querySelector<HTMLButtonElement>("[data-web-cancel]")?.click());
    expect(document.querySelector("dialog[open]")).toBeNull();
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
it("shows kind icons/compact labels/full refs and keeps invalid or malformed chips inert", async () => {
  const cases = [
    ["docs/a.pdf#p=2", "page", "a.pdf p2"],
    ["docs/a.pdf#p=1-2", "page-range", "a.pdf p1–2"],
    ["docs/a.md#h=power", "heading", "a.md #power"],
    ["docs/a.html#h=reset", "heading", "a.html #reset"],
    ["logs/a.log#L1-L2", "lines", "a.log L1–2"],
    ["artifact:summary.md", "artifact", "summary.md"],
  ];
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const onCitation = vi.fn();
  try {
    await act(async () =>
      root.render(
        createElement(Markdown, {
          text: [
            ...cases.map(([ref]) => `[[${ref}]]`),
            "[[docs/a.pdf#p=3]]",
            "[[malformed]]",
            "`[[docs/a.pdf#p=2]]`",
          ].join(" "),
          onCitation,
          citations: [
            ...cases.map(([ref]) => ({ ref: ref!, valid: true })),
            { ref: "malformed", valid: true },
          ],
        }),
      ),
    );
    const chips = [...container.querySelectorAll<HTMLButtonElement>("[data-citation]")];
    expect(chips).toHaveLength(8);
    for (let i = 0; i < cases.length; i++) {
      const [ref, kind, label] = cases[i]!;
      expect(chips[i]?.dataset.citationKind).toBe(kind);
      expect(chips[i]?.dataset.citation).toBe("valid");
      expect(chips[i]?.textContent?.trim()).toBe(label);
      expect(chips[i]?.title).toBe(ref);
      expect(chips[i]?.getAttribute("aria-label")).toBe(ref);
      expect(chips[i]?.querySelector('svg[aria-hidden="true"]')).toBeTruthy();
    }
    for (const chip of chips.slice(6)) {
      expect(chip.dataset.citation).toBe("invalid");
      expect(chip.getAttribute("aria-disabled")).toBe("true");
      expect(chip.classList.contains("invalid")).toBe(true);
      expect(chip.title).toContain("could not be verified");
      await act(async () => chip.click());
      expect(container.querySelector('[role="status"]')).toBeNull();
    }
    await act(async () => chips[0]?.click());
    expect(onCitation).toHaveBeenCalledExactlyOnceWith(cases[0]![0]);
    expect(container.querySelector("code")?.textContent).toBe("[[docs/a.pdf#p=2]]");
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
it("opens a workbench file a message links to: a document in its app, any other file shown in its folder", async () => {
  const { workbenchLinkPath } = await import("./markdown.js");
  expect(workbenchLinkPath("mechanical/print/Case%20Base.stl")).toBe("mechanical/print/Case Base.stl");
  expect(workbenchLinkPath("./results/report.md#L1-L5")).toBe("results/report.md");
  for (const href of [
    "../secret.txt",
    "/etc/passwd",
    "C:/Windows/x.pdf",
    "\\serversharea.pdf",
    "file:///a",
    "#top",
    "a//b.stl",
    "",
  ])
    expect(workbenchLinkPath(href), href).toBeUndefined();
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    vi.mocked(api.invoke).mockClear();
    await act(async () =>
      root.render(
        createElement(Markdown, {
          text: "[Base STL](mechanical/print/Base.stl) [Report](results/report.pdf) [Up](../outside.pdf)",
        }),
      ),
    );
    const stl = container.querySelector<HTMLButtonElement>(
      '[data-workbench-file="mechanical/print/Base.stl"]',
    );
    const pdf = container.querySelector<HTMLButtonElement>('[data-workbench-file="results/report.pdf"]');
    expect(container.querySelectorAll("[data-workbench-file]")).toHaveLength(2);
    await act(async () => stl!.click());
    expect(api.invoke).toHaveBeenLastCalledWith("app.revealPath", { path: "mechanical/print/Base.stl" });
    await act(async () => pdf!.click());
    expect(api.invoke).toHaveBeenLastCalledWith("app.openPath", { path: "results/report.pdf" });
    // A file VERA refuses (outside the workbench, ignored, gone) says so instead of doing nothing.
    vi.mocked(api.invoke).mockRejectedValueOnce(new Error("denied"));
    await act(async () => stl!.click());
    expect(stl!.hasAttribute("data-failed")).toBe(true);
    expect(stl!.title).toContain("could not be opened");
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
it("offers the Files tree's actions on a linked workbench file by right click", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
  const client = new QueryClient();
  try {
    vi.mocked(api.invoke).mockImplementation(async (channel: string) =>
      channel === "docs.openers" ? { apps: ["vscode"] } : {},
    );
    await act(async () =>
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(Markdown, { text: "[Lid STL](mechanical/print/Lid.stl)", workbenchId: "wb_1" }),
        ),
      ),
    );
    const link = container.querySelector<HTMLButtonElement>(
      '[data-workbench-file="mechanical/print/Lid.stl"]',
    )!;
    expect(link.getAttribute("aria-haspopup")).toBe("menu");
    await act(async () =>
      link.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 40, clientY: 50 })),
    );
    const menu = document.querySelector('[role="menu"]');
    expect(menu?.getAttribute("aria-label")).toBe("Actions for mechanical/print/Lid.stl");
    const labels = [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent);
    expect(labels).toEqual(expect.arrayContaining(["Copy", "Properties"]));
    expect(labels.some((label) => label?.startsWith("Show in"))).toBe(true);
    const reveal = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) =>
      item.textContent?.includes("Show in"),
    );
    await act(async () => reveal!.click());
    expect(api.invoke).toHaveBeenCalledWith("docs.reveal", {
      workbenchId: "wb_1",
      path: "mechanical/print/Lid.stl",
    });
    expect(document.querySelector('[role="menu"]')).toBeNull();
  } finally {
    vi.mocked(api.invoke).mockReset();
    vi.mocked(api.invoke).mockResolvedValue({});
    await act(async () => root.unmount());
    container.remove();
  }
});

it("shows one cited line as the valid chip of its one-line range", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const onCitation = vi.fn();
  try {
    await act(async () =>
      root.render(
        createElement(Markdown, {
          text: "See [[firmware/main.c#L17]].",
          onCitation,
          citations: [{ ref: "firmware/main.c#L17-L17", valid: true }],
        }),
      ),
    );
    const chip = container.querySelector<HTMLButtonElement>("[data-citation]");
    expect(chip?.dataset.citation).toBe("valid");
    expect(chip?.title).toBe("firmware/main.c#L17-L17");
    await act(async () => chip?.click());
    expect(onCitation).toHaveBeenCalledExactlyOnceWith("firmware/main.c#L17-L17");
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

it("shows a citation of a reply that is still arriving without the warning", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(createElement(Markdown, { text: "See [[docs/a.pdf#p=3]]", streaming: true })),
    );
    const chip = container.querySelector<HTMLButtonElement>("[data-citation]");
    expect(chip?.dataset.citation).toBe("unchecked");
    expect(chip?.classList.contains("invalid")).toBe(false);
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

it("highlights a code block once its reply is done, not on every streamed frame (V3)", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const text = "```c\nint first = 5;\n```";
  try {
    await act(async () => root.render(createElement(Markdown, { text, streaming: true })));
    expect(container.querySelector("pre code")?.textContent).toContain("int first = 5;");
    expect(container.querySelector(".hljs, [class*='hljs-']")).toBeNull();
    await act(async () => root.render(createElement(Markdown, { text })));
    expect(container.querySelector(".hljs-type")?.textContent).toBe("int");
  } finally {
    await act(async () => root.unmount());
  }
});

it("opens a linked workbench file VERA can show in its viewer, like a citation chip (F2)", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const open = vi.fn();
  viewer.open = open;
  try {
    vi.mocked(api.invoke).mockClear();
    await act(async () =>
      root.render(
        createElement(Markdown, {
          workbenchId: "wb_00000000000000000000000001",
          sessionId: "ses_00000000000000000000000002",
          text: "See `src/main.c:5`, docs/notes.md, mechanical/Base.stl and D:\\lab\\boot.c.",
        }),
      ),
    );
    const link = (path: string) =>
      container.querySelector<HTMLButtonElement>(`[data-workbench-file="${path}"]`) as HTMLButtonElement;
    expect(link("src/main.c").title).toBe("Open in VERA: src/main.c");
    await act(async () => link("src/main.c").click());
    expect(open).toHaveBeenLastCalledWith({ path: "src/main.c" });
    await act(async () => link("docs/notes.md").click());
    expect(open).toHaveBeenLastCalledWith({ path: "docs/notes.md" });
    expect(api.invoke).not.toHaveBeenCalled();
    // A file the viewer cannot show, and a path outside the workbench, open as before.
    await act(async () => link("mechanical/Base.stl").click());
    await act(async () => link("D:/lab/boot.c").click());
    expect(open).toHaveBeenCalledTimes(2);
    expect(api.invoke).toHaveBeenCalledTimes(2);
  } finally {
    viewer.open = undefined;
    await act(async () => root.unmount());
    container.remove();
  }
});

it("shows text in angle brackets literally and never renders HTML from a message", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        createElement(Markdown, {
          text: [
            "Replace <port> with COM3 and <baud> with 115200; std::vector<int> v; if x<y and y>z.",
            "",
            '<b>bold</b> and <img src="x" onerror="alert(1)">',
            "",
            "<script>alert(1)</script>",
          ].join("\n"),
        }),
      ),
    );
    const text = container.textContent ?? "";
    expect(text).toContain(
      "Replace <port> with COM3 and <baud> with 115200; std::vector<int> v; if x<y and y>z.",
    );
    expect(text).toContain("<b>bold</b>");
    expect(text).toContain("<script>alert(1)</script>");
    expect(container.querySelector("b, img, script, port, baud")).toBeNull();
  } finally {
    await act(async () => root.unmount());
  }
});
