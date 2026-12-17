import { win32 } from "node:path";
import type { Clock, ProcessHost, SpawnedProcess } from "../ports.js";

/** Value of an environment variable, case-insensitively on Windows. */
export function hostVariable(host: ProcessHost, name: string): string | undefined {
  if (host.platform !== "win32") return host.env[name];
  const key = Object.keys(host.env).find((candidate) => candidate.toUpperCase() === name.toUpperCase());
  return key === undefined ? undefined : host.env[key];
}

const WINDOWS_KILL_MS = 20_000;
const TASKKILL_MS = 10_000;
const START_QUERY_MS = 5_000;

/**
 * When a running process started, in epoch milliseconds, to tell it from an earlier process with the same id;
 * undefined when it is gone or the system cannot say (no access, no `ps`, a hung query). Windows: PowerShell
 * `Get-Process` (ConstrainedLanguage allows the subtraction and the cast); elsewhere `ps -o etimes=`, in seconds.
 */
export async function processStartTime(
  host: ProcessHost,
  pid: number,
  now: () => number = Date.now,
): Promise<number | undefined> {
  if (!Number.isSafeInteger(pid) || pid <= 0) return undefined;
  let text = "";
  const decoder = new TextDecoder();
  const output = (stream: "stdout" | "stderr", chunk: Uint8Array) => {
    if (stream === "stdout" && text.length < 256) text += decoder.decode(chunk, { stream: true });
  };
  let child: SpawnedProcess;
  let unit: number;
  if (host.platform === "win32") {
    const systemRoot = hostVariable(host, "SystemRoot") ?? "C:\\Windows";
    const script = `$ErrorActionPreference = 'Stop'\n[int64]((Get-Date) - (Get-Process -Id ${pid}).StartTime).TotalMilliseconds`;
    child = host.spawn(
      win32.join(systemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe"),
      ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")],
      { cwd: systemRoot, env: { SystemRoot: systemRoot, PATHEXT: ".EXE" }, group: false, output },
    );
    unit = 1;
  } else {
    child = host.spawn("ps", ["-o", "etimes=", "-p", String(pid)], {
      cwd: "/",
      env: { PATH: host.env.PATH ?? "/usr/bin:/bin", LC_ALL: "C" },
      group: false,
      output,
    });
    unit = 1000;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), START_QUERY_MS);
  });
  const exit = await Promise.race([child.exit, timeout]).finally(() => clearTimeout(timer));
  if (!exit) child.terminate?.();
  const age = Number(text.trim());
  if (
    exit?.code !== 0 ||
    exit.error !== undefined ||
    !/^\d+$/.test(text.trim()) ||
    !Number.isSafeInteger(age)
  )
    return undefined;
  return now() - age * unit;
}

/**
 * Kills a program and every process it started (plugins architecture §3.2). Windows: System32 `taskkill /T /F /PID`, followed by reaping children
 * created during its enumeration, waiting at most 20 s for confirmation; when the PowerShell helper cannot start or
 * hangs, `taskkill /T /F` runs directly (at most 10 s more). Elsewhere the program leads its own process group: SIGTERM to the group, then
 * SIGKILL after `graceMs`, unless the group is already gone.
 */
export async function killProcessTree(
  host: ProcessHost,
  pid: number,
  clock: Pick<Clock, "sleep">,
  graceMs = 3000,
): Promise<boolean> {
  if (host.platform === "win32") {
    const systemRoot = hostVariable(host, "SystemRoot") ?? "C:\\Windows";
    const script = windowsTreeKill(pid, systemRoot);
    const helper = host.spawn(
      win32.join(systemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe"),
      ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")],
      {
        cwd: systemRoot,
        env: { SystemRoot: systemRoot, PATHEXT: ".EXE" },
        group: false,
        output: () => {},
      },
    );
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), WINDOWS_KILL_MS);
    });
    const exit = await Promise.race([helper.exit, timeout]).finally(() => clearTimeout(timer));
    if (exit && exit.error === undefined) return exit.code === 0;
    if (!exit) helper.terminate?.();
    // PowerShell could not start (blocked by policy) or hung: taskkill alone still ends the tree it sees.
    return directTaskkill(host, systemRoot, pid);
  }
  if (!host.signal(-pid, "SIGTERM")) return true;
  await clock.sleep(graceMs);
  host.signal(-pid, "SIGKILL");
  return true;
}

