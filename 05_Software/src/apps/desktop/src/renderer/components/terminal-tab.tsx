import {
  type TerminalRevision,
  type TerminalSummary,
  terminalInputTooLong,
  typographyDefaults,
  veraError,
} from "@vera/shared";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import { Plus, X } from "lucide-react";
import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { api } from "../api/index.js";
import { appAdvancedValue, useAppAdvanced } from "../hooks/app-advanced.js";
import { terminalDocument } from "../lib/terminal-document.js";
import { ErrorMessage } from "./error-message.js";
import { TerminalNavigation } from "./terminal-navigation.js";
import "@xterm/xterm/css/xterm.css";

// Claim a newly opened command terminal's live-output handoff once, not on panel replay.
const grayscaleAnsi = Array.from({ length: 240 }, (_, index) => {
  const levels = [0, 95, 135, 175, 215, 255];
  const gray =
    index < 216
      ? Math.round(
          (levels[Math.floor(index / 36)] ?? 0) * 0.2126 +
            (levels[Math.floor(index / 6) % 6] ?? 0) * 0.7152 +
            (levels[index % 6] ?? 0) * 0.0722,
        )
      : 8 + (index - 216) * 10;
  return `#${gray.toString(16).padStart(2, "0").repeat(3)}`;
});

const openedCommandTargets = new WeakSet<object>();
const inputTooLongError = { ...veraError("INVALID"), messageKey: "terminal.inputTooLong" };

