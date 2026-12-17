import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmod, cp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { embeddingModelIds } from "../../05_Software/src/libraries/shared/src/embedding-models.ts";
import { buildCli } from "../build/build-cli.mjs";
import { sha512File } from "../delivery/delivery-common.mjs";
import { prepareModel, readBundledModel } from "../environment/prepare-model.mjs";
import {
  bundledPluginsFolder,
  checkBundledPlugins,
  prepareBundledPlugins,
  unlistedBundledFiles,
} from "../environment/prepare-plugins.mjs";
import { checkUvBinary, prepareBundledUv, uvEntry, uvPlatform } from "../environment/prepare-uv.mjs";
import { prepareBundledWindowsRuntime } from "../environment/prepare-windows-runtime.mjs";
import { importSoftware, software, softwareRequire } from "../environment/software.mjs";
import { checkEmbeddingPayload, embeddingPayload, modelSource } from "./embedding-payload.mjs";
import {
  checkPdfResources,
  checkPtyJavaScript,
  checkPtyNative,
  checkStagedPayload,
  foreignNative,
  inspectPayloadFiles,
  ptyRuntimeFile,
  releaseHooks,
  validateNativeFiles,
} from "./package-checks.mjs";
import { thirdPartyNotices } from "./third-party.mjs";
import { publicRepository, updateFilePattern, updatePublish } from "./update-config.mjs";

const root = software;
const require = softwareRequire;
const cliBundle = "cli";
export const probeMarkers = ["packaging-probe", "I2C1_CR1", "veraTestDictation", "veraTestBrowser"];
export const documentWorkerMarkers = ["allowRemoteModels", "document-embedding-worker"];

/** Add the actual ZIP to Windows channel manifests while keeping the installer as the primary file. */
export async function addPortableUpdateAsset(output, zipName) {
  const { parse, stringify } = await importSoftware("yaml");
  const zipPath = join(output, zipName);
  const entry = { url: zipName, sha512: await sha512File(zipPath), size: (await stat(zipPath)).size };
  for (const name of (await readdir(output)).filter((file) => /^(latest|beta|alpha)\.yml$/.test(file))) {
    const channel = join(output, name);
    const manifest = parse(await readFile(channel, "utf8"));
    if (!Array.isArray(manifest?.files) || !manifest.files[0]?.url?.endsWith(".exe"))
      throw new Error(`${name}: Windows update manifest has no primary installer`);
    manifest.files = [...manifest.files.filter((file) => file.url !== zipName), entry];
    await writeFile(channel, stringify(manifest));
  }
}

export function distributionConfig(platform, testBuild, env) {
  const signed =
    platform === "win32" &&
    Boolean(env.WIN_CSC_LINK || env.CSC_LINK || env.VERA_CERTIFICATE_SHA1 || env.VERA_CERTIFICATE_SUBJECT);
  return {
    appId: `engineering.ddp.vera${testBuild ? ".test" : ""}`,
    productName: testBuild ? "VERA Test" : "VERA",
    executableName: testBuild ? "vera-test" : "vera",
    artifactName: `VERA${testBuild ? "-test" : ""}-\${version}-\${os}-\${arch}.\${ext}`,
    forceCodeSigning: signed,
    publish: updatePublish(env.VERA_UPDATE_URL, testBuild),
    generateUpdatesFilesForAllChannels: true,
    win: {
      target: [
        { target: "nsis", arch: ["x64"] },
        { target: "zip", arch: ["x64"] },
      ],
      signAndEditExecutable: true,
      signExecutable: signed,
      ...(env.VERA_CERTIFICATE_SHA1 || env.VERA_CERTIFICATE_SUBJECT
        ? {
            signtoolOptions: {
              ...(env.VERA_CERTIFICATE_SHA1 ? { certificateSha1: env.VERA_CERTIFICATE_SHA1 } : {}),
              ...(env.VERA_CERTIFICATE_SUBJECT
                ? { certificateSubjectName: env.VERA_CERTIFICATE_SUBJECT }
                : {}),
            },
          }
        : {}),
    },
    nsis: { perMachine: false, oneClick: true, allowElevation: false, deleteAppDataOnUninstall: false },
    linux: {
      target: [
        { target: "AppImage", arch: ["x64"] },
        { target: "deb", arch: ["x64"] },
      ],
      category: "Development",
      maintainer: "DDP Engineering",
    },
  };
}

