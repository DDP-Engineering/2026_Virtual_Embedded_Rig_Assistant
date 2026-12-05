import { spawnSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { importSoftware, software, softwareRequire } from "../environment/software.mjs";

// The plugin catalogue: one printable HTML page generated from the plugin manifests, the maintainers'
// catalog.yaml and packs.yaml. Run `npm run docs:plugins` after a plugin change; `--check` fails when
// the committed page no longer matches the manifests.

const plugins = join(software, "plugins");
const docs = fileURLToPath(new URL("../../06_SoftwareDocu/", import.meta.url));
const languages = ["en", "ro", "de", "fr"];

/** Page labels per language; plugin summaries and descriptions come from each manifest's translations. */
const labels = {
  en: {
    title: "VERA plugin catalogue",
    generated: "Generated",
    from: "from the plugin manifests in 05_Software/plugins",
    overview: "Overview",
    plugins: "plugins",
    official: "official",
    community: "community",
    plugin: "Plugin",
    version: "Version",
    maintainer: "Maintainer",
    ecosystem: "Ecosystem",
    platforms: "Platforms",
    requires: "Requires",
    requiredBy: "Required by",
    summary: "Summary",
    packs: "Packs",
    other: "Not in a pack",
    defaultOn: "on by default",
    defaultOff: "off by default",
    programs: "Programs",
    program: "Program",
    install: "Installation",
    versionRange: "version",
    commands: "Command rules",
    settings: "Settings",
    skills: "Skills",
    activities: "Activities",
    keywords: "Keywords",
    license: "License",
    documentation: "Documentation",
    none: "none",
    bundledScript: "bundled Python script",
    pip: "Python package",
    download: "pinned download",
    found: "found on the machine",
    gui: "opens a window",
    contents: "Plugins by name",
  },
  ro: {
    title: "Catalogul de pluginuri VERA",
    generated: "Generat",
    from: "din manifestele pluginurilor din 05_Software/plugins",
    overview: "Prezentare generală",
    plugins: "pluginuri",
    official: "oficial",
    community: "comunitate",
    plugin: "Plugin",
    version: "Versiune",
    maintainer: "Întreținut de",
    ecosystem: "Ecosistem",
    platforms: "Platforme",
    requires: "Necesită",
    requiredBy: "Necesar pentru",
    summary: "Rezumat",
    packs: "Pachete",
    other: "În afara pachetelor",
    defaultOn: "activat implicit",
    defaultOff: "dezactivat implicit",
    programs: "Programe",
    program: "Program",
    install: "Instalare",
    versionRange: "versiune",
    commands: "Reguli de comenzi",
    settings: "Setări",
    skills: "Abilități",
    activities: "Activități",
    keywords: "Cuvinte cheie",
    license: "Licență",
    documentation: "Documentație",
    none: "niciunul",
    bundledScript: "script Python inclus",
    pip: "pachet Python",
    download: "descărcare fixată",
    found: "găsit pe calculator",
    gui: "deschide o fereastră",
    contents: "Pluginuri după nume",
  },
  de: {
    title: "VERA-Plugin-Katalog",
    generated: "Erstellt",
    from: "aus den Plugin-Manifesten in 05_Software/plugins",
    overview: "Übersicht",
    plugins: "Plugins",
    official: "offiziell",
    community: "Community",
    plugin: "Plugin",
    version: "Version",
    maintainer: "Gepflegt von",
    ecosystem: "Ökosystem",
    platforms: "Plattformen",
    requires: "Benötigt",
    requiredBy: "Benötigt von",
    summary: "Zusammenfassung",
    packs: "Pakete",
    other: "In keinem Paket",
    defaultOn: "standardmäßig an",
    defaultOff: "standardmäßig aus",
    programs: "Programme",
    program: "Programm",
    install: "Installation",
    versionRange: "Version",
    commands: "Befehlsregeln",
    settings: "Einstellungen",
    skills: "Skills",
    activities: "Tätigkeiten",
    keywords: "Stichwörter",
    license: "Lizenz",
    documentation: "Dokumentation",
    none: "keine",
    bundledScript: "mitgeliefertes Python-Skript",
    pip: "Python-Paket",
    download: "festgelegter Download",
    found: "auf dem Rechner gefunden",
    gui: "öffnet ein Fenster",
    contents: "Plugins nach Name",
  },
  fr: {
    title: "Catalogue des plugins VERA",
    generated: "Généré",
    from: "à partir des manifestes de plugins dans 05_Software/plugins",
    overview: "Vue d’ensemble",
    plugins: "plugins",
    official: "officiel",
    community: "communauté",
    plugin: "Plugin",
    version: "Version",
    maintainer: "Maintenu par",
    ecosystem: "Écosystème",
    platforms: "Plateformes",
    requires: "Nécessite",
    requiredBy: "Requis par",
    summary: "Résumé",
    packs: "Packs",
    other: "Hors pack",
    defaultOn: "activé par défaut",
    defaultOff: "désactivé par défaut",
    programs: "Programmes",
    program: "Programme",
    install: "Installation",
    versionRange: "version",
    commands: "Règles de commandes",
    settings: "Paramètres",
    skills: "Compétences",
    activities: "Activités",
    keywords: "Mots-clés",
    license: "Licence",
    documentation: "Documentation",
    none: "aucun",
    bundledScript: "script Python fourni",
    pip: "paquet Python",
    download: "téléchargement épinglé",
    found: "trouvé sur la machine",
    gui: "ouvre une fenêtre",
    contents: "Plugins par nom",
  },
};

const risks = ["safe", "device-read", "device-write", "irreversible", "blocked"];

const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );

