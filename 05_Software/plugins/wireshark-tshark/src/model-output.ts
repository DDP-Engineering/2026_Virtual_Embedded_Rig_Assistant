import {
  automotiveLimits,
  type CaptureNetworkingResult,
  type CapturePacket,
  captureAnalysisSchema,
  captureAutomotiveEvidenceSchema,
  captureComparisonResultSchema,
  captureCoverageSchema,
  captureLimits,
  captureMediaResultSchema,
  captureNetworkingResultSchema,
  capturePacketSchema,
  captureQueryCursorSchema,
  captureReferenceSchema,
  captureTrafficFrameSchema,
  networkLimits,
  trafficPageCursorSchema,
} from "@vera/shared";
import { z } from "zod";
import { capToolResult } from "../../../src/libraries/core/src/tools/result-bounds.js";
import { fitComparisonReport } from "./comparison-report.js";
import { trimNetworkPage } from "./network-projection.js";

const modelResult = z.looseObject({
  capture: captureReferenceSchema.optional(),
  sources: z.array(captureReferenceSchema).optional(),
  parameters: z
    .looseObject({
      filter: z.string().nullable().optional(),
      selection: z.looseObject({ filter: z.string().optional() }).optional(),
    })
    .optional(),
  analysis: captureAnalysisSchema.optional(),
  coverage: captureCoverageSchema.optional(),
  packet: capturePacketSchema.optional(),
  packets: z.array(capturePacketSchema).optional(),
  tree: z.string().optional(),
  hex: z.string().optional(),
  page: z
    .strictObject({
      querySha256: captureQueryCursorSchema.shape.querySha256,
      limit: z.number(),
      afterFrame: z.number(),
      next: captureQueryCursorSchema.nullable(),
    })
    .optional(),
  entries: z
    .array(
      z.object({
        name: z.string(),
        description: z.string(),
        transport: z.string().optional(),
      }),
    )
    .optional(),
  offset: z.number().optional(),
  total: z.number().optional(),
});

const address = z.looseObject({ address: z.string() });
const projectedAddresses = { a: address.optional(), b: address.optional(), endpoint: address.optional() };
const trafficResult = z.looseObject({
  summary: z.looseObject(projectedAddresses),
  summaryFrames: z.array(z.number().int()).max(9),
  rows: z
    .array(z.looseObject({ frames: z.array(z.number().int()).max(2), ...projectedAddresses }))
    .max(captureLimits.pageRows),
  evidence: z.array(captureTrafficFrameSchema).max(captureLimits.pageRows * 2 + 9),
  page: z.looseObject({
    querySha256: trafficPageCursorSchema.shape.querySha256,
    offset: z.number().int(),
    totalRows: z.number().int(),
    next: trafficPageCursorSchema.nullable(),
  }),
});

const automotiveResult = z.looseObject({
  selection: z.looseObject({
    addresses: z.array(z.string()).max(automotiveLimits.selectors),
  }),
  conversations: z
    .array(
      z.looseObject({
        id: z.number().int().positive(),
        a: address,
        b: address,
      }),
    )
    .max(captureLimits.pageRows + automotiveLimits.issueFrameSamples),
  scopeCoverage: z.looseObject({
    issueFrames: z.record(z.string(), z.number().int().positive()),
  }),
  rows: z
    .array(
      z.looseObject({
        conversation: z.number().int().positive(),
        frames: z.array(z.number().int().positive()).max(automotiveLimits.framesPerPdu),
      }),
    )
    .max(captureLimits.pageRows),
  evidence: captureAutomotiveEvidenceSchema,
  page: z.looseObject({
    querySha256: trafficPageCursorSchema.shape.querySha256,
    offset: z.number().int(),
    totalRows: z.number().int(),
    next: trafficPageCursorSchema.nullable(),
  }),
});

function fitAutomotive(
  result: z.infer<typeof modelResult>,
  coverage: NonNullable<z.infer<typeof modelResult>["coverage"]>,
  limit: number,
) {
  const parsed = automotiveResult.safeParse(result.automotive);
  if (!parsed.success) return JSON.stringify({ isError: true, reason: "automotive_projection_invalid" });
  const view = parsed.data;
  result.automotive = view;
  view.selection.addresses = view.selection.addresses.map((value) =>
    value.slice(0, captureLimits.valueChars),
  );
  for (const { a, b } of view.conversations) {
    a.address = a.address.slice(0, captureLimits.valueChars);
    b.address = b.address.slice(0, captureLimits.valueChars);
  }
  let fitted = JSON.stringify(result);
  while (fitted.length > limit && view.rows.length > 1) {
    view.rows.pop();
    const issueFrames = new Set(Object.values(view.scopeCoverage.issueFrames));
    const frames = new Set([...issueFrames, ...view.rows.flatMap((row) => row.frames)]);
    const groups = new Set([
      ...view.rows.map((row) => row.conversation),
      ...view.evidence
        .filter(({ frame }) => issueFrames.has(frame.number))
        .map(({ conversation }) => conversation),
    ]);
    view.evidence = view.evidence.filter(({ frame }) => frames.has(frame.number));
    view.conversations = view.conversations.filter(({ id }) => groups.has(id));
    view.page.next = { querySha256: view.page.querySha256, offset: view.page.offset + view.rows.length };
    coverage.returned = view.rows.length;
    coverage.partial = true;
    coverage.truncated = true;
    fitted = JSON.stringify(result);
  }
  return fitted.length <= limit ? fitted : JSON.stringify({ isError: true, reason: "result_limit" });
}

