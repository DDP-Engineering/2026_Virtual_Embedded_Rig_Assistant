import { execFile, spawnSync } from "node:child_process";
import { connect, createServer } from "node:net";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const network = "Microsoft-Windows-Kernel-Network";
const kernelProcess = "Microsoft-Windows-Kernel-Process";

export function pktmonUnavailable(run = spawnSync, platform = process.platform) {
  if (platform !== "win32") return "the pktmon capture exists only on Windows";
  const result = run("pktmon", ["status"], { encoding: "utf8" });
  if (result.error) return `pktmon not found (${result.error.message})`;
  if (result.status === 5 || /access is denied/i.test(`${result.stdout}${result.stderr}`))
    return "pktmon needs an elevated shell: run the smoke from an administrator PowerShell, or supply --windows-evidence";
  return undefined;
}

export function captureCommands(paths) {
  return {
    start: [
      [
        "pktmon",
        [
          "start",
          "--trace",
          "--provider",
          network,
          "--provider",
          kernelProcess,
          "--keywords",
          "0x10",
          "--file-name",
          paths.etl,
        ],
      ],
    ],
    stop: [
      ["pktmon", ["stop"]],
      ["pktmon", ["etl2txt", paths.etl, "--out", paths.text]],
      ["tracerpt", [paths.etl, "-of", "XML", "-o", paths.xml, "-y"]],
    ],
  };
}

function runAll(commands, run) {
  for (const [command, args] of commands) {
    const result = run(command, args, { encoding: "utf8" });
    if (result.status !== 0)
      throw new Error(
        `${command} ${args.join(" ")} failed (${result.status}): ${String(
          result.error?.message ?? `${result.stdout}${result.stderr}`,
        )
          .trim()
          .slice(-1000)}`,
      );
  }
}
export const startCapture = (paths, run = spawnSync) => runAll(captureCommands(paths).start, run);
export const stopCapture = (paths, run = spawnSync) => runAll(captureCommands(paths).stop, run);

export async function sentinelConnection() {
  const server = createServer((socket) => socket.end());
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  await new Promise((resolve, reject) => {
    const socket = connect(port, "127.0.0.1", () => socket.end());
    socket.on("close", resolve);
    socket.on("error", reject);
  });
  await new Promise((resolve) => server.close(resolve));
  return { pid: process.pid, port };
}

const entities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (text) => text.replace(/&(amp|lt|gt|quot|apos);/g, (_, name) => entities[name]);
const number = (text) => {
  const value = text?.trim();
  if (!value) return Number.NaN;
  return /^0x[0-9a-f]+$/i.test(value)
    ? Number.parseInt(value, 16)
    : /^\d+$/.test(value)
      ? Number(value)
      : Number.NaN;
};

export function parseKernelEvents(xml) {
  const processes = [];
  const sockets = [];
  let events = 0;
  for (const [block] of xml.matchAll(/<Event\b[^>]*>[\s\S]*?<\/Event>/g)) {
    events++;
    const provider = block.match(/<Provider Name="([^"]*)"/)?.[1];
    const id = Number(block.match(/<EventID>(\d+)<\/EventID>/)?.[1]);
    const data = Object.fromEntries(
      [...block.matchAll(/<Data Name="([^"]+)">([^<]*)<\/Data>/g)].map(([, name, value]) => [
        name,
        decode(value),
      ]),
    );
    const time = block.match(/<TimeCreated SystemTime="([^"]+)"/)?.[1];
    if (provider === kernelProcess && id === 1)
      processes.push({
        pid: number(data.ProcessID),
        parent: number(data.ParentProcessID),
        image: data.ImageName?.trim() ?? "",
        time,
      });
    else if (provider === network) {
      const saddr = data.saddr?.trim() ?? "";
      const daddr = data.daddr?.trim() ?? "";
      sockets.push({
        id,
        pid: number(data.PID),
        saddr,
        sport: number(data.sport),
        daddr,
        dport: number(data.dport),
        family: daddr.includes(":") || saddr.includes(":") ? "AF_INET6" : "AF_INET",
        time,
      });
    }
  }
  return { events, processes, network: sockets };
}

export function processTree(processes, root) {
  const tree = new Set([root]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const process of processes)
      if (tree.has(process.parent) && !tree.has(process.pid)) {
        tree.add(process.pid);
        grew = true;
      }
  }
  return tree;
}

const loopback = (address) => /^127\./.test(address) || address === "::1";
const udpReceive = new Set([43, 59]);
const tcpAccept = new Set([15, 31]);
const connection = (event) => `${event.pid}|${event.saddr}:${event.sport}|${event.daddr}:${event.dport}`;
const validPort = (port) => Number.isInteger(port) && port >= 0 && port <= 65535;

