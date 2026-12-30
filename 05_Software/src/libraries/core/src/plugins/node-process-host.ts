import type { ProcessExit, ProcessHost, ProcessSpawnOptions, SpawnedProcess } from "../ports.js";
import { ansiCodePageQuery, ansiEncodingName } from "./ansi-encoding.js";
import { hostVariable } from "./process-tree.js";

interface OutputPipe {
  on(event: "data", listener: (chunk: Buffer) => void): unknown;
  destroy(): unknown;
}
interface ChildLike {
  readonly pid?: number | undefined;
  readonly stdout: OutputPipe | null;
  readonly stderr: OutputPipe | null;
  readonly stdin?: {
    on(event: "error", listener: (error: Error) => void): unknown;
    end(data: string): unknown;
  } | null;
  kill(signal: "SIGKILL"): boolean;
  once(event: "error", listener: (error: Error) => void): unknown;
  once(event: "exit", listener: (code: number | null, signal: NodeJS.Signals | null) => void): unknown;
  once(event: "close", listener: (code: number | null, signal: NodeJS.Signals | null) => void): unknown;
}
export type SpawnFunction = (
  command: string,
  args: readonly string[],
  options: {
    cwd: string;
    env: Record<string, string>;
    shell: false;
    windowsHide: true;
    windowsVerbatimArguments?: boolean;
    detached: boolean;
    stdio: ["ignore" | "pipe", "pipe", "pipe"];
  },
) => ChildLike;

export class NodeProcessHost implements ProcessHost {
  readonly platform: string = process.platform;
  readonly env: Readonly<Record<string, string | undefined>> = process.env;
  private ansi: { encoding: string | undefined } | undefined;
  constructor(
    private readonly spawnProcess: SpawnFunction,
    private readonly closeGraceMs = 2000,
    private readonly runNow?: (executable: string, args: readonly string[]) => string,
  ) {}

  ansiEncoding(): string | undefined {
    this.ansi ??= { encoding: this.platform === "win32" ? this.readAnsiEncoding() : undefined };
    return this.ansi.encoding;
  }

  private readAnsiEncoding(): string | undefined {
    try {
      const { executable, args } = ansiCodePageQuery(hostVariable(this, "SystemRoot"));
      return ansiEncodingName(this.runNow?.(executable, args) ?? "");
    } catch {
      return undefined;
    }
  }

  spawn(executable: string, args: readonly string[], options: ProcessSpawnOptions): SpawnedProcess {
    let child: ChildLike;
    try {
      child = this.spawnProcess(executable, args, {
        cwd: options.cwd,
        env: options.env,
        shell: false,
        windowsHide: true,
        ...(options.windowsVerbatimArguments &&
        this.platform === "win32" &&
        /(?:^|[\\/])cmd(?:\.exe)?$/i.test(executable)
          ? { windowsVerbatimArguments: true }
          : {}),
        detached: options.group,
        stdio: [options.input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
      });
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? "ERROR";
      return { pid: undefined, exit: Promise.resolve({ code: null, signal: null, error: code }) };
    }
    if (options.input !== undefined && child.stdin) {
      child.stdin.on("error", () => {});
      child.stdin.end(options.input);
    }
    child.stdout?.on("data", (chunk) => options.output("stdout", chunk));
    child.stderr?.on("data", (chunk) => options.output("stderr", chunk));
    let exited = false;
    const exit = new Promise<ProcessExit>((resolve) => {
      let failure: string | undefined;
      let grace: ReturnType<typeof setTimeout> | undefined;
      const settle = (code: number | null, signal: string | null, orphaned = false) => {
        exited = true;
        clearTimeout(grace);
        resolve({
          code,
          signal,
          ...(failure === undefined ? {} : { error: failure }),
          ...(orphaned ? { orphaned: true as const } : {}),
        });
      };
      child.once("error", (error) => {
        failure = (error as NodeJS.ErrnoException).code ?? "ERROR";
        if (child.pid === undefined) settle(null, null);
      });
      child.once("exit", (code, signal) => {
        exited = true;
        grace = setTimeout(() => {
          child.stdout?.destroy();
          child.stderr?.destroy();
          settle(code, signal, true);
        }, this.closeGraceMs);
      });
      child.once("close", settle);
    });
    return {
      pid: child.pid,
      exit,
      terminate: () => {
        if (!exited && child.pid !== undefined) {
          try {
            child.kill("SIGKILL");
          } catch {}
        }
      },
    };
  }

  signal(pid: number, signal: "SIGTERM" | "SIGKILL"): boolean {
    try {
      process.kill(pid, signal);
      return true;
    } catch {
      return false;
    }
  }
}