/** The skill names and descriptions of a plugin, from the front matter of each skills/<name>/SKILL.md. */
async function skillsOf(folder, parse) {
  const root = join(folder, "skills");
  const names = await readdir(root).catch(() => []);
  const skills = [];
  for (const name of names.sort()) {
    const text = await readFile(join(root, name, "SKILL.md"), "utf8").catch(() => null);
    const front = text?.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (front) skills.push({ name, ...(parse(front[1]) ?? {}) });
  }
  return skills;
}

/** Everything the catalogue shows, read from 05_Software/plugins. */
export async function readCatalogue() {
  const { parse } = await importSoftware("yaml");
  const catalog = parse(await readFile(join(plugins, "catalog.yaml"), "utf8"));
  const packs = parse(await readFile(join(plugins, "packs.yaml"), "utf8"));
  const official = new Set(catalog.official ?? []);
  const list = [];
  for (const id of (await readdir(plugins)).sort()) {
    const folder = join(plugins, id);
    if (!(await stat(folder)).isDirectory()) continue;
    const manifest = await readFile(join(folder, "plugin.yaml"), "utf8").catch(() => null);
    if (manifest === null) continue;
    const plugin = parse(manifest);
    list.push({
      ...plugin,
      official: official.has(plugin.id),
      metadata: catalog.metadata?.[plugin.id] ?? {},
      skills: await skillsOf(folder, parse),
      packs: [],
      requiredBy: [],
    });
  }
  const byId = new Map(list.map((plugin) => [plugin.id, plugin]));
  for (const plugin of list)
    for (const dependency of plugin.requires ?? []) byId.get(dependency)?.requiredBy.push(plugin.id);
  for (const pack of packs)
    for (const group of pack.groups ?? [])
      for (const id of group.plugins ?? [])
        byId.get(id)?.packs.push({ pack: pack.name, group: group.name, default: group.default });
  return { list, packs, byId };
}

/** How a program gets onto the machine, in a few words. */
function installation(program, t) {
  const install = program.install ?? {};
  const ways = [];
  if (install.script) ways.push(t.bundledScript);
  if (install.pip) ways.push(`${t.pip} <code>${esc(install.pip)}</code>`);
  if (install.download) ways.push(`${t.download} (${Object.keys(install.download).map(esc).join(", ")})`);
  if (install.find) ways.push(t.found);
  if (program.version?.range) ways.push(`${t.versionRange} <code>${esc(program.version.range)}</code>`);
  if (program.gui) ways.push(t.gui);
  return ways.join("; ") || "–";
}

