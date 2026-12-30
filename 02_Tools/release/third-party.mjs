import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const bundledWorkspaces = ["src/apps/desktop", "src/apps/cli", "src/libraries/core", "src/libraries/shared"];
const licenseText = (name) =>
  readFileSync(new URL(`../delivery/licenses/${name}`, import.meta.url), "utf8")
    .replace(/^\uFEFF/, "")
    .replaceAll("\r\n", "\n")
    .trim();

/** Packages that the installers leave out: type declarations, and the browser build of ONNX Runtime. */
const notShipped = (name) => name.startsWith("@types/") || name === "onnxruntime-web";

/** Official texts for packages that ship without a license file. */
const knownTexts = [
  [/^@earendil-works\//, "pi-MIT.txt"],
  [/^onnxruntime-/, "onnxruntime-MIT.txt"],
];

/** Libraries that are not npm packages of their own. `of` names the package whose version the texts belong to. */
const nativeParts = [
  {
    name: "ONNX Runtime native library",
    license: "MIT",
    of: { name: "onnxruntime-node", version: "1.30.0" },
    texts: ["onnxruntime-MIT.txt", "onnxruntime-ThirdPartyNotices.txt"],
  },
  {
    name: "DirectML 1.15.4 (Windows)",
    license: "Microsoft Software License Terms",
    texts: ["DirectML-LICENSE.txt", "DirectML-ThirdPartyNotices.txt"],
  },
  {
    name: "DirectX Shader Compiler 1.8.2502 (Windows)",
    license: "NCSA",
    texts: ["dxc-LICENSE.txt", "dxc-ThirdPartyNotices.txt"],
  },
  { name: "Skia, in @napi-rs/canvas", license: "BSD-3-Clause", texts: ["skia-BSD-3-Clause.txt"] },
  { name: "uv", license: "MIT OR Apache-2.0", texts: ["uv-MIT.txt"] },
  {
    name: "libvips and the libraries built into it, in @img/sharp",
    license: "LGPL-3.0-or-later and others",
    note:
      "libvips is a separate shared library that you may replace with your own build. Its source and build\n" +
      "scripts: https://github.com/lovell/sharp-libvips. The list of its libraries stands with @img/sharp below.",
    texts: ["LGPL-3.0.txt", "GPL-3.0.txt"],
  },
];

/** The files under 02_Tools/delivery/licenses that the notices are made of. */
export const licenseFiles = [
  ...new Set([
    ...knownTexts.map(([, name]) => name),
    ...nativeParts.flatMap((part) => part.texts),
    "Apache-2.0.txt",
    "MIT-template.txt",
    "ISC-template.txt",
  ]),
];

const besideNotices = `Electron and Chromium: LICENSE.electron.txt and LICENSES.chromium.html beside this file.
Embedding models: LICENSE.txt in each folder under resources/models.
Microsoft Visual C++ Runtime (Windows): NOTICE.txt beside its DLLs.`;

/** Every npm package in the installers of this platform, also those bundled into VERA's own code. */
export function thirdPartyComponents(software) {
  const lock = JSON.parse(readFileSync(join(software, "package-lock.json"), "utf8")).packages ?? {};
  const locate = (name, parent) => {
    for (let base = parent; ; base = base.slice(0, Math.max(0, base.lastIndexOf("/")))) {
      const path = `${base ? `${base}/` : ""}node_modules/${name}`;
      if (lock[path]) return path;
      if (!base) return undefined;
    }
  };
  const components = new Map();
  const queue = bundledWorkspaces.map((path) => {
    const manifest = JSON.parse(readFileSync(join(software, path, "package.json"), "utf8"));
    return { path, dependencies: manifest.dependencies ?? {} };
  });
  for (const { path: parent, dependencies } of queue)
    for (const name of Object.keys(dependencies)) {
      if (name.startsWith("@vera/") || notShipped(name)) continue;
      const path = locate(name, parent);
      if (!path) {
        if (lock[parent]?.optionalDependencies?.[name]) continue;
        throw new Error(`${name}, needed by ${parent}, is not in package-lock.json`);
      }
      if (components.has(path)) continue;
      const entry = lock[path];
      const files = packageFiles(join(software, path));
      if (!files && entry.optional) continue;
      components.set(path, {
        name,
        version: String(entry.version ?? ""),
        license: String(entry.license ?? ""),
        path,
        files: files ?? [],
      });
      queue.push({ path, dependencies: { ...entry.dependencies, ...entry.optionalDependencies } });
    }
  return [...components.values()].sort(
    (a, b) => a.name.localeCompare(b.name, "en") || a.version.localeCompare(b.version, "en"),
  );
}

/** Name, version and license of each package once, for the lists that people read. */
export function thirdPartyList(software) {
  const unique = new Map();
  for (const { name, version, license } of thirdPartyComponents(software))
    unique.set(`${name} ${version}`, { name, version, license });
  return [...unique.values()];
}

/** The packages an installer carries that its notices do not name. */
export function missingNotices(software, packages) {
  const named = new Set(thirdPartyComponents(software).map((item) => `${item.name} ${item.version}`));
  return packages
    .filter((item) => !notShipped(item.name))
    .map((item) => `${item.name} ${item.version}`)
    .filter((label) => !named.has(label));
}

/** The license and notice files of a package, without those of packages nested in it. */
function packageFiles(folder) {
  let entries;
  try {
    entries = readdirSync(folder, { recursive: true, withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return undefined;
    throw error;
  }
  return entries
    .filter((item) => item.isFile() && /^(?:licen[cs]e|copying|notice|third[-_ ]?party)/i.test(item.name))
    .filter((item) => !/\.(?:[cm]?[jt]s|json|html)$/i.test(item.name))
    .map((item) => join(item.parentPath, item.name))
    .filter((path) => !path.slice(folder.length).includes("node_modules"))
    .sort();
}

const isLicense = (path) => /[\\/](?:licen[cs]e|copying)[^\\/]*$/i.test(path);

function packageTexts(software, item) {
  const texts = item.files.map((path) => readFileSync(path, "utf8").replaceAll("\r\n", "\n").trim());
  // sharp lists the licenses of the libraries inside libvips only in its README.
  if (item.license.includes("LGPL"))
    texts.push(
      readFileSync(join(software, item.path, "README.md"), "utf8")
        .replaceAll("\r\n", "\n")
        .trim(),
    );
  if (item.files.some(isLicense)) return texts;
  const known = knownTexts.find(([pattern]) => pattern.test(item.name));
  if (known) return [...texts, licenseText(known[1])];
  if (item.license === "Apache-2.0") return [...texts, licenseText("Apache-2.0.txt")];
  if (item.license === "MIT" || item.license === "ISC") {
    const { author } = JSON.parse(readFileSync(join(software, item.path, "package.json"), "utf8"));
    const holder = (typeof author === "string" ? author : author?.name)?.replace(/\s*[<(].*$/, "");
    const copyright = `Copyright (c) ${holder || `the ${item.name} authors`}`;
    return [...texts, licenseText(`${item.license}-template.txt`).replace("<copyright>", copyright)];
  }
  throw new Error(
    `${item.name} ${item.version} (${item.license || "license not declared"}) has no license file; add its official text to 02_Tools/delivery/licenses and to third-party.mjs`,
  );
}

export function thirdPartyNotices(software) {
  const components = thirdPartyComponents(software);
  const covered = new Map();
  const cover = (text, label) => covered.set(text, [...(covered.get(text) ?? []), label]);
  for (const part of nativeParts) {
    const shipped = part.of && components.find((item) => item.name === part.of.name);
    if (shipped && shipped.version !== part.of.version)
      throw new Error(
        `The license texts of ${part.name} are for ${part.of.version}, not ${shipped.version}; update 02_Tools/delivery/licenses and third-party.mjs`,
      );
    for (const text of part.texts) cover(licenseText(text), part.name);
  }
  for (const item of components)
    for (const text of packageTexts(software, item)) cover(text, `${item.name} ${item.version}`);
  const line = "=".repeat(80);
  const texts = [...covered].map(
    ([text, labels]) => `${line}\n${[...new Set(labels)].join("\n")}\n${line}\n\n${text}\n`,
  );
  return [
    "VERA includes these third-party components. Their license texts follow the lists.\n",
    "Native libraries and programs (name, license):\n",
    ...nativeParts.map((part) => `${part.name}  ${part.license}${part.note ? `\n${part.note}` : ""}`),
    `\n${besideNotices}\n`,
    "Packages (name, version, license):\n",
    ...thirdPartyList(software).map((item) =>
      [item.name, item.version, item.license || "see its text"].join("  "),
    ),
    "",
    ...texts,
  ].join("\n");
}
