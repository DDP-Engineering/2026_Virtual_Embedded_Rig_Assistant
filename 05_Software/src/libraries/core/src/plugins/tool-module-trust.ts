import { randomUUID, verify } from "node:crypto";
import { constants } from "node:fs";
import { mkdir, open, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { CATALOG_LIMITS, type CatalogIndex, catalogIndexSchema } from "@vera/shared";
import type { LoadedPlugin } from "./store.js";

export interface SignedCatalogProof {
  bytes: Uint8Array;
  signature: Uint8Array;
}

export interface ToolModuleTrust {
  root: string;
  bundled?: string;
  publicKey?: string;
}

export function verifyCatalogSignature(
  publicKey: string | undefined,
  bytes: Uint8Array,
  signature: Uint8Array,
): boolean {
  if (!publicKey) return false;
  const text = new TextDecoder().decode(signature).trim();
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(text)) return false;
  try {
    return verify(null, bytes, publicKey, Buffer.from(text, "base64"));
  } catch {
    return false;
  }
}

export async function writeCatalogProof(root: string, hash: string, proof: SignedCatalogProof) {
  const folder = join(root, "module-proofs");
  await mkdir(folder, { recursive: true });
  const stage = join(folder, randomUUID());
  try {
    await writeFile(
      stage,
      Buffer.concat([
        Buffer.from(proof.signature).subarray(0, 1024),
        Buffer.alloc(1024 - proof.signature.length),
        proof.bytes,
      ]),
      { flag: "wx" },
    );
    await rename(stage, join(folder, hash));
  } finally {
    await rm(stage, { force: true });
  }
}

async function readBounded(path: string, max: number): Promise<Uint8Array | undefined> {
  try {
    await using file = await open(
      path,
      constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
    );
    const info = await file.stat();
    if (!info.isFile() || info.size > max) return undefined;
    const bytes = Buffer.alloc(info.size + 1);
    const { bytesRead } = await file.read(bytes);
    return bytesRead === info.size ? bytes.subarray(0, bytesRead) : undefined;
  } catch {
    return undefined;
  }
}

function contains(indexBytes: Uint8Array, { record }: LoadedPlugin): boolean {
  try {
    const index: CatalogIndex = catalogIndexSchema.parse(
      JSON.parse(
        new TextDecoder("utf-8", {
          fatal: true,
        }).decode(indexBytes),
      ),
    );
    return index.plugins.some(
      (entry) =>
        entry.tier === "official" &&
        entry.id === record.id &&
        entry.version === record.version &&
        entry.packageSha256 === record.sha256,
    );
  } catch {
    return false;
  }
}

/** An install record is editable metadata. Authenticate the package against a trusted catalog index. */
export async function trustedToolModule(plugin: LoadedPlugin, trust: ToolModuleTrust): Promise<boolean> {
  const { record } = plugin;
  if (plugin.verify || record.tier !== "official" || record.source.kind !== "catalog") return false;
  if (!/^[0-9a-f]{64}$/.test(record.sha256)) return false;
  if (trust.bundled) {
    const bytes = await readBounded(join(trust.bundled, "index.json"), CATALOG_LIMITS.indexBytes);
    if (bytes && contains(bytes, plugin)) return true;
  }
  if (!trust.publicKey) return false;
  const proof = await readBounded(
    join(trust.root, "module-proofs", record.sha256),
    CATALOG_LIMITS.indexBytes + 1024,
  );
  if (!proof || proof.length <= 1024) return false;
  const bytes = proof.subarray(1024);
  const signature = proof.subarray(0, 1024).filter((byte) => byte !== 0);
  return verifyCatalogSignature(trust.publicKey, bytes, signature) && contains(bytes, plugin);
}
