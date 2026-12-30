import { spawn, spawnSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");

describe.skipIf(process.platform === "win32")("start script of the AppImage", () => {
  let folder: string;
  let app: string;
  let tools: string;
  const script = async (path: string, text: string) => {
    await writeFile(path, `#!/bin/sh\n${text}\n`);
    await chmod(path, 0o755);
  };
  type Stage = { namespaces: boolean; program: string; glibc?: string; lang?: string };
  /** Writes stand-ins for the program, `unshare` and `getconf`. */
  async function prepare({ namespaces, program, glibc = "2.39", lang = "en_US.UTF-8" }: Stage) {
    await script(join(app, "vera"), program);
    await script(join(tools, "unshare"), `exit ${namespaces ? 0 : 1}`);
    await script(join(tools, "getconf"), `echo "glibc ${glibc}"`);
    return { PATH: `${tools}:/usr/bin:/bin`, LANG: lang };
  }
  async function run(stage: Stage, args: string[] = []) {
    const env = await prepare(stage);
    const result = spawnSync(join(app, "AppRun"), args, { env, encoding: "utf8" });
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
  }

  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), "vera-apprun-"));
    app = join(folder, "a folder");
    tools = join(folder, "tools");
    await mkdir(app);
    await mkdir(tools);
    const { appImageStart } = await import(pathToFileURL(join(root, "../02_Tools/release/package.mjs")).href);
    await writeFile(join(app, "AppRun"), await appImageStart("vera"));
    await chmod(join(app, "AppRun"), 0o755);
    // No window may open from a test.
    for (const name of ["zenity", "kdialog"]) await script(join(tools, name), "exit 0");
  });
  afterAll(async () => {
    await rm(folder, { recursive: true, force: true });
  });

  it.each([true, false])(
    "passes the arguments on and never turns the sandbox off (namespaces %s)",
    async (namespaces) => {
      const program = `printf '%s\\n' "$LD_LIBRARY_PATH" "$@"; exit 7`;
      expect(await run({ namespaces, program }, ["--background", "a b", "$HOME"])).toEqual({
        status: 7,
        stdout: `${app}/usr/lib\n--background\na b\n$HOME\n`,
        stderr: "",
      });
    },
  );

  it("explains a start that ended without user namespaces, in the language of the system", async () => {
    const program = "kill -TRAP $$";
    const english = await run({ namespaces: false, program });
    expect(english.status).toBe(133);
    expect(english.stderr).toMatch(/user namespaces.*\.deb package.*AppArmor/s);
    for (const [lang, text] of [
      ["ro_RO.UTF-8", "Instalează pachetul .deb"],
      ["de_DE.UTF-8", "Installieren Sie das .deb-Paket"],
      ["fr_FR.UTF-8", "Installez le paquet .deb"],
    ] as const)
      expect((await run({ namespaces: false, program, lang })).stderr).toContain(text);
    expect((await run({ namespaces: true, program })).stderr).toBe("");
    expect((await run({ namespaces: false, program: "exit 1" })).stderr).toBe("");
  });

  it.each([true, false])("ends VERA when the script is told to end (namespaces %s)", async (namespaces) => {
    const program = `trap 'echo ended; exit 5' TERM; echo ready; while :; do sleep 0.1; done`;
    const env = await prepare({ namespaces, program });
    const child = spawn(join(app, "AppRun"), { env });
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += chunk;
      if (output === "ready\n") child.kill("SIGTERM");
    });
    const status = await new Promise((resolve) => child.once("close", resolve));
    expect({ status, output }).toEqual({ status: 5, output: "ready\nended\n" });
  });

  it("names the needed and the present glibc instead of starting", async () => {
    const program = "echo started";
    const old = await run({ namespaces: true, program, glibc: "2.31" });
    expect(old).toMatchObject({ status: 1, stdout: "" });
    expect(old.stderr).toMatch(/2\.34.*2\.31/s);
    for (const glibc of ["2.34", "2.100", "3.0"])
      expect(await run({ namespaces: true, program, glibc })).toMatchObject({
        status: 0,
        stdout: "started\n",
      });
  });
});