/**
 * Packets as the model reads them: the column names once, then one row per frame. A field's value is its text,
 * a list when the frame holds several, null when the frame has none. The retained tool record keeps every
 * packet whole, so a cited ref resolves against it.
 */
function compactPackets(result: z.infer<typeof modelResult>) {
  const { packets, packet, fields, ...rest } = result;
  const shown = packets ?? (packet ? [packet] : undefined);
  if (!shown) return result;
  const names =
    Array.isArray(fields) && fields.every((name): name is string => typeof name === "string")
      ? fields
      : Object.keys(shown[0]?.fields ?? {});
  // Left out only when every frame is on interface 0, so a row still names its frame exactly.
  const interfaces = shown.some(({ frame }) => frame.interfaceId !== 0);
  const clipped = shown.some((item) => item.capturedBytes < item.wireBytes);
  const cut = shown.some((item) => item.truncated);
  return {
    ...rest,
    columns: [
      "frame",
      "time",
      "bytes",
      ...(clipped ? ["captured"] : []),
      ...(interfaces ? ["interface"] : []),
      "ref",
      ...names,
      ...(cut ? ["cut"] : []),
    ],
    rows: shown.map((item) => [
      item.frame.number,
      item.frame.timestampEpoch,
      item.wireBytes,
      ...(clipped ? [item.capturedBytes] : []),
      ...(interfaces ? [item.frame.interfaceId] : []),
      item.ref ?? null,
      ...names.map((name) => {
        const values = item.fields[name] ?? [];
        return values.length > 1 ? values : (values[0] ?? null);
      }),
      ...(cut ? [item.truncated] : []),
    ]),
  };
}

function boundPacket(packet: CapturePacket) {
  for (const values of Object.values(packet.fields)) {
    for (const [index, value] of values.entries()) {
      if (value.length > captureLimits.valueChars) packet.truncated = true;
      values[index] = value.slice(0, captureLimits.valueChars);
    }
  }
}

/** A member that tells the model nothing: false, null, or an empty list or object. */
const vacant = (value: unknown) =>
  value === false ||
  value === null ||
  (Array.isArray(value) && value.length === 0) ||
  (typeof value === "object" && value !== null && Object.keys(value).length === 0);

/**
 * Compact evidence is a size mode: the rows reach the model without their vacant members, with every address,
 * name and field value kept. The retained tool record keeps every row whole.
 */
function compactNetworking(result: CaptureNetworkingResult) {
  const { networking } = result;
  const rows = networking.rows.map((row) =>
    Object.fromEntries(Object.entries(row).filter(([, v]) => !vacant(v))),
  );
  return { ...result, networking: { ...networking, rows } };
}

function fitNetworking(decoded: unknown, limit: number) {
  const parsed = captureNetworkingResultSchema.safeParse(decoded);
  if (!parsed.success) return JSON.stringify({ isError: true, reason: "network_projection_invalid" });
  const result = parsed.data;
  const view = result.networking;
  if (result.capture.source.kind === "workbench")
    result.capture.source.path = result.capture.source.path.slice(0, 1024);
  if (result.analysis.filter) result.analysis.filter = result.analysis.filter.slice(0, 1024);
  const render = () => JSON.stringify(view.evidenceMode === "compact" ? compactNetworking(result) : result);
  for (const row of view.rows) {
    for (const endpoint of row.kind === "conversation" ? [row.a, row.b] : [row.source, row.destination]) {
      if (endpoint?.address) endpoint.address = endpoint.address.slice(0, networkLimits.valueChars);
    }
    if (row.kind !== "observation") continue;
    for (const [field, values] of Object.entries(row.fields)) {
      if (values.some((value) => value.length > networkLimits.valueChars)) row.valuesLimited = true;
      row.fields[field] = values.map((value) => value.slice(0, networkLimits.valueChars));
    }
  }
  if (view.rows.some((row) => row.kind === "observation" && row.valuesLimited)) {
    result.coverage.partial = true;
    result.coverage.truncated = true;
  }
  let fitted = render();
  while (fitted.length > limit && trimNetworkPage(view, result.coverage)) fitted = render();
  return fitted.length <= limit ? fitted : JSON.stringify({ isError: true, reason: "result_limit" });
}

