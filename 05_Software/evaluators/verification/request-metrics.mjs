import { formatValue } from "../shared/report-html.mjs";

const jsonBytes = (value) => Buffer.byteLength(JSON.stringify(value));
const textBytes = (text) => jsonBytes(text) - 2;

/** Counts disjoint parts of the serialized request, without retaining their contents. */
export function measureCompletion(entry) {
  const body = JSON.parse(entry.body);
  const utf8Bytes = Buffer.byteLength(entry.body);
  const system = body.messages.find((message) => message.role === "system").content;
  const workbenchStart = system.indexOf("<workbench>\n");
  const workbenchEnd = system.lastIndexOf("\n</workbench>");
  const pinned =
    workbenchStart >= 0 && workbenchEnd > workbenchStart
      ? system.slice(workbenchStart + "<workbench>\n".length, workbenchEnd)
      : "";
  const outsideWorkbench =
    workbenchStart >= 0 && workbenchEnd > workbenchStart
      ? system.slice(0, workbenchStart) + system.slice(workbenchEnd + "\n</workbench>".length)
      : system;
  const catalogs = [...outsideWorkbench.matchAll(/(?:^|\n)<(skills|programs)>\n([\s\S]*?)\n<\/\1>/g)].reduce(
    (bytes, match) => bytes + textBytes(match[2]),
    0,
  );
  const bytes = {
    systemRules: textBytes(system) - textBytes(pinned) - catalogs,
    workbench: textBytes(pinned),
    catalogs,
    toolSchemas: body.tools ? jsonBytes(body.tools) : 0,
    messages: 0,
    toolResults: 0,
  };
  for (const message of body.messages) {
    if (message.role === "system") continue;
    bytes[message.role === "tool" ? "toolResults" : "messages"] += jsonBytes(message);
  }
  return {
    utf8Bytes,
    bytes: { ...bytes, envelope: utf8Bytes - Object.values(bytes).reduce((sum, size) => sum + size, 0) },
    inputTokens: entry.inputTokens ?? null,
    outputTokens: entry.outputTokens ?? null,
  };
}

const byteColumns = {
  systemRules: "System rules and metadata",
  workbench: "WORKBENCH.md",
  catalogs: "Catalogs",
  toolSchemas: "Tool definitions",
  messages: "Messages",
  toolResults: "Tool results",
  envelope: "Envelope",
};

/** Summarizes the first and subsequent requests without estimating tokens per component. */
export function requestTable(run) {
  const turns = run.cases
    .flatMap((item) => item.repeats)
    .map((repeat) => repeat.notes?.wire?.measurements ?? []);
  const groups = [
    ["First", turns.flatMap((calls) => calls.slice(0, 1))],
    ["Continuation", turns.flatMap((calls) => calls.slice(1))],
  ];
  const mean = (calls, select) => {
    const values = calls.map(select).filter((value) => value !== null);
    return formatValue(values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);
  };
  return {
    title: "Mean outgoing request size in UTF-8 bytes and provider token usage",
    columns: [
      "Request",
      "Calls",
      ...Object.values(byteColumns),
      "Total bytes",
      "Input tokens",
      "Output tokens",
      "Calls with provider token counts",
    ],
    rows: groups.map(([phase, calls]) => [
      phase,
      String(calls.length),
      ...Object.keys(byteColumns).map((field) => mean(calls, (call) => call.bytes[field])),
      mean(calls, (call) => call.utf8Bytes),
      mean(calls, (call) => call.inputTokens),
      mean(calls, (call) => call.outputTokens),
      String(calls.filter((call) => call.inputTokens !== null).length),
    ]),
  };
}
