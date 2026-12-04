import { expect, it } from "vitest";
import * as api from "./index.js";

it("recognizes a bounded opaque capture citation", () => {
  const identity = "a".repeat(64);
  const ref = `capture:${identity}#f=17`;
  expect(api.parseRef(ref)).toEqual({ kind: "capture", identity, frame: 17 });
  expect(api.parseRef(`capture:${identity}#f=0`)).toBeUndefined();
  expect(api.parseRef(`capture:${identity}#f=4294967296`)).toBeUndefined();
});

// REQ-FUNC-7cd31fe3
it("round trips every reference kind and labels its exact locator", () => {
  expect(api.parseRef).toBeTypeOf("function");
  const cases = [
    [
      "docs/Banc ă#notes.PDF#p=2",
      { kind: "page", path: "docs/Banc ă#notes.PDF", page: 2 },
      "Banc ă#notes.PDF p2",
    ],
    ["docs/a.pdf#p=2-3", { kind: "page-range", path: "docs/a.pdf", start: 2, end: 3 }, "a.pdf p2–3"],
    ["docs/a.pdf#p=1-1", { kind: "page-range", path: "docs/a.pdf", start: 1, end: 1 }, "a.pdf p1–1"],
    [
      "docs/a.md#h=alimentare-ă_2",
      { kind: "heading", path: "docs/a.md", slug: "alimentare-ă_2" },
      "a.md #alimentare-ă_2",
    ],
    ["docs/a.html#h=reset-1", { kind: "heading", path: "docs/a.html", slug: "reset-1" }, "a.html #reset-1"],
    ["logs/boot.log#L1-L2", { kind: "lines", path: "logs/boot.log", start: 1, end: 2 }, "boot.log L1–2"],
    ["artifact:summary.md", { kind: "artifact", name: "summary.md" }, "summary.md"],
    [
      "logs/capture_12:30.log#L1-L1",
      { kind: "lines", path: "logs/capture_12:30.log", start: 1, end: 1 },
      "capture_12:30.log L1",
    ],
  ] as const;
  for (const [ref, value, label] of cases) {
    expect(api.parseRef(ref)).toEqual(value);
    expect(api.formatRef(value)).toBe(ref);
    expect(api.referenceLabel(ref)).toBe(label);
  }
});
it("makes an artifact name portable or refuses what is not a file name", () => {
  for (const [name, portable] of [
    ["summary.md", "summary.md"],
    [".notes", ".notes"],
    ["Test Plan.md", "Test-Plan.md"],
    ["résumé  final (2).md", "resume-final-2.md"],
    ["Übersicht/Maße.csv", "Ubersicht-Masse.csv"],
    ["a\\b", "a-b"],
    ["  draft  .txt", "draft.txt"],
    ["x".repeat(140), "x".repeat(100)],
  ] as const) {
    expect(api.portableArtifactName(name)).toBe(portable);
    expect(api.validArtifactName(portable)).toBe(true);
  }
  for (const name of ["", ".", "..", "../a.md", "a/../b", "C:evil", "CON", "nul.txt", "报告.md", "???"])
    expect(api.portableArtifactName(name)).toBeUndefined();
});

it("rejects malformed page/heading/artifact refs and escaping paths", () => {
  expect(api.parseRef).toBeTypeOf("function");
  for (const ref of [
    "a#p=0",
    "a#p=01",
    "a#p=2-1",
    "a#p=1-0",
    "a#p=1-9007199254740992",
    "a#p=1.5",
    "a#p=1-2-3",
    "a#h=power sequence",
    "a#h=power#extra",
    "a#h=../power",
    "a#L2-L1",
    "/a#p=1",
    "../a#p=1",
    "a//b#h=ok",
    "a\\b#p=1",
    "C:a#p=1",
    "a\n#p=1",
    "artifact:../a",
    "artifact:CON.txt",
    "artifact:a.",
    "plain-path",
  ])
    expect(api.parseRef(ref), ref).toBeUndefined();
  expect(() => api.formatRef({ kind: "page", path: "a", page: 0 })).toThrow();
  expect(() => api.formatRef({ kind: "page-range", path: "a", start: 2, end: 1 })).toThrow();
  expect(() => api.formatRef({ kind: "heading", path: "a", slug: "power#h=reset" })).toThrow();
  expect(() => api.formatRef({ kind: "artifact", name: "CON" })).toThrow();
  expect(api.referenceLabel("malformed")).toBe("malformed");
});

