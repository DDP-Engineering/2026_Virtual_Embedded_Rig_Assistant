import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { locateEntry } from "@vera/core";
import { afterEach, expect, it, vi } from "vitest";
import { freecadWindow, openDocument, openInFreecad } from "./freecad-window.js";
import { launchDetached } from "./openers.js";

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});
async function files(...names: string[]) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "vera-freecad-window-")));
  roots.push(root);
  for (const name of names) {
    await mkdir(join(root, name, ".."), { recursive: true });
    await writeFile(join(root, name), "");
  }
  return root;
}
const model = 'mech/bracket ț "2".step'.replaceAll('"', process.platform === "win32" ? "'" : '"');

it("finds the window program beside freecadcmd on Windows and Linux and in an extracted AppImage (REQ-FUNC-b93a399c)", async () => {
  const root = await files(
    "win/bin/freecadcmd.exe",
    "win/bin/freecad.exe",
    "deb/bin/freecadcmd",
    "deb/bin/freecad",
    "image/usr/bin/freecadcmd",
    "image/usr/bin/freecad",
    "image/AppRun",
    "bare/bin/freecadcmd",
  );
  expect(await freecadWindow(join(root, "win/bin/freecadcmd.exe"), true)).toBe(
    join(root, "win/bin/freecad.exe"),
  );
  expect(await freecadWindow(join(root, "deb/bin/freecadcmd"), false)).toBe(join(root, "deb/bin/freecad"));
  expect(await freecadWindow(join(root, "image/usr/bin/freecadcmd"), false)).toBe(join(root, "image/AppRun"));
  expect(await freecadWindow(join(root, "bare/bin/freecadcmd"), false)).toBeUndefined();
});

it("starts FreeCAD with the model as one argument and refuses other files (REQ-FUNC-b93a399c)", async () => {
  const root = await files(model, "notes.md");
  const launch = vi.fn(async () => {});
  const program = async () => "/opt/freecad/bin/freecad";
  await openInFreecad(() => locateEntry(root, model), program, launch);
  expect(launch).toHaveBeenCalledExactlyOnceWith(
    "/opt/freecad/bin/freecad",
    ["--single-instance", join(root, model)],
    { cwd: "/opt/freecad/bin" },
  );
  launch.mockClear();
  for (const [path, code] of [
    ["notes.md", "INVALID"],
    ["mech", "INVALID"],
    ["mech/none.step", "NOT_FOUND"],
    ["../outside.step", "DENIED"],
  ] as const)
    await expect(
      openInFreecad(() => locateEntry(root, path), program, launch),
      path,
    ).rejects.toMatchObject({ code });
  await expect(
    openInFreecad(
      () => locateEntry(root, model),
      async () => undefined,
      launch,
    ),
  ).rejects.toMatchObject({ code: "NOT_FOUND", messageKey: "documents.freecadMissing" });
  expect(launch).not.toHaveBeenCalled();
  await expect(
    openInFreecad(
      () => locateEntry(root, model),
      program,
      async () => {
        throw new Error("ENOENT");
      },
    ),
  ).rejects.toMatchObject({ code: "INTERNAL" });
});

it("opens a model in the default program when FreeCAD was not found and leaves other files to it (REQ-FUNC-b93a399c)", async () => {
  const launch = vi.fn(async () => {});
  const openDefault = vi.fn(async () => "");
  const program = vi.fn(async () => "/bin/freecad" as string | undefined);
  expect(await openDocument("/w/a.FCStd", program, launch, openDefault)).toBe("");
  expect(launch).toHaveBeenCalledOnce();
  expect(openDefault).not.toHaveBeenCalled();
  await openDocument("/w/a.pdf", program, launch, openDefault);
  expect(program).toHaveBeenCalledOnce();
  program.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("plugin disabled"));
  await openDocument("/w/b.stl", program, launch, openDefault);
  await openDocument("/w/c.brep", program, launch, openDefault);
  expect(openDefault.mock.calls).toEqual([["/w/a.pdf"], ["/w/b.stl"], ["/w/c.brep"]]);
  expect(launch).toHaveBeenCalledOnce();
});

it("hands the file name over unchanged to a real program that does not depend on VERA (REQ-FUNC-b93a399c)", async () => {
  const root = await files(model, "say.mjs");
  await writeFile(
    join(root, "say.mjs"),
    'import { writeFileSync } from "node:fs"; writeFileSync(process.argv[2], JSON.stringify(process.argv.slice(3)));',
  );
  const out = join(root, "said.json");
  await openInFreecad(
    () => locateEntry(root, model),
    async () => process.execPath,
    (command, args, options) => launchDetached(command, [join(root, "say.mjs"), out, ...args], options),
  );
  await vi.waitFor(
    async () =>
      expect(JSON.parse(await readFile(out, "utf8"))).toEqual(["--single-instance", join(root, model)]),
    { timeout: 10_000 },
  );
});
