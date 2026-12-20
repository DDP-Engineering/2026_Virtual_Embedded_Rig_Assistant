import { stripVTControlCharacters } from "node:util";
import { matchesKey, truncateToWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import {
  credentialReferenceSchema,
  partsSupplierIdSchema,
  partsSupplierIds,
  partsSuppliers,
  pluginIdSchema,
  pluginPathRequestSchema,
  type SetupSource,
  type TerminalCall,
  type TerminalPluginConfig,
  type TerminalPluginReview,
  type TerminalSetupRequest,
  terminalCatalogSchema,
  terminalPluginConfigSchema,
  terminalPluginResultSchema,
  terminalPluginReviewSchema,
} from "@vera/shared";
import type { ControlCopy } from "./terminal-control-copy.js";
import { pluginFailureText } from "./terminal-plugin-copy.js";
import type { TerminalPanel } from "./terminal-settings.js";

type Call = (request: TerminalCall) => Promise<unknown>;
type Input = "path" | "catalog" | "review" | "config" | "ref" | "username" | "secret" | "error";

const clean = (v: string) => stripVTControlCharacters(v).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ");

function reviewFields(line: string): string[] {
  const start = line.indexOf("{");
  if (start < 0) return [line];
  try {
    const fields = JSON.stringify(JSON.parse(line.slice(start)), null, 2).split("\n");
    const name = line.slice(0, start).trim();
    return name ? ["  ◆ " + name, ...fields.map((row) => "    " + row)] : fields;
  } catch {
    return [line];
  }
}

/** The panel owns credential entry. No value passes through the chat editor or command history. */
export async function openPluginSetup(
  call: Call,
  copy: ControlCopy,
  argument: string,
): Promise<TerminalPanel> {
  const request = (request: TerminalSetupRequest) => call({ op: "pluginSetup", request });
  const c = copy.setup,
    s = copy.settings,
    cap = copy.capability;
  const action = argument.split(/\s+/)[0] ?? "";
  const readonly = action === "review";
  const target = argument.slice(action.length).trim();
  let source: SetupSource = action === "trust" || action === "provision" ? action : "local";
  let phase: Input = "path",
    value = "",
    ref = "",
    username = "",
    message = "",
    working = false,
    closed = false,
    result: string | undefined;
  let review: TerminalPluginReview | undefined, config: TerminalPluginConfig | undefined;
  let index = 0,
    offset = 0,
    last = 0;
  let catalog: string[] = [];
  const items = () => catalog.filter((id) => id.includes(value.toLowerCase()));
  const selected = () => config?.states[index];
  const entry = () => config?.settings[selected()?.name ?? ""];
  const operation = () =>
    readonly ? c.review : source === "trust" ? c.trust : source === "provision" ? c.provision : c.install;
  function reset(next: Input) {
    phase = next;
    value = "";
    message = "";
    offset = 0;
    if (next === "config" || next === "error") {
      username = "";
      ref = "";
    }
  }
  async function run(fn: () => Promise<void>) {
    working = true;
    try {
      await fn();
    } catch (err) {
      reset("error");
      message = pluginFailureText(c, err);
    } finally {
      working = false;
    }
  }
  async function load(name: string) {
    if (
      !(
        source === "local"
          ? pluginPathRequestSchema.safeParse({ path: name })
          : pluginIdSchema.safeParse(name)
      ).success
    ) {
      message = copy.invalid;
      return;
    }
    review = terminalPluginReviewSchema.parse(await request({ action: "review", source, target: name }));
    reset("review");
  }
  async function initialize() {
    if (action === "configure") {
      if (!pluginIdSchema.safeParse(target).success) {
        reset("error");
        message = copy.invalid;
        return;
      }
      config = terminalPluginConfigSchema.parse(await request({ action: "parameters", id: target }));
      reset("config");
    } else if (source === "local" && (target === "catalog" || target.startsWith("catalog "))) {
      source = "catalog";
      if (target === "catalog") {
        catalog = terminalCatalogSchema.parse(await request({ action: "catalog" }));
        reset("catalog");
      } else await load(target.slice(8).trim());
    } else if (target) await load(target);
    else if (source !== "local") {
      reset("error");
      message = copy.invalid;
    }
  }
  await run(initialize);
  function reviewLines(r: TerminalPluginReview) {
    const dest = source === "trust" ? s.workbench : source === "provision" ? cap.programs : s.profile;
    return [
      r.id + "  " + r.version + (r.tier ? "  ·  " + r.tier : ""),
      cap.origin + "  →  " + r.source,
      c.target + "  →  " + dest + (r.installed ? "  ·  " + c.replace + " " + r.installed : ""),
      s.workbench + "  →  " + r.workbench + "  ·  " + (r.enabled ? cap.enabled : cap.disabled),
      c.impact,
      "SHA-256  " + r.sha256,
      ...r.issues.map((issue) => (issue === "id" ? c.mismatch + "  ·  " + r.id : issue)),
      "── " + cap.programs + " ──" + (r.programs.length ? "" : "  " + copy.empty),
      ...r.programs.flatMap(reviewFields),
      ...(r.rules?.length ? ["── " + c.rules + " ──", ...r.rules.flatMap(reviewFields)] : []),
    ]
      .map(clean)
      .join("\n");
  }
  function render(width = 80) {
    const out = [copy.plugins + "  ·  " + (config ? c.configure : operation())];
    const clip = (v: string) => truncateToWidth(clean(v), Math.max(1, width));
    if (phase === "review" && review) {
      const rows = wrapTextWithAnsi(reviewLines(review), Math.max(1, width));
      last = Math.max(0, rows.length - 11);
      offset = Math.min(last, offset);
      out.push(...rows.slice(offset, offset + 11));
      if (last) out.push("↑/↓  " + (offset + 1) + "/" + rows.length);
      if (review.token && !readonly) out.push(c.warning, c.confirm + "  › " + value + "▏");
      else if (!review.token) out.push(cap.invalid);
    } else if (phase === "path") out.push(c.local, c.path + "  › " + value + "▏");
    else if (phase === "catalog") {
      out.push(cap.catalog + "  ·  " + s.filter + "  " + value + "▏");
      const list = items(),
        start = Math.max(0, index - 3);
      if (!list.length) out.push(s.noResults);
      for (const [i, item] of list.slice(start, start + 7).entries())
        out.push((i + start === index ? "› " : "  ") + item);
    } else if (config && phase !== "error") {
      const item = selected(),
        setting = entry();
      out.push(config.id + "  ·  " + s.workbench);
      if (!item || !setting) out.push(copy.empty);
      else {
        if (phase === "config") {
          const start = Math.max(0, index - 3);
          for (const [i, row] of config.states.slice(start, start + 6).entries())
            out.push(clip((start + i === index ? "› " : "  ") + row.name + "  ·  " + c[row.state]));
          out.push(clip(setting.description));
          if (setting.kind === "workbench-file")
            out.push(
              clip(setting.path),
              ...(item.paths ?? []).slice(0, 3).map(clip),
              clip(item.problem ?? ""),
            );
          if (setting.kind === "value") out.push(clip(setting.value));
        }
        if (setting.kind === "secret") {
          out.push(
            s.profile + "  ·  " + setting.scope + "  ·  " + (config.secure ? c.secure : c.unprotected),
          );
          if (item.refs?.length) out.push(clip(item.refs.join(", ")));
          const parts = setting.scope === "parts";
          if (phase === "ref" && parts) out.push(partsSupplierIds.join(", "));
          if (phase === "ref") out.push((parts ? c.supplier : c.ref) + "  › " + value + "▏");
          if (phase === "username" || phase === "secret") {
            const name =
              phase === "secret"
                ? c.secret
                : parts
                  ? "ID"
                  : c.user + (setting.scope === "mqtt" ? " (" + c.optional + ")" : "");
            out.push((item.refs?.includes(ref) ? c.replace + "  " : "") + ref);
            out.push(name + "  ·  " + c.hidden + "  › " + (value ? "••••" : "") + "▏");
          }
        }
      }
    }
    if (message) out.push(message);
    const allow =
      phase === "review"
        ? review?.token && !readonly
        : phase === "config"
          ? entry()?.kind === "secret"
          : phase !== "error";
    out.push(
      working
        ? "…"
        : [
            phase === "config" || phase === "catalog" ? "↑/↓" : "",
            allow ? "Enter " + (phase === "secret" ? s.save : phase === "config" ? s.edit : s.confirm) : "",
            "Esc " + s.back,
          ]
            .filter(Boolean)
            .join("  ·  "),
    );
    return out.join("\n");
  }
  function confirm() {
    const token = review?.token;
    if (!token || readonly) return;
    if (value !== c.yes) {
      value = "";
      message = c.confirm;
      return;
    }
    return run(async () => {
      const saved = terminalPluginResultSchema.parse(await request({ action: "apply", token }));
      const lines = [copy.plugins + "  ·  " + operation() + "  ·  " + saved.id + "  ·  " + s.saved];
      for (const p of saved.programs ?? [])
        lines.push(
          [p.name, c[p.state], ...(p.state === "ready" ? [p.version] : [p.hint, p.problem, p.link])]
            .filter(Boolean)
            .join("  ·  "),
        );
      result = lines.map(clean).join("\n");
      closed = true;
    });
  }
  function configure() {
    const current = config,
      setting = entry(),
      name = selected()?.name;
    if (!current || !name || setting?.kind !== "secret") return;
    const scope = setting.scope;
    if (phase === "config") return reset("ref");
    if (phase === "ref") {
      ref = value;
      const supplier = partsSupplierIdSchema.safeParse(ref);
      if (scope === "parts" ? !supplier.success : !credentialReferenceSchema.safeParse(ref).success) {
        message = copy.invalid;
        return;
      }
      reset(
        scope === "mqtt" ||
          scope === "codesys" ||
          (scope === "parts" && supplier.success && partsSuppliers[supplier.data].pair)
          ? "username"
          : "secret",
      );
    } else if (phase === "username") {
      if (!value && scope !== "mqtt") {
        message = copy.invalid;
        return;
      }
      username = value;
      reset("secret");
    } else if (phase === "secret" && value) {
      const secret = value;
      value = "";
      return run(async () => {
        config = terminalPluginConfigSchema.parse(
          await request({
            action: "credential",
            id: current.id,
            sha256: current.sha256,
            name,
            scope,
            ref,
            ...(username ? { username } : {}),
            secret,
          }),
        );
        reset("config");
        message = s.saved;
      });
    }
  }
  function input(data: string): ReturnType<TerminalPanel["input"]> {
    if (working || closed) return;
    if (matchesKey(data, "escape")) {
      if (phase === "secret" || phase === "username" || phase === "ref") {
        reset("config");
        return;
      }
      return "close";
    }
    if (phase === "error") return;
    message = "";
    const direction = matchesKey(data, "down") ? 1 : matchesKey(data, "up") ? -1 : 0;
    if (direction) {
      if (phase === "review") offset = Math.max(0, Math.min(last, offset + direction));
      if (phase === "catalog" || phase === "config") {
        const n = phase === "catalog" ? items().length : (config?.states.length ?? 0);
        if (n) index = (index + n + direction) % n;
      }
    } else if (matchesKey(data, "enter")) {
      if (phase === "review") return confirm();
      if (phase === "path") return run(() => load(value.trim()));
      if (phase === "catalog") {
        const id = items()[index];
        if (id) return run(() => load(id));
        return;
      }
      return configure();
    } else if (phase !== "config") {
      const chars = data.startsWith("\x1b[200~") && data.endsWith("\x1b[201~") ? data.slice(6, -6) : data;
      if (matchesKey(data, "backspace")) value = Array.from(value).slice(0, -1).join("");
      else if (phase === "review") {
        if (data.length === 1 && /^[a-z]$/i.test(data)) value = (value + data).slice(0, 16);
      } else if (!/\p{Cc}/u.test(chars) && value.length + chars.length <= 4096) value += chars;
      if (phase === "catalog") index = 0;
    }
  }
  return {
    input,
    render,
    get closed() {
      return closed;
    },
    get result() {
      return result;
    },
  };
}