it("rejects final line terminators without discarding bytes for every kind and legacy API", () => {
  for (const end of ["\n", "\r", "\r\n", "\u2028", "\u2029"]) {
    for (const ref of ["a.pdf#p=1", "a.pdf#p=1-2", "a.md#h=power", "a#L1-L2", "artifact:a.md"])
      expect(api.parseRef(ref + end), JSON.stringify(ref + end)).toBeUndefined();
    expect(api.parseLineRef(`a#L1-L2${end}`)).toBeUndefined();
    expect(api.parseArtifactRef(`artifact:a.md${end}`)).toBeUndefined();
    expect(api.validArtifactName(`a.md${end}`)).toBe(false);
    expect(() => api.formatRef({ kind: "heading", path: "a.md", slug: `power${end}` })).toThrow();
    expect(() => api.formatLineRef({ path: `a${end}`, start: 1, end: 2 })).toThrow();
    expect(() => api.formatArtifactRef(`a.md${end}`)).toThrow();
  }
});
it("preserves bracket paths accepted by the existing line API", () => {
  for (const path of ["docs/board[revA.md", "docs/board[revA].md"]) {
    const value = { path, start: 1, end: 2 };
    const ref = `${path}#L1-L2`;
    expect(api.formatLineRef(value)).toBe(ref);
    expect(api.parseLineRef(ref)).toEqual(value);
    expect(api.parseRef(ref)).toEqual({ kind: "lines", ...value });
    expect(api.formatRef({ kind: "heading", path, slug: "power" })).toBe(`${path}#h=power`);
  }
});

it("round trips relative Unicode line references", () => {
  expect(api.formatLineRef).toBeTypeOf("function");
  const value = { path: "docs/Banc ă#notes.md", start: 1, end: 12 };
  expect(api.formatLineRef(value)).toBe("docs/Banc ă#notes.md#L1-L12");
  expect(api.parseLineRef(api.formatLineRef(value))).toEqual(value);
  expect(api.parseLineRef("x#L2-L2")).toEqual({ path: "x", start: 2, end: 2 });
});
it("refuses invalid line ranges, escaping paths and other locator kinds", () => {
  expect(api.parseLineRef).toBeTypeOf("function");
  for (const ref of [
    "x#L0-L1",
    "x#L2-L1",
    "x#L1-L9007199254740992",
    "/x#L1-L1",
    "../x#L1-L1",
    "x#p=1",
    "x#L1.5-L2",
    "x#L01-L2",
  ])
    expect(api.parseLineRef(ref)).toBeUndefined();
  expect(() => api.formatLineRef({ path: "x", start: 0, end: 1 })).toThrow();
});

// REQ-FUNC-626d3017
it("round trips an empty heading slug as the untitled leading section", () => {
  const value = { kind: "heading", path: "docs/notes.docx", slug: "" } as const;
  expect(api.parseRef("docs/notes.docx#h=")).toEqual(value);
  expect(api.formatRef(value)).toBe("docs/notes.docx#h=");
  expect(api.referenceLabel("docs/notes.docx#h=")).toBe("notes.docx #start");
  for (const ref of ["docs/notes.docx", "../a#h=", "a//b#h=", "/a#h=", "a#h=-#"])
    expect(api.parseRef(ref), ref).toBeUndefined();
  expect(() => api.formatRef({ kind: "heading", path: "../a", slug: "" })).toThrow();
});

// REQ-UX-a318156e
it("parses help refs of app pages and plugin pages and refuses other forms", () => {
  expect(api.parseRef("help:permissions")).toEqual({ kind: "help", page: "permissions" });
  expect(api.parseRef("help:plugin/serial-monitor")).toEqual({ kind: "help", plugin: "serial-monitor" });
  expect(api.formatRef({ kind: "help", page: "permissions" })).toBe("help:permissions");
  expect(api.formatRef({ kind: "help", plugin: "serial-monitor" })).toBe("help:plugin/serial-monitor");
  expect(api.referenceLabel("help:plugin/serial-monitor")).toBe("serial-monitor");
  expect(api.parseRef("help:permissions#lang=fr")).toEqual({
    kind: "help",
    page: "permissions",
    language: "fr",
  });
  expect(api.formatRef({ kind: "help", plugin: "serial-monitor", language: "de" })).toBe(
    "help:plugin/serial-monitor#lang=de",
  );
  expect(api.parseRef("help:permissions#lang=es")).toBeUndefined();
  for (const ref of ["help:../x", "help:Permissions", "help:plugin/", "help:a/b", "help:"])
    expect(api.parseRef(ref)).toBeUndefined();
});

it("reads one cited line as its one-line range and leaves every other reference as written", () => {
  expect(api.canonicalCitationRef("firmware/main.c#L17")).toBe("firmware/main.c#L17-L17");
  expect(api.parseRef(api.canonicalCitationRef("a.c#L17"))).toEqual({
    kind: "lines",
    path: "a.c",
    start: 17,
    end: 17,
  });
  for (const ref of [
    "a.c#L1-L2",
    "a.pdf#p=3",
    "a.md#h=power",
    "artifact:a.md",
    "a.c#L0",
    "a.c#L17x",
    "plain",
  ])
    expect(api.canonicalCitationRef(ref)).toBe(ref);
});