/** Launch the app's embedded Node runtime with the headless entry point. */
export function cliLauncher(platform, executableName) {
  if (!/^vera(?:-test)?$/.test(executableName)) throw new Error("Unexpected CLI host executable");
  return platform === "win32"
    ? [
        "@echo off",
        "setlocal DisableDelayedExpansion",
        '"%~dp0vera-cli.exe" %*',
        "exit /b %errorlevel%",
        "",
      ].join("\r\n")
    : `#!/bin/sh
set -eu
here=$(dirname -- "$(readlink -f -- "$0")")
ELECTRON_RUN_AS_NODE=1 exec "$here/${executableName}" "$here/resources/app.asar/${cliBundle}/index.js" "$@"
`;
}

export async function measureDirectory(directory) {
  const files = [];
  async function walk(path, prefix = "") {
    for (const item of await readdir(path, { withFileTypes: true })) {
      const name = prefix ? `${prefix}/${item.name}` : item.name;
      if (item.isDirectory()) await walk(join(path, item.name), name);
      else if (item.isFile()) files.push({ path: name, bytes: (await stat(join(path, item.name))).size });
    }
  }
  await walk(directory);
  files.sort((a, b) => b.bytes - a.bytes);
  return { bytes: files.reduce((sum, file) => sum + file.bytes, 0), files };
}

/**
 * The files below a folder that its manifest does not name, as sorted `/` paths. The Windows runtime
 * folder is copied into the installer as a whole, so such a file would ship without any check.
 */
export async function unexpectedFiles(folder, expected) {
  const known = new Set(expected);
  return (await readdir(folder, { recursive: true, withFileTypes: true }))
    .filter((item) => !item.isDirectory())
    .map((item) => relative(folder, join(item.parentPath, item.name)).replaceAll(sep, "/"))
    .filter((path) => !known.has(path))
    .sort();
}

async function warnUnexpectedFiles(folder, expected) {
  const unexpected = await unexpectedFiles(folder, expected);
  if (unexpected.length)
    console.warn(
      `WARNING: ${unexpected.length} file(s) in ${folder} that its manifest does not name ship in the installer unchecked: ${unexpected.join(", ")}`,
    );
}

export function verifyAppCode(code, testBuild) {
  for (const marker of probeMarkers) {
    if (testBuild !== code.includes(marker)) throw new Error(`Build boundary failed for ${marker}`);
  }
  const hooks = testBuild ? [] : releaseHooks(code);
  if (hooks.length)
    throw new Error(
      `Build boundary failed for ${hooks.join(", ")}: test-only code in the release build, guard it with __VERA_TEST__`,
    );
  for (const marker of documentWorkerMarkers)
    if (!code.includes(marker)) throw new Error(`Document worker missing: ${marker}`);
}

export async function inspectAppArchive(archive, testBuild) {
  const { listPackage, extractFile, statFile, uncache } = await importSoftware("@electron/asar");
  uncache(archive);
  const entries = listPackage(archive).map((path) => path.replaceAll("\\", "/"));
  const code = entries
    .filter((entry) => /^\/out\/.*\.(?:js|cjs|html)$/.test(entry))
    .map((entry) => extractFile(archive, entry.slice(1).replaceAll("/", sep)).toString("utf8"))
    .join("\n");
  verifyAppCode(code, testBuild);
  if (!entries.includes("/out/main/whisper-worker.js"))
    throw new Error("Whisper worker missing from app archive");
  await checkPdfResources((path) => extractFile(archive, path.replaceAll("/", sep)));
  const problems = inspectPayloadFiles(
    entries.map((entry) => {
      const path = entry.slice(1);
      const archivePath = path.replaceAll("/", sep);
      const bytes =
        /\.(?:js|cjs|mjs|json|jsonl|html|css|txt|md|pem|env)$/.test(path) &&
        "size" in statFile(archive, archivePath, false)
          ? extractFile(archive, archivePath)
          : undefined;
      return { path, bytes };
    }),
  );
  if (problems.length) throw new Error(`ASAR checks failed: ${problems.join("; ")}`);
  const onnxruntimeBytes = entries
    .filter((entry) => entry.startsWith("/node_modules/onnxruntime-node/"))
    .reduce((total, entry) => total + (statFile(archive, entry.slice(1).replaceAll("/", sep)).size ?? 0), 0);
  return { entries, onnxruntimeBytes };
}

function run(binary, args, env) {
  const result = spawnSync(process.execPath, [binary, ...args], {
    cwd: root,
    env,
    stdio: "inherit",
  });
  if (result.status !== 0) throw new Error(`Build failed: ${binary} (${result.status})`);
}

