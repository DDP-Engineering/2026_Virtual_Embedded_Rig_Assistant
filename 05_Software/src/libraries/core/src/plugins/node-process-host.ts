import type { ProcessExit, ProcessHost, ProcessSpawnOptions, SpawnedProcess } from "../ports.js";

interface OutputPipe {
  on(event: "data", listener: (chunk: Buffer) => void): unknown;
  destroy(): unknown;
}
interface ChildLike {
  readonly pid?: number | undefined;
  readonly stdout: OutputPipe | null;
  readonly stderr: OutputPipe | null;
  /** Present when stdin is a pipe (a run with input). */
  readonly stdin?: {
    on(event: "error", listener: (error: Error) => void): unknown;
    end(data: string): unknown;
  } | null;
  kill(signal: "SIGKILL"): boolean;
  once(event: "error", listener: (error: Error) => void): unknown;
  once(event: "exit", listener: (code: number | null, signal: NodeJS.Signals | null) => void): unknown;
  once(event: "close", listener: (code: number | null, signal: NodeJS.Signals | null) => void): unknown;
}
/** The subset of `child_process.spawn` the host uses; desktop main and the CLI inject the real one. */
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

/**
 * The Node.js ProcessHost. Every program starts without a shell (arguments reach it unchanged), without
 * a console window, with stdin closed so an interactive program fails instead of hanging (a run with input
 * gets it on stdin, which is then closed), and, when
 * `group` is set, as the leader of a new process group. `exit` waits for both pipes to close, but at
 * most `closeGraceMs` after the program itself exited: a descendant that inherited the pipes must not
 * keep the run open forever.
 */
export class NodeProcessHost implements ProcessHost {
  readonly platform: string = process.platform;
  readonly env: Readonly<Record<string, string | undefined>> = process.env;
  constructor(
    private readonly spawnProcess: SpawnFunction,
    private readonly closeGraceMs = 2000,
  ) {}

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
      // Node throws some start failures (EINVAL for a .cmd without a shell, a NUL in an argument).
      const code = (error as NodeJS.ErrnoException).code ?? "ERROR";
      return { pid: undefined, exit: Promise.resolve({ code: null, signal: null, error: code }) };
    }
    if (options.input !== undefined && child.stdin) {
      // A program that exits without reading its input closes the pipe; that is not a host failure.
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
        // A program that never started has no close event to wait for.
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
          } catch {
            // The caller can still report that termination was not confirmed.
          }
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
