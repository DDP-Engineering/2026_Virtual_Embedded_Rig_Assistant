import { realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { SessionService } from "@vera/core";
import { veraError } from "@vera/shared";

export async function revealArtifact(
  service: SessionService,
  id: string,
  show: (path: string) => void,
): Promise<Record<string, never>> {
  const { path } = await service.verifiedArtifact(id);
  show(path);
  return {};
}
export function exportDestination(root: string, path: string): string {
  if (!isAbsolute(path)) throw veraError("INVALID");
  let existing = resolve(path);
  const suffix: string[] = [];
  while (true) {
    try {
      existing = realpathSync(existing);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      const parent = dirname(existing);
      if (parent === existing) throw error;
      suffix.unshift(relative(parent, existing));
      existing = parent;
    }
  }
  const target = join(existing, ...suffix),
    runtime = join(realpathSync(root), ".vera");
  const key = (p: string) => (process.platform === "win32" ? p.toLowerCase() : p);
  const inside = relative(key(runtime), key(target));
  if (inside === "" || (inside !== ".." && !inside.startsWith(`..${sep}`) && !isAbsolute(inside)))
    throw veraError("DENIED");
  return target;
}
/** The verified artifact name a save dialog offers. */
export async function exportName(service: SessionService, id: string): Promise<string> {
  const {
    artifact: { name },
  } = await service.verifiedArtifact(id);
  return name;
}
export async function exportArtifact(
  service: SessionService,
  id: string,
  options: {
    root: string;
    choose(name: string): Promise<string | null>;
    write(path: string, content: string): Promise<void>;
  },
): Promise<{ exported: boolean }> {
  const path = await options.choose(await exportName(service, id));
  if (path === null) return { exported: false };
  const { artifact } = await service.verifiedArtifact(id);
  await options.write(exportDestination(options.root, path), artifact.content);
  return { exported: true };
}