const text = (plugin, field, language) =>
  (language !== "en" && plugin.translations?.[language]?.[field]) || plugin[field];

const anchor = (id) => `plugin-${id}`;
const links = (ids) =>
  ids?.length ? ids.map((id) => `<a href="#${anchor(id)}">${esc(id)}</a>`).join(", ") : "–";

/** A docs entry: a web address as is, a file of the plugin relative to 06_SoftwareDocu. */
const docLink = (id, url) => {
  const href = /^[a-z]+:/i.test(url) ? url : `../05_Software/plugins/${id}/${url}`;
  return `<li><a href="${esc(href)}">${esc(url)}</a></li>`;
};

function card(plugin, t, language) {
  const ruleCounts = risks
    .map((risk) => [risk, (plugin.rules ?? []).filter((rule) => rule.risk === risk).length])
    .filter(([, count]) => count);
  const programs = Object.entries(plugin.programs ?? {});
  const settings = Object.entries(plugin.settings ?? {});
  const rows = [
    [t.version, `<code>${esc(plugin.version)}</code>`],
    [t.maintainer, plugin.official ? t.official : t.community],
    [t.ecosystem, esc(plugin.ecosystem)],
    [t.platforms, (plugin.platforms ?? []).map(esc).join(", ")],
    [t.requires, links(plugin.requires)],
    [t.requiredBy, links(plugin.requiredBy)],
    [
      t.packs,
      plugin.packs.length
        ? plugin.packs
            .map(
              (p) =>
                `${esc(p.pack)} › ${esc(p.group)} <span class="muted">(${p.default ? t.defaultOn : t.defaultOff})</span>`,
            )
            .join("<br>")
        : t.other,
    ],
    [t.activities, (plugin.metadata.activities ?? []).map(esc).join(", ") || "–"],
    [t.keywords, (plugin.metadata.keywords ?? []).map(esc).join(", ") || "–"],
    [t.license, `<code>${esc(plugin.license)}</code>`],
  ];
  return `<article class="card" id="${anchor(plugin.id)}">
  <header><h3>${esc(plugin.name)}</h3><span class="id">${esc(plugin.id)}</span>${plugin.official ? `<span class="badge official">${t.official}</span>` : `<span class="badge">${t.community}</span>`}</header>
  <p class="description">${esc(text(plugin, "description", language))}</p>
  <table class="facts">${rows.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join("")}</table>
  ${
    programs.length
      ? `<h4>${t.programs}</h4><table class="list"><tr><th>${t.program}</th><th>${t.install}</th></tr>${programs
          .map(
            ([name, program]) =>
              `<tr><td><code>${esc(name)}</code></td><td>${installation(program, t)}</td></tr>`,
          )
          .join("")}</table>`
      : ""
  }
  ${
    ruleCounts.length
      ? `<h4>${t.commands}</h4><p>${ruleCounts.map(([risk, count]) => `<span class="risk ${risk}">${risk} × ${count}</span>`).join(" ")}</p>`
      : ""
  }
  ${
    settings.length
      ? `<h4>${t.settings}</h4><ul>${settings.map(([name, s]) => `<li><code>${esc(name)}</code> <span class="muted">(${esc(s.kind ?? "")})</span> ${esc(s.description ?? "")}</li>`).join("")}</ul>`
      : ""
  }
  ${
    plugin.skills.length
      ? `<h4>${t.skills}</h4><ul>${plugin.skills.map((s) => `<li><code>${esc(s.name)}</code> ${esc(s.description ?? "")}</li>`).join("")}</ul>`
      : ""
  }
  ${
    plugin.docs?.length
      ? `<h4>${t.documentation}</h4><ul class="docs">${plugin.docs.map((url) => docLink(plugin.id, url)).join("")}</ul>`
      : ""
  }
</article>`.replace(/^[ \t]+$/gm, "");
}