function signatureStatus(file) {
  const env = { ...process.env, VERA_SIGNATURE_FILE: file };
  // Windows PowerShell5 needs its own modules when invoked from a PowerShell7 session.
  for (const key of Object.keys(env)) if (key.toLowerCase() === "psmodulepath") delete env[key];
  const result = spawnSync(
    join(process.env.SystemRoot ?? "C:\\Windows", "System32/WindowsPowerShell/v1.0/powershell.exe"),
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "(Get-AuthenticodeSignature -LiteralPath $env:VERA_SIGNATURE_FILE).Status.ToString()",
    ],
    { env, encoding: "utf8" },
  );
  return result.status === 0 ? result.stdout.trim() : "unavailable";
}

/** Copies the prepared uv binary into `<stage>/resources/uv/`, which extraResources ships as `<resources>/uv/`. */
export async function stageUv(stage, entry, platform = uvPlatform(), source = join(root, "src/uv")) {
  const binary = join(source, platform, entry.binary);
  const target = join(stage, "resources", "uv", entry.binary);
  await mkdir(dirname(target), { recursive: true });
  try {
    await cp(binary, target);
  } catch (error) {
    if (error.code === "ENOENT") throw new Error(`uv binary missing for ${platform}; run npm run prepare:uv`);
    throw error;
  }
  await chmod(target, 0o755);
  return target;
}

/** Copies the bundled catalog release (prepare:plugins) to `<stage>/resources/plugins/` (`<resources>/plugins/`). */
export async function stageBundledPlugins(stage, source = bundledPluginsFolder) {
  try {
    await checkBundledPlugins(source);
  } catch (error) {
    if (error.code === "ENOENT") throw new Error("bundled plugins missing; run npm run prepare:plugins");
    throw error;
  }
  const unlisted = await unlistedBundledFiles(source);
  if (unlisted.length)
    console.warn(
      `WARNING: ${unlisted.length} file(s) in ${source} that no catalog index lists ship in the installer unchecked: ${unlisted.join(", ")}`,
    );
  await cp(source, join(stage, "resources", "plugins"), { recursive: true });
}

/** Copies the app help (`05_Software/help/<language>/*.md`) to `<stage>/resources/help/` (`<resources>/help/`). */
export async function stageHelp(stage, source = join(root, "help")) {
  try {
    await stat(join(source, "en", "index.md"));
  } catch {
    throw new Error(`app help missing: ${join(source, "en", "index.md")}`);
  }
  await cp(source, join(stage, "resources", "help"), { recursive: true });
}

/** Copy the registered models to their installed directories and verify the copied bytes. */
export async function stageEmbeddingModels(stage, files = undefined) {
  const payload = files ?? (await embeddingPayload());
  for (const { path } of payload) {
    const target = join(stage, path);
    await mkdir(dirname(target), { recursive: true });
    await cp(join(modelSource, path.slice("resources/models/".length)), target);
  }
  await checkEmbeddingPayload(payload, (path) => readFile(join(stage, path)));
}

