import { readFileSync } from "node:fs";
import { join } from "node:path";

const bundledWorkspaces = ["src/apps/desktop", "src/apps/cli", "src/libraries/core", "src/libraries/shared"];

export function thirdPartyComponents(software) {
  const lock = JSON.parse(readFileSync(join(software, "package-lock.json"), "utf8")).packages ?? {};
  const components = new Map();
  for (const workspace of bundledWorkspaces) {
    const manifest = JSON.parse(readFileSync(join(software, workspace, "package.json"), "utf8"));
    for (const name of Object.keys(manifest.dependencies ?? {})) {
      if (name.startsWith("@vera/")) continue;
      const entry = lock[`${workspace}/node_modules/${name}`] ?? lock[`node_modules/${name}`] ?? {};
      const version = String(entry.version ?? "");
      components.set(`${name}@${version}`, { name, version, license: String(entry.license ?? "") });
    }
  }
  return [...components.values()].sort(
    (a, b) => a.name.localeCompare(b.name, "en") || a.version.localeCompare(b.version, "en"),
  );
}

export function thirdPartyNotices(software) {
  const lines = thirdPartyComponents(software).map((item) =>
    [item.name, item.version, item.license || "license not declared"].join("  "),
  );
  const piLicense = readFileSync(new URL("../delivery/licenses/pi-tui-MIT.txt", import.meta.url), "utf8");
  return `VERA includes these third-party components (name, version, license):\n\n${lines.join("\n")}\n\n@earendil-works/pi-tui\n${piLicense}`;
}