/** Render a capture result in its compact model-facing form, fitted to the model-facing result budget. */
export function fitCaptureOutput(text: string, limit: number): string {
  let decoded: unknown;
  try {
    decoded = JSON.parse(text);
  } catch {
    return text;
  }
  const parsed = modelResult.safeParse(decoded);
  if (!parsed.success) return text;
  const result = parsed.data;
  if (result.comparison !== undefined && result.analysis) {
    const projection = captureComparisonResultSchema.safeParse(decoded).data;
    if (!projection) return JSON.stringify({ isError: true, reason: "comparison_projection_invalid" });
    const { baseline, candidate, rows } = projection.comparison;
    for (const { capture } of [baseline, candidate]) {
      if (capture.source.kind === "workbench") capture.source.path = capture.source.path.slice(0, 1024);
    }
    for (const { endpoints } of rows) {
      for (const endpoint of endpoints) endpoint.address = endpoint.address.slice(0, 240);
    }
    return fitComparisonReport(projection, limit)
      ? JSON.stringify(projection)
      : JSON.stringify({ isError: true, reason: "result_limit" });
  }
  if (result.networking !== undefined && result.coverage) return fitNetworking(decoded, limit);
  if (result.analysis?.mediaProfile && result.coverage) {
    const media = captureMediaResultSchema.safeParse(decoded).data;
    if (!media) return JSON.stringify({ isError: true, reason: "media_projection_invalid" });
    const fitted = JSON.stringify(media);
    return fitted.length <= limit ? fitted : JSON.stringify({ isError: true, reason: "result_limit" });
  }
  if (result.capture?.source.kind === "workbench")
    result.capture.source.path = result.capture.source.path.slice(0, 1024);
  for (const reference of result.sources ?? []) {
    if (reference.source.kind === "workbench") reference.source.path = reference.source.path.slice(0, 1024);
  }
  if (result.parameters?.filter) result.parameters.filter = result.parameters.filter.slice(0, 1024);
  if (result.parameters?.selection?.filter)
    result.parameters.selection.filter = result.parameters.selection.filter.slice(0, 1024);
  if (result.analysis?.filter) result.analysis.filter = result.analysis.filter.slice(0, 1024);
  if (result.automotive !== undefined && result.coverage)
    return fitAutomotive(result, result.coverage, limit);
  if (result.traffic !== undefined && result.coverage) {
    const traffic = trafficResult.safeParse(result.traffic);
    if (!traffic.success) return JSON.stringify({ isError: true, reason: "traffic_projection_invalid" });
    const view = traffic.data;
    result.traffic = view;
    for (const row of [view.summary, ...view.rows]) {
      for (const endpoint of [row.a, row.b, row.endpoint]) {
        if (endpoint) endpoint.address = endpoint.address.slice(0, captureLimits.valueChars);
      }
    }
    let fitted = JSON.stringify(result);
    while (fitted.length > limit && view.rows.length > 1) {
      view.rows.pop();
      const frames = new Set([...view.summaryFrames, ...view.rows.flatMap((row) => row.frames)]);
      view.evidence = view.evidence.filter((item) => frames.has(item.frame.number));
      view.page.next = { querySha256: view.page.querySha256, offset: view.page.offset + view.rows.length };
      result.coverage.returned = view.rows.length;
      result.coverage.partial = true;
      result.coverage.truncated = true;
      fitted = JSON.stringify(result);
    }
    return fitted.length <= limit ? fitted : JSON.stringify({ isError: true, reason: "result_limit" });
  }
  if (Array.isArray(result.entries)) {
    for (const entry of result.entries) entry.description = entry.description.slice(0, 160);
  }
  const packets = result.packets ?? (result.packet ? [result.packet] : []);
  for (const packet of packets) boundPacket(packet);
  if (result.coverage && packets.some((packet) => packet.truncated)) {
    result.coverage.partial = true;
    result.coverage.truncated = true;
  }
  const render = () => JSON.stringify(compactPackets(result));
  let fitted = render();
  if (result.coverage && fitted.length > limit && packets.length) {
    result.coverage.partial = true;
    result.coverage.truncated = true;
    while (result.page && packets.length > 1 && fitted.length > limit) {
      packets.pop();
      const last = packets.at(-1);
      if (!last) break;
      result.page.next = { querySha256: result.page.querySha256, afterFrame: last.frame.number };
      result.coverage.returned = packets.length;
      fitted = render();
    }
    if (fitted.length > limit && packets.length === 1) {
      const first = packets[0];
      if (first) {
        first.fields = {};
        first.truncated = true;
      }
      delete result.tree;
      delete result.hex;
      fitted = render();
    }
  }
  if (result.entries && result.offset !== undefined) {
    while (result.entries.length > 1 && fitted.length > limit) {
      result.entries.pop();
      result.nextOffset = result.offset + result.entries.length;
      fitted = JSON.stringify(result);
    }
  }
  return fitted.length <= limit ? fitted : capToolResult(result, limit).text;
}