function TerminalSurface({
  workbenchId,
  terminal,
  failure,
  transient,
  recovered,
  freshTerminals,
  closingTerminal,
  focusRequest,
}: {
  workbenchId: string;
  terminal: TerminalSummary;
  failure: Dispatch<SetStateAction<unknown>>;
  /** A failure of polling, input or resize, cleared by `recovered` once the terminal answers again. */
  transient: (error: unknown) => void;
  recovered: () => void;
  freshTerminals: Set<string>;
  closingTerminal: RefObject<string | undefined>;
  /** The terminal the user just created or selected; only that one takes keyboard focus as it opens. */
  focusRequest: RefObject<string | undefined>;
}) {
  const { t } = useTranslation();
  const container = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!container.current) return;
    let live = true;
    const available = () => live && closingTerminal.current !== terminal.id;
    let previous = "";
    let start = 0;
    let revision: TerminalRevision | undefined;
    let initial = true;
    let timer: ReturnType<typeof setTimeout>;
    const element = container.current;
    const root = element.ownerDocument.documentElement;
    const fontSize = () => {
      const value = Number.parseFloat(getComputedStyle(root).getPropertyValue("--code-font-size"));
      return Number.isFinite(value) && value > 0 ? value : typographyDefaults.codeFontSize;
    };
    const lightAnsi = {
      black: "#23392b",
      red: "#8d332b",
      green: "#305b40",
      yellow: "#754d11",
      blue: "#254d81",
      magenta: "#683b75",
      cyan: "#22615c",
      white: "#515955",
      brightBlack: "#505853",
      brightRed: "#9c382e",
      brightGreen: "#33664a",
      brightYellow: "#80550c",
      brightBlue: "#295993",
      brightMagenta: "#784086",
      brightCyan: "#26685e",
      brightWhite: "#35443b",
    };
    const palettes = {
      "soft-crt": {
        background: "#09100c",
        foreground: "#c6e8cd",
        cursor: "#9af4ae",
        cursorAccent: "#09100c",
        selectionBackground: "#3d5d49",
        red: "#ffaaa4",
        green: "#9af4ae",
        yellow: "#f6d084",
      },
      "ivory-terminal": {
        ...lightAnsi,
        background: "#fcf8ed",
        foreground: "#23392b",
        cursor: "#305b40",
        cursorAccent: "#fcf8ed",
        selectionBackground: "#e1e3cc",
      },
      "sage-terminal": {
        ...lightAnsi,
        background: "#f6faf4",
        foreground: "#203c2e",
        cursor: "#285d46",
        cursorAccent: "#f6faf4",
        selectionBackground: "#d3e4d7",
      },
      "dos-classic": {
        background: "#0b137c",
        foreground: "#ffef91",
        cursor: "#ffef91",
        cursorAccent: "#0b137c",
        selectionBackground: "#303bc1",
        selectionForeground: "#ffef91",
        red: "#ffafba",
        green: "#9de49a",
        yellow: "#ffe28a",
        blue: "#a5baff",
        cyan: "#9af9ff",
      },
      "cobalt-89": {
        background: "#0d1e56",
        foreground: "#ffe28a",
        cursor: "#ffe28a",
        cursorAccent: "#0d1e56",
        selectionBackground: "#2a449b",
        selectionForeground: "#ffe28a",
        red: "#ffafba",
        green: "#9de49a",
        yellow: "#ffe28a",
        blue: "#a5baff",
        cyan: "#8de7f2",
      },
      "program-desk-92": {
        background: "#161616",
        foreground: "#efeded",
        cursor: "#efeded",
        cursorAccent: "#161616",
        selectionBackground: "#383838",
        selectionForeground: "#efeded",
        red: "#ffafba",
        green: "#9de49a",
        yellow: "#ffe28a",
        blue: "#a5baff",
        cyan: "#a9d8fa",
      },
      "field-console": {
        background: "#0a140c",
        foreground: "#a4ff82",
        cursor: "#a4ff82",
        cursorAccent: "#0a140c",
        selectionBackground: "#344c2e",
        red: "#ffaea1",
        green: "#a4ff82",
        yellow: "#ffd18a",
        blue: "#9abaff",
        cyan: "#98dfd4",
      },
      "silverline-light": {
        extendedAnsi: grayscaleAnsi,
        background: "#dcdcdc",
        foreground: "#171717",
        cursor: "#171717",
        cursorAccent: "#dcdcdc",
        selectionBackground: "#cccccc",
        selectionForeground: "#171717",
        black: "#111111",
        red: "#414141",
        green: "#313131",
        yellow: "#454545",
        blue: "#363636",
        magenta: "#3d3d3d",
        cyan: "#2b2b2b",
        white: "#484848",
        brightBlack: "#484848",
        brightRed: "#292929",
        brightGreen: "#202020",
        brightYellow: "#343434",
        brightBlue: "#242424",
        brightMagenta: "#2e2e2e",
        brightCyan: "#191919",
        brightWhite: "#101010",
      },
      "silverline-dark": {
        extendedAnsi: grayscaleAnsi,
        background: "#111111",
        foreground: "#f1f1f1",
        cursor: "#f1f1f1",
        cursorAccent: "#111111",
        selectionBackground: "#383838",
        selectionForeground: "#f1f1f1",
        black: "#777777",
        red: "#bdbdbd",
        green: "#dddddd",
        yellow: "#eeeeee",
        blue: "#b9b9b9",
        magenta: "#c9c9c9",
        cyan: "#d5d5d5",
        white: "#eeeeee",
        brightBlack: "#909090",
        brightRed: "#d0d0d0",
        brightGreen: "#eeeeee",
        brightYellow: "#ffffff",
        brightBlue: "#cccccc",
        brightMagenta: "#dddddd",
        brightCyan: "#ededed",
        brightWhite: "#ffffff",
      },
      glacier: {
        ...lightAnsi,
        background: "#e6f1ef",
        foreground: "#123d3a",
        cursor: "#006a62",
        cursorAccent: "#e6f1ef",
        selectionBackground: "#c2e0d9",
      },
      "night-orbit": {
        background: "#0c101c",
        foreground: "#b5ebd6",
        cursor: "#c4b5fd",
        cursorAccent: "#0c101c",
        selectionBackground: "#353054",
        black: "#858eab",
        brightBlack: "#a2acc8",
        red: "#ffafb9",
        green: "#b5ebd6",
        yellow: "#f4d28a",
        blue: "#a4bbff",
        magenta: "#c4b5fd",
        cyan: "#9bdfec",
      },
    };
    const fallback = {};
    const palette = () => {
      const theme = root.dataset.theme;
      return theme && Object.hasOwn(palettes, theme) ? palettes[theme as keyof typeof palettes] : fallback;
    };
    let theme = palette();
    const styles = terminalDocument(element.ownerDocument);
    const term = new Terminal({
      cursorBlink: true,
      theme,
      disableStdin: true,
      // Read as the view opens; an open view keeps its scrollback (REQ-UX-996ae06e).
      scrollback: appAdvancedValue("terminalScrollback"),
      allowProposedApi: false,
      fontFamily: "Consolas, monospace",
      fontSize: fontSize(),
      screenReaderMode: true,
      documentOverride: styles.document,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    styles.open(() => term.open(element));
    let rejectedInput = false;
    const input = term.onData((data) => {
      if (!available()) return;
      if (terminalInputTooLong(data)) {
        rejectedInput = true;
        failure(inputTooLongError);
        return;
      }
      if (rejectedInput) {
        rejectedInput = false;
        failure((current: unknown) => (current === inputTooLongError ? undefined : current));
      }
      void api.invoke("terminal.input", { workbenchId, id: terminal.id, data }).then(
        () => {
          if (available()) wake();
        },
        (error) => {
          if (available()) transient(error);
        },
      );
    });
    const resized = term.onResize(({ cols, rows }) => {
      if (!available() || cols < 2 || rows < 1 || cols > 500 || rows > 300) return;
      void api.invoke("terminal.resize", { workbenchId, id: terminal.id, cols, rows }).catch((error) => {
        if (available()) transient(error);
      });
    });
    const size = () => {
      if (element.clientWidth && element.clientHeight) fit.fit();
    };
    const observer = new ResizeObserver(size);
    observer.observe(element);
    const preferences = new MutationObserver(() => {
      const next = palette();
      if (next !== theme) {
        theme = next;
        term.options.theme = theme;
      }
      const value = fontSize();
      if (term.options.fontSize === value) return;
      term.options.fontSize = value;
      size();
    });
    preferences.observe(root, { attributes: true, attributeFilter: ["style", "data-theme"] });
    size();
    // A mount on panel restore, a panel tab change or a re-render leaves focus where it is; the user can
    // still click or Tab into the terminal.
    if (focusRequest.current === terminal.id) {
      focusRequest.current = undefined;
      term.focus();
    }
    let polling = false;
    let wakePending: number | undefined;
    function schedule(delay: number) {
      clearTimeout(timer);
      timer = setTimeout(() => void poll(), delay);
    }
    function wake(delay = 25) {
      if (polling) wakePending = Math.min(wakePending ?? delay, delay);
      else schedule(delay);
    }
    async function poll() {
      polling = true;
      try {
        if (!available()) return;
        const snapshot = await api.invoke("terminal.output", {
          workbenchId,
          id: terminal.id,
          append: true,
          ...(revision && { revision }),
        });
        if (!available()) return;
        recovered();
        if ("unchanged" in snapshot) {
          term.options.disableStdin = !snapshot.running;
          return;
        }
        // A full host buffer drops its head on new output: compare only the part of the last
        // snapshot that the host still holds, so a trimmed head is an append and not a redraw.
        const kept = previous.slice(Math.max(0, snapshot.start - start));
        const delta = "append" in snapshot;
        const append = delta || snapshot.output.startsWith(kept);
        const replay = !append || (initial && !freshTerminals.has(terminal.id));
        // Parsing historical VT queries must not inject old device/cursor replies into the live shell.
        term.options.disableStdin = replay || !snapshot.running;
        if (!append) term.reset();
        const data = append && !delta ? snapshot.output.slice(kept.length) : snapshot.output;
        if (data) await new Promise<void>((parsed) => term.write(data, parsed));
        if (!live) return;
        previous = delta ? kept + snapshot.output : snapshot.output;
        start = snapshot.start;
        revision = snapshot.revision;
        freshTerminals.delete(terminal.id);
        initial = false;
        term.options.disableStdin = !snapshot.running;
      } catch (error) {
        if (available()) transient(error);
      } finally {
        polling = false;
        if (live) schedule(wakePending ?? 250);
        wakePending = undefined;
      }
    }
    const off = api.subscribe("workbench", workbenchId, (event) => {
      if (event.type === "terminal.output.changed" && event.id === terminal.id && available()) wake(0);
    });
    void poll();
    return () => {
      live = false;
      off();
      clearTimeout(timer);
      observer.disconnect();
      preferences.disconnect();
      input.dispose();
      resized.dispose();
      term.dispose();
      styles.dispose();
    };
  }, [
    workbenchId,
    terminal.id,
    failure,
    transient,
    recovered,
    freshTerminals,
    closingTerminal,
    focusRequest,
  ]);
  return (
    <section
      className="terminal-surface"
      ref={container}
      aria-label={t("terminal.input")}
      data-terminal-id={terminal.id}
      data-shortcut-capture
    />
  );
}

