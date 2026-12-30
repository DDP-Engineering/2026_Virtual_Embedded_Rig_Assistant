import { execFileSync } from "node:child_process";
import { expect, it, vi } from "vitest";
import { ansiCodePageQuery, ansiEncodingName } from "./ansi-encoding.js";
import { NodeProcessHost, type SpawnFunction } from "./node-process-host.js";

const answer = (page: string) => `\r\n${ansiCodePageQuery().args[1]}\r\n    ACP    REG_SZ    ${page}\r\n\r\n`;

it("accepts the single-byte ANSI code pages only", () => {
  expect(ansiEncodingName(answer("1252"))).toBe("windows-1252");
  expect(ansiEncodingName(answer("1250"))).toBe("windows-1250");
  expect(ansiEncodingName(answer("874"))).toBe("windows-874");
  for (const page of ["932", "936", "65001", "437"]) expect(ansiEncodingName(answer(page))).toBeUndefined();
  expect(ansiEncodingName("")).toBeUndefined();
});

it("asks Windows once, survives a refused query and never asks elsewhere", () => {
  const windows = process.platform === "win32";
  const run = vi.fn((_executable: string, _args: readonly string[]) => answer("1250"));
  const host = new NodeProcessHost(vi.fn<SpawnFunction>(), undefined, run);
  expect([host.ansiEncoding(), host.ansiEncoding()]).toEqual(
    windows ? ["windows-1250", "windows-1250"] : [undefined, undefined],
  );
  expect(run).toHaveBeenCalledTimes(windows ? 1 : 0);
  // By full path: a bare name would run a reg.exe of the current folder.
  if (windows)
    expect(run).toHaveBeenCalledWith(
      expect.stringMatching(/^[A-Z]:\\.*\\System32\\reg\.exe$/i),
      expect.anything(),
    );
  const refused = new NodeProcessHost(vi.fn<SpawnFunction>(), undefined, () => {
    throw new Error("refused");
  });
  expect(refused.ansiEncoding()).toBeUndefined();
});

it.runIf(process.platform === "win32")("reads the code page of this Windows", () => {
  const { executable, args } = ansiCodePageQuery(process.env.SystemRoot);
  expect(execFileSync(executable, args, { encoding: "latin1" })).toMatch(/ACP\s+REG_SZ\s+\d+/);
});
