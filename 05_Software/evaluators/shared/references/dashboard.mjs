import { escapeHtml as esc } from "../report-html.mjs";
import { keyOf } from "./catalog.mjs";

// Percentage bands flag measurements for review. They are not release gates.
function band(family, key) {
  if (!["tui", "performance"].includes(family)) return;
  if (/ready|streamMs|-gap-|callGapMs/.test(key)) return [10, 20];
  if (/peak/i.test(key)) return [15, 25];
  if (/typing|key/i.test(key)) return [15, 30];
  if (/open-|firstScreenMs/.test(key)) return [15, 30];
}

export function change(row, base, key) {
  if (!base) return { text: "—" };
  if (row.compatibility !== base.compatibility) return { text: "Incompatible" };
  const now = row.metrics[key],
    before = base.metrics[key];
  if (before === undefined) return { text: "No metric" };
  const delta = now - before;
  if (!delta) return { text: "=" };
  const percent = before === 0 ? null : (100 * delta) / before;
  const text =
    percent === null
      ? `${(delta > 0 ? "+" : "") + Number(delta.toPrecision(4))} absolute`
      : `${(percent > 0 ? "+" : "") + percent.toFixed(1)}%`;
  const limits = band(row.family, key);
  const flag = limits && percent >= limits[1] ? "Review" : limits && percent >= limits[0] ? "Watch" : "";
  return { text, flag };
}

export function compare(releases, candidate) {
  const history = candidate ? releases : releases.slice(0, -1);
  const latest = candidate ?? releases.at(-1);
  if (!latest) throw Error("No baseline or selected measurements");
  const index = (rows) => new Map(rows.map((row) => [keyOf(row), row]));
  const current = index(latest.rows);
  const past = history.map((r) => ({ ...r, rows: index(r.rows) }));
  const keys = new Set([...current.keys(), ...past.flatMap((r) => [...r.rows.keys()])]);
  const series = [...keys].sort().map((key) => {
    const row = current.get(key);
    const refs = past.filter((r) => r.rows.has(key));
    const first = refs[0],
      last = refs.at(-1);
    const metrics = Object.entries(row?.metrics ?? {}).map(([name, value]) => ({
      name,
      value,
      original: change(row, first?.rows.get(key), name),
      previous: change(row, last?.rows.get(key), name),
    }));
    return {
      key,
      status: row?.status ?? "missing",
      original: first?.version,
      previous: last?.version,
      metrics,
    };
  });
  return { version: latest.version, series };
}

export function dashboard({ version, series }) {
  const count = (test) => series.filter(test).length;
  const flagged = (s) => s.metrics.some((m) => m.previous.flag || m.original.flag);
  const cell = ({ text, flag }) => `<td class="${flag || ""}">${esc(text)} ${flag || ""}</td>`;
  const groups = series
    .map((s) => {
      const rows = s.metrics
        .map(
          (m) =>
            `<tr><th>${esc(m.name)}</th><td>${Number(m.value.toPrecision(5))}</td>${cell(m.previous)}${cell(m.original)}</tr>`,
        )
        .join("");
      const warning = flagged(s) ? " · Check timing or memory" : "";
      const incompatible = s.metrics.some((m) => [m.previous.text, m.original.text].includes("Incompatible"))
        ? " · Incompatible"
        : "";
      return (
        '<details><summary><strong class="' +
        s.status +
        '">' +
        s.status +
        "</strong> " +
        esc(s.key) +
        warning +
        incompatible +
        "</summary>" +
        (rows
          ? `<table><thead><tr><th>Metric</th><th>Value</th><th>vs previous ${esc(s.previous ?? "—")}</th><th>vs original ${esc(s.original ?? "—")}</th></tr></thead><tbody>${rows}</tbody></table>`
          : "No candidate measurement.") +
        "</details>"
      );
    })
    .join("");
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>VERA · Evaluation history</title><style>
body{font:16px/1.5 system-ui;color:#162d38;background:#f4f7f8;max-width:1080px;margin:3rem auto;padding:0 1rem}
header{background:#123343;color:white;padding:1.6rem;border-radius:12px}h1{font-size:1.7rem;margin:0 0 .6rem}
details{background:white;border:1px solid #dfe7ea;border-radius:8px;margin:.45rem 0;padding:.85rem;overflow:auto}
summary{cursor:pointer;overflow-wrap:anywhere}strong{display:inline-block;min-width:7rem;color:#315b78}
.passed{color:#10694c}.Review,.failed{color:#a72432}.Watch,.missing{color:#935100}
table{width:100%;margin-top:1rem;font-variant-numeric:tabular-nums}td,th{padding:.35rem;text-align:right;border-top:1px solid #dee5ea}th:first-child{text-align:left}
</style><header>VERA / EVALUATIONS<h1>${esc(version)}</h1>${series.length} series · ${count((s) => s.status === "failed")} below threshold · ${count((s) => s.status === "missing")} missing · ${count(flagged)} timing or memory flags</header>
<p>Missing counts previously recorded series absent from this selection. Unmeasured scenarios outside the history are excluded.</p>
<p>Expand a series for values and relative changes. Ratios range from 0 to 1. Positive changes indicate increases. Watch and Review are provisional. A dash means no earlier reference.</p>${groups}</html>`;
}