const css = `
:root { --primary: #076e68; --fg: #242829; --muted: #565e63; --border: #d8dcda; --soft: #eeeeeb; }
* { box-sizing: border-box; }
body { font: 14px/1.45 "Segoe UI", system-ui, sans-serif; color: var(--fg); margin: 0 auto; max-width: 1100px; padding: 24px; }
h1 { color: var(--primary); margin: 0 0 4px; } h2 { color: var(--primary); border-bottom: 2px solid var(--primary); padding-bottom: 4px; margin-top: 32px; }
h3 { margin: 0; font-size: 18px; } h4 { margin: 14px 0 4px; font-size: 13px; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); }
a { color: var(--primary); } code { font: 12px Consolas, "Cascadia Mono", monospace; background: var(--soft); padding: 0 3px; border-radius: 3px; }
.muted, .meta { color: var(--muted); } .meta { margin: 0 0 16px; }
.stats { display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0; } .stats span { background: var(--soft); border-radius: 6px; padding: 4px 10px; }
table { border-collapse: collapse; width: 100%; } th, td { text-align: left; vertical-align: top; padding: 4px 8px; border-bottom: 1px solid var(--border); }
table.overview th { background: var(--primary); color: #fff; } table.overview td.pack { background: var(--soft); font-weight: 600; }
table.overview thead { display: table-header-group; } table.overview tr { break-inside: avoid; }
.card { border: 1px solid var(--border); border-radius: 10px; padding: 16px 18px; margin: 16px 0; break-inside: avoid; }
.card header { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; margin-bottom: 6px; }
.id { font-family: Consolas, monospace; color: var(--muted); }
.badge { font-size: 11px; border: 1px solid var(--border); border-radius: 999px; padding: 1px 8px; } .badge.official { background: var(--primary); color: #fff; border-color: var(--primary); }
.facts th { width: 150px; color: var(--muted); font-weight: 600; } .list th { color: var(--muted); }
.risk { display: inline-block; font-size: 12px; border-radius: 4px; padding: 1px 6px; margin: 2px 2px 2px 0; border: 1px solid var(--border); }
.risk.safe { background: #e3f1ec; } .risk.device-read { background: #e6eef8; } .risk.device-write { background: #fbefd9; }
.risk.irreversible { background: #f8dcdc; } .risk.blocked { background: #e4e4e4; text-decoration: line-through; }
ul { margin: 4px 0; padding-left: 20px; } .docs { word-break: break-all; }
.nowrap, table.overview td:nth-child(2), table.overview td:nth-child(5) { white-space: nowrap; }
.contents { columns: 3; font-size: 13px; } .contents a { text-decoration: none; }
@page { size: A4; margin: 14mm 12mm; }
@media print {
  body { max-width: none; padding: 0; font-size: 11px; } h2 { break-after: avoid; } .card { padding: 10px 12px; margin: 10px 0; }
  .cards h2 { break-before: page; } a { color: var(--fg); text-decoration: none; } .facts th { width: 120px; }
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}`;

