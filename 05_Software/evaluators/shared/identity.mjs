import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { release } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const software = fileURLToPath(new URL("../../", import.meta.url));

export const sha256 = (data) => createHash("sha256").update(data).digest("hex");

export async function harnessHash(folders) {
  const parts = [];
  for (const folder of folders) {
    const names = (await readdir(folder)).filter((name) => name.endsWith(".mjs")).sort();
    for (const name of names)
      parts.push([`${basename(folder)}/${name}`, sha256(await readFile(join(folder, name)))]);
  }
  return sha256(JSON.stringify(parts));
}

export function gitState(cwd = software) {
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  try {
    return { commit: git("rev-parse", "HEAD"), dirty: git("status", "--porcelain").length > 0 };
  } catch {
    return { commit: null, dirty: null };
  }
}

const slug = (text) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "run";

export function platformName(platform = process.platform, kernel = release()) {
  if (platform === "win32") return "windows";
  if (platform === "darwin") return "macos";
  if (platform === "linux") return /microsoft/i.test(kernel) ? "wsl2" : "linux";
  return slug(platform);
}

export function runId(subject, now = new Date(), platform = platformName()) {
  const p = (n) => String(n).padStart(2, "0");
  const date = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
  const time = `${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
  const parts = (Array.isArray(subject) ? subject : [subject]).filter(Boolean).map(slug);
  return [date, time, platform, ...(parts.length ? parts : ["run"])].join("_");
}

export const defaultRunPath = (family, subject) =>
  join(software, "evaluation-outputs", family, runId(subject), "run.json");

export const reportPathFor = (runPath) =>
  basename(runPath) === "run.json"
    ? join(dirname(runPath), "report.html")
    : `${runPath.replace(/\.json$/i, "")}.html`;