export function checkWindowsEgress(xml, root, allowed = [], sentinel) {
  const errors = [];
  const destinations = [];
  let parsed;
  try {
    parsed = parseKernelEvents(xml);
  } catch (error) {
    parsed = { events: 0, processes: [], network: [] };
    errors.push(`Unreadable capture: ${error.message}`);
  }
  if (!parsed.events) errors.push("No events in the capture; monitor evidence absent");
  if (!parsed.processes.some((process) => process.pid === root))
    errors.push(`No Kernel-Process start event of the launched PID ${root}; monitor evidence absent`);
  if (
    sentinel &&
    !parsed.network.some(
      (event) =>
        event.pid === sentinel.pid && (event.dport === sentinel.port || event.sport === sentinel.port),
    )
  )
    errors.push(
      `No Kernel-Network event of the sentinel connection (pid ${sentinel.pid}, port ${sentinel.port}); monitor evidence absent`,
    );
  const tree = processTree(parsed.processes, root);
  const permitted = (address, port) =>
    allowed.some((entry) => entry.address === address && entry.port === port);
  const own = parsed.network.filter((event) => tree.has(event.pid));
  const inbound = new Set(
    own
      .filter((event) => tcpAccept.has(event.id) && loopback(event.saddr) && loopback(event.daddr))
      .map(connection),
  );
  const outbound = own.filter((event) => !udpReceive.has(event.id) && !inbound.has(connection(event)));
  for (const event of outbound) {
    if (!event.daddr || !validPort(event.dport) || !event.saddr || !validPort(event.sport)) {
      errors.push(`Unparsed network event ${event.id}: pid=${event.pid}`);
      continue;
    }
    const ok = loopback(event.daddr) && permitted(event.daddr, event.dport);
    destinations.push({
      pid: event.pid,
      family: event.family,
      address: event.daddr,
      port: event.dport,
      event: event.id,
      allowed: ok,
    });
    if (!ok) {
      const text = `Forbidden destination: ${event.family} ${event.daddr}:${event.dport} pid=${event.pid}`;
      if (!errors.includes(text)) errors.push(text);
    }
  }
  return {
    status: errors.length ? "FAIL" : "PASS",
    calls: outbound.length,
    tree: [...tree],
    destinations,
    errors,
    allowed,
  };
}

export function windowsEvidenceRecord({ artifactSHA256, status, operator, observations, capture }) {
  return {
    schema: 1,
    method: "pktmon",
    networking: "Enabled",
    artifactSHA256,
    status,
    operator,
    observedAt: new Date().toISOString(),
    observations,
    capture,
  };
}

export const onnxRuntimeProviders = {
  telemetry: "{3A26B1FF-7484-7484-7484-15261F42614D}",
  logging: "{929DD115-1ECB-4CB5-B060-EBD4983C421D}",
};

export function etwProviderGuids(listing) {
  return new Set(
    (String(listing).match(/\{[0-9A-F]{8}(?:-[0-9A-F]{4}){3}-[0-9A-F]{12}\}/gi) ?? []).map((guid) =>
      guid.toUpperCase(),
    ),
  );
}

export async function etwProviders(pid, run = execFileAsync) {
  const args = ["query", "providers", "-pid", String(pid)];
  for (let attempt = 1; ; attempt++) {
    try {
      return etwProviderGuids((await run("logman", args, { encoding: "utf8", timeout: 30_000 })).stdout);
    } catch (error) {
      if (error.code === 0x80071068 && attempt < 3) continue;
      const output = `${error.stdout ?? ""}${error.stderr ?? ""}`.trim() || error.message;
      throw new Error(`logman ${args.join(" ")} failed (${error.code}): ${output.slice(-1000)}`);
    }
  }
}

export function processAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

export const nodeProcesses = (metrics) =>
  metrics.filter(({ type, serviceName }) => type === "Utility" && serviceName === "node.mojom.NodeService");

export function inferenceTelemetryWatch({ query = etwProviders, alive = processAlive } = {}) {
  const seen = new Map();
  return {
    async sample(metrics) {
      for (const { pid, type, name } of nodeProcesses(metrics)) {
        const entry = seen.get(pid) ?? {
          pid,
          type,
          name,
          samples: 0,
          onnxRuntimeSamples: 0,
          onnxRuntime: false,
          telemetry: false,
        };
        seen.set(pid, entry);
        try {
          const providers = await query(pid);
          entry.samples += 1;
          if (providers.has(onnxRuntimeProviders.logging)) entry.onnxRuntimeSamples += 1;
          entry.onnxRuntime ||= providers.has(onnxRuntimeProviders.logging);
          entry.telemetry ||= providers.has(onnxRuntimeProviders.telemetry);
        } catch (error) {
          if (alive(pid)) entry.error ??= error.message;
          else entry.exited = true;
        }
      }
    },
    seenOnnxRuntime: () => [...seen.values()].some((entry) => entry.onnxRuntimeSamples >= 2),
    result() {
      const processes = [...seen.values()];
      const errors = [];
      for (const entry of processes) {
        const label = `pid=${entry.pid} ${entry.type} ${entry.name ?? ""}`.trim();
        if (entry.telemetry) errors.push(`ONNX Runtime telemetry provider registered: ${label}`);
        if (entry.error) errors.push(entry.error);
      }
      if (!processes.some((entry) => entry.onnxRuntime))
        errors.push("ONNX Runtime was not loaded in any Node process while the app ran local inference");
      return { status: errors.length ? "FAIL" : "PASS", processes, errors };
    },
  };
}

export function sampleInBackground(sampleOnce, intervalMs = 250) {
  let stopped = false;
  let failure;
  const loop = (async () => {
    while (!stopped) {
      try {
        await sampleOnce();
      } catch (error) {
        failure = error;
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
  })();
  return {
    failed: () => failure !== undefined,
    async stop() {
      stopped = true;
      await loop;
      if (failure) throw failure;
    },
  };
}