export async function stageRuntime(
  mode,
  outputRoot = resolve(root, "release_tmp"),
  {
    bundledPlugins = bundledPluginsFolder,
    windowsRuntime = join(root, "src/windows_runtime"),
    modelFiles,
  } = {},
) {
  const stage = resolve(outputRoot, `staging-${process.platform}-${mode}`);
  // Removal is confined to this build's generated staging directory.
  if (!stage.startsWith(`${resolve(outputRoot)}${sep}`)) throw new Error("Unsafe staging path");
  await rm(stage, { recursive: true, force: true });
  await mkdir(stage, { recursive: true });
  await cp(join(root, "src/apps/desktop/out"), join(stage, "out"), { recursive: true });
  await buildCli({ outdir: join(stage, cliBundle), packaged: true });
  const launcher = process.platform === "win32" ? "vera-cli.cmd" : "vera-cli";
  await writeFile(
    join(stage, launcher),
    cliLauncher(process.platform, mode === "test" ? "vera-test" : "vera"),
    { mode: 0o755 },
  );
  if (process.platform === "win32") {
    const compiler = join(process.env.SystemRoot, "Microsoft.NET/Framework64/v4.0.30319/csc.exe");
    const result = spawnSync(
      compiler,
      [
        "/nologo",
        "/noconfig",
        "/reference:System.dll",
        "/target:exe",
        "/platform:x64",
        "/optimize+",
        ...(mode === "test" ? ["/define:VERA_TEST"] : []),
        `/out:${join(stage, "vera-cli.exe")}`,
        join(root, "src/apps/cli/windows/ConsoleHost.cs"),
      ],
      { stdio: "inherit", windowsHide: true },
    );
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error("Windows CLI console host compilation failed");
  }
  await mkdir(join(stage, "resources"), { recursive: true });
  await stageEmbeddingModels(stage, modelFiles);
  const uvManifest = JSON.parse(await readFile(join(root, "src/uv/uv-manifest.json"), "utf8"));
  await stageUv(stage, uvEntry(uvManifest, uvPlatform()));
  await stageBundledPlugins(stage, bundledPlugins);
  await stageHelp(stage);
  // VERA's license ships next to the executable (extraFiles), as its Notices section requires.
  await cp(join(root, "../LICENSE.txt"), join(stage, "resources/LICENSE.txt"));
  // The bundled libraries' names, versions and licenses ship beside it (extraFiles in packageApp).
  await writeFile(join(stage, "resources/THIRD-PARTY-NOTICES.txt"), thirdPartyNotices(root));
  await cp(
    join(root, "src/windows_runtime/windows-runtime-manifest.json"),
    join(stage, "resources/windows-runtime-manifest.json"),
  );
  if (process.platform === "win32") {
    const runtime = JSON.parse(
      await readFile(join(root, "src/windows_runtime/windows-runtime-manifest.json"), "utf8"),
    );
    // NOTICE.txt is written by prepare-windows-runtime.mjs.
    await warnUnexpectedFiles(windowsRuntime, [
      "windows-runtime-manifest.json",
      "NOTICE.txt",
      ...runtime.files.map((file) => file.path),
    ]);
    await cp(windowsRuntime, join(stage, "resources/windows-runtime"), {
      recursive: true,
      filter: (source) => source !== join(root, "src/windows_runtime/windows-runtime-manifest.json"),
    });
  }
  const desktop = JSON.parse(await readFile(join(root, "src/apps/desktop/package.json"), "utf8"));
  const desktopRuntime = [
    "better-sqlite3",
    "@huggingface/transformers",
    "onnxruntime-node",
    "sharp",
    "pdfjs-dist",
    "electron-updater",
    "node-pty",
    "playwright-core",
  ];
  const cliCore = JSON.parse(await readFile(join(root, "src/libraries/core/package.json"), "utf8"));
  const cliApp = JSON.parse(await readFile(join(root, "src/apps/cli/package.json"), "utf8"));
  const runtimeDependencies = {
    ...Object.fromEntries(Object.entries(cliApp.dependencies).filter(([name]) => !name.startsWith("@vera/"))),
    ...Object.fromEntries(desktopRuntime.map((name) => [name, desktop.dependencies[name]])),
    ...Object.fromEntries(
      Object.entries(cliCore.dependencies).filter(([name]) => !name.startsWith("@vera/")),
    ),
  };
  const seen = new Set();
  const packages = [];
  async function copyDependency(name, parent, optional = false) {
    const resolver = createRequire(join(parent, "package.json"));
    let directory;
    let manifest;
    // Search package directories even when a dependency shares a name with a Node builtin.
    for (const search of resolver.resolve.paths(`${name}/package.json`) ?? []) {
      directory = join(search, name);
      try {
        manifest = JSON.parse(await readFile(join(directory, "package.json"), "utf8"));
      } catch {
        manifest = undefined;
      }
      if (manifest?.name === name) break;
    }
    if (optional && !manifest) return;
    if (manifest?.name !== name) throw new Error(`Cannot locate runtime package ${name}`);
    if (seen.has(directory)) return;
    seen.add(directory);
    const path = relative(join(root, "node_modules"), directory);
    if (path.startsWith("..")) throw new Error(`Runtime dependency outside node_modules: ${name}`);
    await cp(directory, join(stage, "node_modules", path), {
      recursive: true,
      dereference: true,
      filter: (source) => {
        const runtimePath = relative(root, source).replaceAll(sep, "/");
        return (
          !foreignNative(`${runtimePath}/`, process.platform) &&
          !foreignNative(runtimePath, process.platform) &&
          ptyRuntimeFile(runtimePath, process.platform) &&
          !runtimePath.startsWith("node_modules/onnxruntime-web/")
        );
      },
    });
    packages.push({ name, version: manifest.version, path });
    // node-addon-api is node-pty's build dependency; the compiled N-API runtime never imports it.
    if (name === "node-pty") return;
    for (const dependency of Object.keys(manifest.dependencies ?? {})) {
      await copyDependency(dependency, directory, dependency in (manifest.optionalDependencies ?? {}));
    }
    for (const dependency of Object.keys(manifest.optionalDependencies ?? {})) {
      await copyDependency(dependency, directory, true);
    }
  }
  for (const name of Object.keys(runtimeDependencies))
    await copyDependency(
      name,
      join(
        root,
        desktopRuntime.includes(name)
          ? "src/apps/desktop"
          : name in cliApp.dependencies
            ? "src/apps/cli"
            : "src/libraries/core",
      ),
    );
  if (process.platform === "linux") {
    const native = join(stage, "node_modules/node-pty/prebuilds/linux-x64");
    await mkdir(native, { recursive: true });
    await cp(join(root, "node_modules/node-pty/build/Release/pty.node"), join(native, "pty.node"));
  }
  if (process.platform === "win32") {
    for (const folder of ["prebuilds/win32-x64", "prebuilds/win32-x64/conpty"]) {
      await cp(windowsRuntime, join(stage, "node_modules/node-pty", folder), {
        recursive: true,
        filter: (source) => source !== join(root, "src/windows_runtime/windows-runtime-manifest.json"),
      });
    }
    // Node's native addon loader searches the addon's directory, so VC++ must be beside ORT.
    await cp(windowsRuntime, join(stage, "node_modules/onnxruntime-node/bin/napi-v6/win32/x64"), {
      recursive: true,
      filter: (source) => source !== join(root, "src/windows_runtime/windows-runtime-manifest.json"),
    });
  }
  await writeFile(
    join(stage, "package.json"),
    `${JSON.stringify(
      {
        name: mode === "test" ? "vera-test" : "vera",
        version: desktop.version,
        license: desktop.license,
        type: "module",
        main: desktop.main,
        productName: mode === "test" ? "VERA Test" : "VERA",
        dependencies: runtimeDependencies,
      },
      null,
      2,
    )}\n`,
  );
  const stagedFiles = await measureDirectory(stage);
  for (const file of stagedFiles.files)
    if (foreignNative(file.path, process.platform) || /node_modules\/onnxruntime-web\//.test(file.path))
      await rm(join(stage, file.path));
  return { stage, packages };
}

async function packageApp() {
  const inputPaths = [
    "../02_Tools/release/package.mjs",
    "../02_Tools/build/build-cli.mjs",
    "../02_Tools/release/package-checks.mjs",
    "../02_Tools/release/embedding-payload.mjs",
    "../02_Tools/delivery/delivery-common.mjs",
    "../02_Tools/environment/prepare-windows-runtime.mjs",
    "../02_Tools/environment/prepare-uv.mjs",
    "../02_Tools/environment/prepare-plugins.mjs",
    "../02_Tools/environment/software.mjs",
    "../02_Tools/release/update-config.mjs",
    "../02_Tools/release/third-party.mjs",
    "../02_Tools/delivery/licenses/pi-tui-MIT.txt",
    "src/apps/desktop/electron-builder.yml",
    "src/apps/desktop/electron.vite.config.ts",
    "package-lock.json",
    "src/apps/cli/package.json",
    "src/apps/cli/windows/ConsoleHost.cs",
    "src/libraries/core/package.json",
    "../02_Tools/environment/prepare-model.mjs",
    "src/libraries/shared/src/embedding-models.ts",
    "src/libraries/shared/src/embedding-model-manifest.ts",
    ...embeddingModelIds.flatMap((id) => [
      `src/models/${id}/model-manifest.json`,
      `src/models/${id}/LICENSE.txt`,
    ]),
    "src/windows_runtime/windows-runtime-manifest.json",
    "src/uv/uv-manifest.json",
  ];
  const fingerprintInputs = () =>
    Promise.all(
      inputPaths.map(async (path) => ({
        path,
        sha256: createHash("sha256")
          .update(await readFile(join(root, path)))
          .digest("hex"),
      })),
    );
  const inputs = await fingerprintInputs();
  if (!["win32", "linux"].includes(process.platform) || process.arch !== "x64") {
    throw new Error("Packaging requires native Windows/Linux x64 hosts");
  }
  const testBuild = process.argv.includes("--test");
  const distribution = distributionConfig(process.platform, testBuild, process.env);
  const env = {
    ...process.env,
    VERA_TEST: testBuild ? "1" : "0",
    VERA_SIGNED_BUILD: distribution.forceCodeSigning ? "1" : "0",
  };
  const manifests = await Promise.all(embeddingModelIds.map(readBundledModel));
  for (const manifest of manifests) await prepareModel(manifest, modelSource);
  const modelFiles = await embeddingPayload(manifests);
  const bundledPlugins = resolve(
    process.argv.find((arg) => arg.startsWith("--bundled-plugins="))?.slice("--bundled-plugins=".length) ??
      bundledPluginsFolder,
  );
  if (process.argv.includes("--reuse-bundled-plugins")) await checkBundledPlugins(bundledPlugins);
  else await prepareBundledPlugins({ target: bundledPlugins });
  const uv = await prepareBundledUv();
  const uvBinary = uvEntry(uv.manifest, uv.platform);
  const windowsRuntimePath = resolve(
    process.argv.find((arg) => arg.startsWith("--windows-runtime="))?.slice("--windows-runtime=".length) ??
      join(root, "src/windows_runtime"),
  );
  const windowsRuntime =
    process.platform === "win32" ? await prepareBundledWindowsRuntime(windowsRuntimePath) : undefined;
  run(
    join(dirname(require.resolve("electron-vite/package.json")), "bin/electron-vite.js"),
    ["build", "src/apps/desktop"],
    env,
  );
  const emitted = await measureDirectory(join(root, "src/apps/desktop/out"));
  const code = (
    await Promise.all(
      emitted.files
        .filter((file) => /\.(?:js|cjs|html)$/.test(file.path))
        .map((file) => readFile(join(root, "src/apps/desktop/out", file.path), "utf8")),
    )
  ).join("\n");
  verifyAppCode(code, testBuild);
  // Exclude foreign N-API binaries without altering the installed dependencies.
  const builderModule = await importSoftware("electron-builder");
  const mode = testBuild ? "test" : "release";
  const outputRoot = resolve(
    process.argv.find((arg) => arg.startsWith("--output-root="))?.slice("--output-root=".length) ??
      join(root, "release_tmp"),
  );
  const output = join(outputRoot, mode);
  const staged = await stageRuntime(mode, outputRoot, {
    bundledPlugins,
    windowsRuntime: windowsRuntimePath,
    modelFiles,
  });
  await checkPtyNative((path) => readFile(join(staged.stage, path)), process.platform);
  await checkPtyJavaScript((path) => readFile(join(staged.stage, path)));
  const prepack = await checkStagedPayload(staged.stage, process.platform);
  // This mode's generated output is rebuilt from scratch, so stale artifacts cannot pass.
  if (!output.startsWith(`${outputRoot}${sep}`)) throw new Error("Unsafe output path");
  await rm(output, { recursive: true, force: true });
  // Fast deterministic deflate.
  process.env.ELECTRON_BUILDER_COMPRESSION_LEVEL = "1";
  const launcher = process.platform === "win32" ? "vera-cli.cmd" : "vera-cli";
  const debLauncher = join(outputRoot, `deb-${mode}-cli`);
  if (process.platform === "linux") {
    await writeFile(debLauncher, `#!/bin/sh\nexec "/opt/${distribution.productName}/vera-cli" "$@"\n`, {
      mode: 0o755,
    });
    await chmod(debLauncher, 0o755);
  }
  function checkPackagedCli(appOutDir) {
    const executable = join(appOutDir, process.platform === "win32" ? "vera-cli.exe" : launcher);
    const options = { env, encoding: "utf8", timeout: 30_000, windowsHide: true };
    const cliHelp = spawnSync(executable, ["--help"], options);
    if (cliHelp.status !== 0 || !cliHelp.stdout?.includes(`Usage: ${launcher} run`))
      throw new Error(
        `Packaged CLI help failed (${cliHelp.status ?? cliHelp.signal}): ${cliHelp.error?.message || cliHelp.stderr || cliHelp.stdout}`,
      );
    const redirected = spawnSync(executable, ["chat", "--lang", "en"], options);
    if (redirected.status !== 2 || redirected.stdout || !redirected.stderr?.includes("interactive terminal"))
      throw new Error("Packaged CLI did not reject redirected chat before entering terminal mode");
  }
  const builderOptions = {
    projectDir: staged.stage,
    config: {
      extends: join(root, "src/apps/desktop/electron-builder.yml"),
      directories: { app: staged.stage, output },
      electronVersion: JSON.parse(await readFile(join(root, "package.json"), "utf8")).devDependencies
        .electron,
      ...distribution,
      extraMetadata: {
        description: "Virtual Embedded Rig Assistant",
        author: "DDP Engineering",
        homepage: `https://github.com/${publicRepository}`,
      },
      files: [
        "out/**",
        `${cliBundle}/**`,
        "package.json",
        `!node_modules/better-sqlite3/prebuilds/!(${process.platform}-${process.arch}).node`,
        `!node_modules/onnxruntime-node/bin/napi-v6/!(${process.platform})/**/*`,
        `!node_modules/onnxruntime-node/bin/napi-v6/${process.platform}/!(${process.arch})/**/*`,
        "!node_modules/onnxruntime-node/bin/napi-v6/linux/x64/*cuda*",
        "!node_modules/onnxruntime-node/bin/napi-v6/linux/x64/*tensorrt*",
        "!node_modules/onnxruntime-web/**",
        "!node_modules/@huggingface/transformers/src/**",
        "!node_modules/@huggingface/transformers/types/**",
        "!node_modules/@huggingface/transformers/dist/transformers.web*",
        "!node_modules/@huggingface/transformers/dist/transformers.min*",
      ],
      extraFiles: [
        { from: "resources/THIRD-PARTY-NOTICES.txt", to: "THIRD-PARTY-NOTICES.txt" },
        { from: launcher, to: launcher },
        ...(process.platform === "win32" ? [{ from: "vera-cli.exe", to: "vera-cli.exe" }] : []),
      ],
      ...(process.platform === "linux" && {
        deb: { fpm: [`${debLauncher}=/usr/bin/${testBuild ? "vera-test-cli" : "vera-cli"}`] },
      }),
    },
    publish: "never",
  };
  const targetPayloads = [];
  async function recordPayload(target) {
    const unpacked = join(output, process.platform === "win32" ? "win-unpacked" : "linux-unpacked");
    const archive = join(unpacked, "resources/app.asar");
    await inspectAppArchive(archive, testBuild);
    if (
      (await readFile(join(unpacked, launcher), "utf8")) !==
      cliLauncher(process.platform, distribution.executableName)
    )
      throw new Error("Packaged CLI launcher did not match the generated launcher");
    await checkEmbeddingPayload(modelFiles, (path) => readFile(join(unpacked, path)));
    await checkUvBinary(join(unpacked, "resources/uv", uvBinary.binary), uvBinary);
    await checkBundledPlugins(join(unpacked, "resources/plugins"));
    await stat(join(unpacked, "resources/help/en/index.md"));
    for (const file of windowsRuntime?.files ?? []) {
      const bytes = await readFile(
        join(
          unpacked,
          "resources/app.asar.unpacked/node_modules/onnxruntime-node/bin/napi-v6/win32/x64",
          file.path,
        ),
      );
      if (bytes.length !== file.bytes || createHash("sha256").update(bytes).digest("hex") !== file.sha256)
        throw new Error(`packaged Windows runtime integrity: ${file.path}`);
    }
    const executable = join(
      unpacked,
      `${distribution.executableName}${process.platform === "win32" ? ".exe" : ""}`,
    );
    let signature = "not-applicable";
    if (process.platform === "win32") {
      signature = signatureStatus(executable);
      if (distribution.forceCodeSigning && signature !== "Valid")
        throw new Error("Executable signature verification failed");
    }
    targetPayloads.push({
      ptyJavaScriptModules: await checkPtyJavaScript((path) =>
        readFile(join(unpacked, "resources/app.asar.unpacked", path)),
      ),
      pty: await checkPtyNative(
        (path) => readFile(join(unpacked, "resources/app.asar.unpacked", path)),
        process.platform,
      ),
      target,
      appAsarSha256: createHash("sha256")
        .update(await readFile(archive))
        .digest("hex"),
      executableSha256: createHash("sha256")
        .update(await readFile(executable))
        .digest("hex"),
      signature,
    });
  }
  if (process.platform === "win32") {
    // Each pass has its own immutable layout: installed payload never receives the ZIP marker.
    for (const target of ["nsis", "zip"]) {
      await builderModule.build({
        ...builderOptions,
        targets: builderModule.Platform.WINDOWS.createTarget(target, builderModule.Arch.x64),
        config: {
          ...builderOptions.config,
          win: { ...distribution.win, target: [{ target, arch: ["x64"] }] },
          afterPack: async ({ appOutDir }) => {
            if (target === "zip") await writeFile(join(appOutDir, "vera.portable"), "");
          },
        },
      });
      await recordPayload(target);
    }
  } else {
    await builderModule.build(builderOptions);
    await recordPayload("AppImage/deb");
  }
  const unpacked = join(output, process.platform === "win32" ? "win-unpacked" : "linux-unpacked");
  // Windows edits the executable after afterPack, so launch it after all targets are built.
  checkPackagedCli(unpacked);
  const measured = await measureDirectory(unpacked);
  const archive = join(unpacked, "resources/app.asar");
  const { entries, onnxruntimeBytes } = await inspectAppArchive(archive, testBuild);
  validateNativeFiles(
    entries.map((path) => path.slice(1)),
    process.platform,
  );
  const native = [...entries, ...measured.files.map((file) => file.path)];
  const finalProblems = inspectPayloadFiles(measured.files.map((file) => ({ path: file.path })));
  if (finalProblems.length) throw new Error(`postpack checks failed: ${finalProblems.join("; ")}`);
  for (const path of native) {
    const sqlite = /better-sqlite3\/prebuilds\/([^/]+)\.node$/.exec(path);
    const onnx = /onnxruntime-node\/bin\/napi-v6\/([^/]+)\/([^/]+)\//.exec(path);
    if (
      (sqlite && sqlite[1] !== `${process.platform}-x64`) ||
      (onnx && (onnx[1] !== process.platform || onnx[2] !== "x64"))
    ) {
      throw new Error(`Foreign native binary packaged: ${path}`);
    }
  }
  const artifacts = [];
  const outputFiles = await readdir(output);
  for (const file of outputFiles) {
    if (!/\.(zip|exe|AppImage|deb)$/.test(file)) continue;
    const bytes = await readFile(join(output, file));
    artifacts.push({
      path: file,
      bytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      target: file.endsWith(".exe") ? "nsis" : file.split(".").at(-1),
    });
    if (file.endsWith(".exe") && distribution.forceCodeSigning) {
      if (signatureStatus(join(output, file)) !== "Valid")
        throw new Error("Installer signature verification failed");
    }
  }
  const expectedTargets = process.platform === "win32" ? ["nsis", "zip"] : ["AppImage", "deb"];
  if (
    artifacts.length !== 2 ||
    expectedTargets.some((target) => !artifacts.some((artifact) => artifact.target === target))
  )
    throw new Error("Expected both current native targets");
  const updateFeed = distribution.publish?.[0]?.url ?? "";
  if (updateFeed && process.platform === "win32")
    await addPortableUpdateAsset(output, artifacts.find(({ target }) => target === "zip").path);
  const updateFiles = [];
  for (const file of outputFiles.filter((name) => updateFilePattern.test(name))) {
    const bytes = await readFile(join(output, file));
    updateFiles.push({
      path: file,
      bytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    });
  }
  if (updateFeed && !updateFiles.some((file) => file.path.endsWith(".yml")))
    throw new Error("Update feed set but electron-builder wrote no channel metadata");
  const sum = (needle) =>
    measured.files
      .filter((file) => file.path.includes(needle))
      .reduce((total, file) => total + file.bytes, 0);
  const report = {
    schema: 2,
    timestamp: new Date().toISOString(),
    platform: process.platform,
    arch: process.arch,
    testBuild,
    signing:
      process.platform === "win32"
        ? distribution.forceCodeSigning
          ? "requested"
          : "unsigned"
        : "not-applicable",
    prepack,
    artifacts,
    updateFeed,
    updateFiles,
    unpackedBytes: measured.bytes,
    onnxruntimeBytes,
    modelBytes: sum("resources/models/"),
    uv: {
      version: uv.version,
      platform: uv.platform,
      bytes: sum("resources/uv/"),
      sha256: uvBinary.binarySha256,
    },
    largestContributors: measured.files.slice(0, 15),
    appCodeBoundary: "passed",
    cliHelp: "passed",
    nativeArchitecture: "passed",
    runtimePackages: staged.packages,
    windowsRuntime,
    targetPayloads,
    appAsarSha256: createHash("sha256")
      .update(await readFile(archive))
      .digest("hex"),
    inputs,
  };
  if (JSON.stringify(await fingerprintInputs()) !== JSON.stringify(inputs))
    throw new Error("Packaging inputs changed during build; rebuild before acceptance");
  await writeFile(join(output, "package-report.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await packageApp();