async function directTaskkill(host: ProcessHost, systemRoot: string, pid: number): Promise<boolean> {
  const taskkill = host.spawn(
    win32.join(systemRoot, "System32/taskkill.exe"),
    ["/T", "/F", "/PID", String(pid)],
    {
      cwd: systemRoot,
      env: { SystemRoot: systemRoot },
      group: false,
      output: () => {},
    },
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), TASKKILL_MS);
  });
  const exit = await Promise.race([taskkill.exit, timeout]).finally(() => clearTimeout(timer));
  if (!exit) taskkill.terminate?.();
  return exit?.code === 0 && exit.error === undefined;
}

// taskkill snapshots the tree before terminating it: a starting shell can create a child after that snapshot.
// Every CIM query has a deadline, so a hung WMI service ends in the catch below, which still runs taskkill.
function windowsTreeKill(pid: number, systemRoot: string): string {
  if (!Number.isSafeInteger(pid) || pid <= 0) throw Error("Invalid process id.");
  const taskkill = win32.join(systemRoot, "System32/taskkill.exe").replaceAll("'", "''");
  return `
$ErrorActionPreference = 'Stop'
$targetPid = ${pid}
$rootProcess = Get-Process -Id $targetPid -ErrorAction SilentlyContinue
if (!$rootProcess) { exit 0 }
$born = $rootProcess.StartTime
try {
$snapshot = @(Get-CimInstance Win32_Process -OperationTimeoutSec 5)
$parents = @{}
$parents[$targetPid] = $born
# Retain identities of descendants which taskkill might remove before their late children are visible.
$changed = $true
while ($changed) {
  $changed = $false
  foreach ($entry in $snapshot) {
    $parentId = [int]$entry.ParentProcessId
    $id = [int]$entry.ProcessId
    if ($parents.ContainsKey($parentId) -and !$parents.ContainsKey($id) -and $entry.CreationDate -ge $parents[$parentId]) {
      $parents[$id] = $entry.CreationDate
      $changed = $true
    }
  }
}
if (!$rootProcess.HasExited) { & '${taskkill}' /T /F /PID $targetPid | Out-Null }
$cutoffs = @{}
$ended = Get-Date
foreach ($id in $parents.Keys) { $cutoffs[$id] = $ended }
while ($parents.Count) {
  $next = @{}
  $nextCutoffs = @{}
  foreach ($entry in @(Get-CimInstance Win32_Process -OperationTimeoutSec 5)) {
    $parentId = [int]$entry.ParentProcessId
    if (!$parents.ContainsKey($parentId) -or $entry.CreationDate -lt $parents[$parentId] -or $entry.CreationDate -gt $cutoffs[$parentId]) { continue }
    $id = [int]$entry.ProcessId
    $child = Get-Process -Id $id -ErrorAction SilentlyContinue
    if ($child) {
      # CIM timestamps have microsecond precision. Check the identity on the same Process object passed to the cmdlets.
      $difference = $child.StartTime.Ticks - $entry.CreationDate.Ticks
      if ($difference -le -10 -or $difference -ge 10) { continue }
      # The cmdlets also work in ConstrainedLanguage, where direct methods on Process objects are blocked.
      Stop-Process -InputObject $child -Force
      Wait-Process -InputObject $child -Timeout 5
    }
    $next[$id] = $entry.CreationDate
    $nextCutoffs[$id] = Get-Date
  }
  $parents = $next
  $cutoffs = $nextCutoffs
}
if (!$rootProcess.HasExited) { exit 1 }
} catch {
  # Preserve best-effort tree termination when CIM is unavailable, only while the original process is alive.
  if (!$rootProcess.HasExited) { & '${taskkill}' /T /F /PID $targetPid | Out-Null }
  exit 1
}
`;
}