/** The complete page in one language. `generated` is the date line, left out of the --check comparison. */
export function renderCatalogue({ list, packs, byId }, language = "en", generated = new Date()) {
  const t = labels[language];
  const sorted = [...list].sort((a, b) => a.name.localeCompare(b.name));
  const ecosystems = Object.entries(Object.groupBy(list, (p) => p.ecosystem))
    .map(([ecosystem, members]) => [ecosystem, members.length])
    .sort(([a], [b]) => a.localeCompare(b));
  const row = (p) =>
    `<tr><td><a href="#${anchor(p.id)}">${esc(p.name)}</a><br><span class="muted">${esc(p.id)}</span></td><td><code>${esc(p.version)}</code></td><td>${p.official ? t.official : t.community}</td><td>${esc(p.ecosystem)}</td><td>${(p.platforms ?? []).map(esc).join("<br>")}</td><td>${links(p.requires)}</td><td>${esc(text(p, "summary", language))}</td></tr>`;
  const groups = packs.map((pack) => ({
    name: pack.name,
    ids: [...new Set((pack.groups ?? []).flatMap((g) => g.plugins ?? []))].filter((id) => byId.has(id)),
  }));
  const packed = new Set(groups.flatMap((g) => g.ids));
  const rest = list.filter((p) => !packed.has(p.id)).map((p) => p.id);
  if (rest.length) groups.push({ name: t.other, ids: rest });
  const official = list.filter((p) => p.official).length;
  return `<!doctype html>
<html lang="${language}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${t.title}</title><style>${css}</style></head>
<body>
<h1>${t.title}</h1>
<p class="meta" data-generated>${t.generated} ${localDate(generated)} ${t.from}</p>
<div class="stats"><span><b>${list.length}</b> ${t.plugins}</span><span><b>${official}</b> ${t.official}</span><span><b>${list.length - official}</b> ${t.community}</span>${ecosystems.map(([e, n]) => `<span>${esc(e)}: <b>${n}</b></span>`).join("")}</div>
<h2>${t.overview}</h2>
<table class="overview"><thead><tr><th>${t.plugin}</th><th>${t.version}</th><th>${t.maintainer}</th><th>${t.ecosystem}</th><th>${t.platforms}</th><th>${t.requires}</th><th>${t.summary}</th></tr></thead>
<tbody>${groups.map((g) => `<tr><td class="pack" colspan="7">${esc(g.name)}</td></tr>${g.ids.map((id) => row(byId.get(id))).join("")}`).join("\n")}</tbody></table>
<h2>${t.contents}</h2>
<div class="contents">${sorted.map((p) => `<div><a href="#${anchor(p.id)}">${esc(p.name)}</a> <span class="muted">${esc(p.version)}</span></div>`).join("")}</div>
<section class="cards">
<h2>${t.plugins[0].toUpperCase()}${t.plugins.slice(1)}</h2>
${sorted.map((p) => card(p, t, language)).join("\n")}
</section>
</body>
</html>
`;
}

/** YYYY-MM-DD in local time. */
const localDate = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const withoutDate = (html) => html.replace(/<p class="meta" data-generated>.*<\/p>/, "");

/** Prints the HTML page to an A4 PDF with the Electron that npm installs for VERA. */
async function printPdf(htmlPath, pdfPath) {
  const folder = await mkdtemp(join(tmpdir(), "vera-plugin-catalogue-"));
  try {
    const main = join(folder, "main.cjs");
    await writeFile(
      main,
      `const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false });
  await win.loadURL(${JSON.stringify(pathToFileURL(htmlPath).href)});
  const pdf = await win.webContents.printToPDF({ pageSize: "A4", printBackground: true, margins: { marginType: "default" } });
  fs.writeFileSync(${JSON.stringify(pdfPath)}, pdf);
  app.quit();
});`,
    );
    const result = spawnSync(softwareRequire("electron"), [main], { stdio: "inherit" });
    if (result.status !== 0) throw Error(`Electron could not print the PDF (exit ${result.status})`);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

export async function main(args) {
  const { values } = parseArgs({
    args,
    options: {
      lang: { type: "string", default: "en" },
      pdf: { type: "boolean", default: false },
      check: { type: "boolean", default: false },
      output: { type: "string" },
    },
  });
  if (!languages.includes(values.lang)) throw Error(`--lang must be one of ${languages.join(", ")}`);
  const target = resolve(
    values.output ??
      join(docs, values.lang === "en" ? "plugin-catalogue.html" : `plugin-catalogue.${values.lang}.html`),
  );
  const html = renderCatalogue(await readCatalogue(), values.lang);
  if (values.check) {
    const current = await readFile(target, "utf8").catch(() => "");
    if (withoutDate(current) === withoutDate(html)) return 0;
    console.error(`${target} is out of date; run: npm run docs:plugins`);
    return 1;
  }
  await writeFile(target, html);
  console.log(target);
  if (values.pdf) {
    const pdf = target.replace(/\.html$/i, ".pdf");
    await printPdf(target, pdf);
    console.log(pdf);
  }
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = await main(process.argv.slice(2));