/** User-owned terminals survive panel navigation; the host closes them with the workbench. */
export function TerminalTab({ workbenchId }: { workbenchId: string }) {
  const { t } = useTranslation();
  const maxTerminals = useAppAdvanced("terminals");
  const context = useContext(TerminalNavigation);
  const navigation = context?.workbenchId === workbenchId ? context : undefined;
  const remembered = navigation?.active;
  const target =
    remembered === undefined || remembered === navigation?.target?.id ? navigation?.target : undefined;
  const remember = navigation?.remember;
  const requested = useRef(target);
  requested.current = target;
  const [terminals, setTerminals] = useState<TerminalSummary[]>([]);
  const [active, setActive] = useState(() => target?.id ?? remembered);
  const [error, setError] = useState<unknown>();
  // A failed poll, input or resize clears itself once the terminal answers again; a failed create,
  // close or share stays until the next action.
  const transientError = useRef<unknown>(undefined);
  const transient = useCallback((failure: unknown) => {
    transientError.current = failure;
    setError(failure);
  }, []);
  const recovered = useCallback(() => {
    setError((current: unknown) =>
      current !== undefined && current === transientError.current ? undefined : current,
    );
  }, []);
  const [pending, setPending] = useState(false);
  const revision = useRef(0);
  const freshTerminals = useRef(new Set<string>());
  const closingTerminal = useRef<string | undefined>(undefined);
  const focusRequest = useRef<string | undefined>(undefined);
  const selected = terminals.find((terminal) => terminal.id === active);
  useEffect(() => {
    if (!target) return;
    if (target.fresh && !openedCommandTargets.has(target)) {
      openedCommandTargets.add(target);
      freshTerminals.current.add(target.id);
    }
    setActive(target.id);
    // A terminal shown only now (the Terminal tab just opened) takes the focus as it mounts.
    focusRequest.current = target.id;
    const timer = window.setTimeout(() => {
      const area = document.querySelector<HTMLTextAreaElement>(`[data-terminal-id="${target.id}"] textarea`);
      if (!area) return;
      focusRequest.current = undefined;
      area.focus();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [target]);
  useEffect(() => {
    if (selected) remember?.(selected.id);
  }, [remember, selected]);
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    async function load(initial: boolean) {
      const version = revision.current;
      try {
        let rows = await api.invoke("terminal.list", { workbenchId });
        if (!live) return;
        if (version === revision.current && initial && !rows.length) {
          const created = await api.invoke("terminal.create", { workbenchId, cols: 80, rows: 24 });
          if (live) freshTerminals.current.add(created.id);
          rows = [created];
        }
        if (!live) return;
        if (version === revision.current) {
          recovered();
          setTerminals(rows);
          setActive((current) =>
            rows.some((row) => row.id === current)
              ? current
              : (rows.find((row) => row.id === requested.current?.id)?.id ?? rows[0]?.id),
          );
        }
      } catch (failure) {
        if (live) transient(failure);
      }
      if (live)
        timer = setTimeout(() => {
          void load(false);
        }, 1000);
    }
    void load(true);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [workbenchId, transient, recovered]);
  async function create() {
    revision.current++;
    setPending(true);
    setError(undefined);
    try {
      const terminal = await api.invoke("terminal.create", { workbenchId, cols: 80, rows: 24 });
      freshTerminals.current.add(terminal.id);
      focusRequest.current = terminal.id;
      setTerminals((rows) => [...rows, terminal]);
      setActive(terminal.id);
    } catch (failure) {
      setError(failure);
    } finally {
      revision.current++;
      setPending(false);
    }
  }
  async function close() {
    if (!selected) return;
    // Suspend I/O before the host can delete the terminal; React unmounts its surface after close resolves.
    closingTerminal.current = selected.id;
    revision.current++;
    setPending(true);
    setError(undefined);
    try {
      await api.invoke("terminal.close", { workbenchId, id: selected.id });
      freshTerminals.current.delete(selected.id);
      setTerminals((rows) => rows.filter((row) => row.id !== selected.id));
      const next = terminals.find((row) => row.id !== selected.id)?.id;
      remember?.(next);
      setActive(next);
    } catch (failure) {
      closingTerminal.current = undefined;
      setError(failure);
    } finally {
      revision.current++;
      setPending(false);
    }
  }
  async function consent(shared: boolean) {
    if (!selected) return;
    revision.current++;
    setPending(true);
    setError(undefined);
    try {
      const terminal = await api.invoke("terminal.consent", { workbenchId, id: selected.id, shared });
      setTerminals((rows) => rows.map((row) => (row.id === terminal.id ? terminal : row)));
    } catch (failure) {
      setError(failure);
    } finally {
      revision.current++;
      setPending(false);
    }
  }
  return (
    <section className="terminal-panel" aria-label={t("panel.terminal")}>
      <div className="terminal-toolbar">
        <div className="terminal-actions">
          <button
            type="button"
            onClick={() => {
              void create();
            }}
            aria-label={t("terminal.new")}
            title={t("terminal.new")}
            disabled={pending || terminals.length >= maxTerminals}
          >
            <Plus aria-hidden="true" />
          </button>
          {selected && (
            <button
              type="button"
              onClick={() => {
                void close();
              }}
              aria-label={t("terminal.close")}
              title={t("terminal.close")}
              disabled={pending}
            >
              <X aria-hidden="true" />
            </button>
          )}
        </div>
        <div className="terminal-tabs" role="tablist" aria-label={t("terminal.tabs")}>
          {terminals.map((terminal) => (
            <button
              type="button"
              key={terminal.id}
              role="tab"
              aria-selected={terminal.id === active}
              aria-controls="terminal-active"
              id={`terminal-${terminal.id}`}
              onClick={() => {
                // Selecting another terminal opens its view, which then takes the keyboard.
                if (terminal.id !== active) focusRequest.current = terminal.id;
                setActive(terminal.id);
              }}
            >
              {t("terminal.name", { number: terminal.number })}
              {!terminal.running && ` (${terminal.exitCode ?? ""})`}
            </button>
          ))}
        </div>
      </div>
      {error !== undefined && <ErrorMessage error={error} />}
      {selected && (
        <>
          <label className="terminal-consent">
            <input
              type="checkbox"
              checked={selected.shared}
              disabled={pending}
              onChange={(event) => {
                void consent(event.target.checked);
              }}
            />
            {t("terminal.consent")}
          </label>
          <div id="terminal-active" role="tabpanel" aria-labelledby={`terminal-${selected.id}`}>
            <TerminalSurface
              key={selected.id}
              workbenchId={workbenchId}
              terminal={selected}
              failure={setError}
              transient={transient}
              recovered={recovered}
              freshTerminals={freshTerminals.current}
              closingTerminal={closingTerminal}
              focusRequest={focusRequest}
            />
          </div>
        </>
      )}
    </section>
  );
}
