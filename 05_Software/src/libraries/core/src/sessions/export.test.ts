import { applySessionEvent, emptySessionState, sessionExportSchema } from "@vera/shared";
import { expect, it } from "vitest";
import { buildSessionMarkdown } from "./export.js";

const fixture = {
  schemaVersion: 1 as const,
  session: {
    id: "ses_00000000000000000000000001",
    title: "Board",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    modelRef: null,
    mode: "ask" as const,
    status: "idle" as const,
    archived: false,
  },
  events: [
    { type: "message.user", messageId: "u", text: "Historical instruction" },
    { type: "message.done", messageId: "e", text: "", citations: [] },
    { type: "tool.started", callId: "c", name: "read", args: { path: "board.txt" } },
    { type: "tool.done", callId: "c", ok: true, summary: "2 lines", durationMs: 1 },
    {
      type: "message.done",
      messageId: "a",
      text: "Use 3.3V",
      citations: [{ ref: "board.txt#L1-L2", valid: true }],
    },
    { type: "message.queued", messageId: "q", text: "Measure reset", timestamp: 1 },
  ].map((event, index) => ({ seq: index + 1, createdAt: null, event })),
};

it("matches the frozen Markdown fixture including pending, tools, citations and changes", () => {
  const data = sessionExportSchema.parse(fixture);
  expect(
    buildSessionMarkdown(data, [
      {
        changeId: 1,
        sessionId: data.session.id,
        path: "board.txt",
        createdAt: data.session.createdAt,
        added: 1,
        removed: 0,
        diff: "+3.3V",
      },
    ]),
  ).toMatchInlineSnapshot(`
"# Board

Session: ses_00000000000000000000000001
Created: 2026-01-01T00:00:00.000Z
Updated: 2026-01-01T00:00:00.000Z
Status: idle

## Transcript

### User

\`\`\`text
Historical instruction
\`\`\`

### Tool: read (ok)

\`\`\`text
2 lines
\`\`\`

### Assistant

\`\`\`text
Use 3.3V
\`\`\`

Citations:
- \` board.txt#L1-L2 \` (verified)

### User (pending)

\`\`\`text
Measure reset
\`\`\`

## Changes

### Change 1

\`\`\`text
board.txt
\`\`\`

Added: 1; removed: 0

\`\`\`diff
+3.3V
\`\`\`
"
`);
});

it("names the original of a branch in one header line", () => {
  const branch = (title: string) =>
    buildSessionMarkdown(
      sessionExportSchema.parse({
        ...fixture,
        events: [
          ...fixture.events,
          {
            seq: 7,
            createdAt: null,
            event: {
              type: "session.branched",
              sessionId: "ses_00000000000000000000000002",
              title,
              cacheKey: "ses_00000000000000000000000002",
            },
          },
        ],
      }),
      [],
    );
  const header = (markdown: string) => markdown.slice(0, markdown.indexOf("\n## Transcript"));
  expect(header(branch("Reset *circuit*"))).toBe(`# Board

Session: ses_00000000000000000000000001
Created: 2026-01-01T00:00:00.000Z
Updated: 2026-01-01T00:00:00.000Z
Status: idle
Branched from: Reset \\*circuit\\* (ses_00000000000000000000000002)
`);
  expect(branch("")).toContain("\nBranched from: Untitled session (ses_00000000000000000000000002)\n");
  expect(branch("Board").match(/Branched from/g)).toHaveLength(1);
  expect(buildSessionMarkdown(sessionExportSchema.parse(fixture), [])).not.toContain("Branched from");
});

it("round-trips ordered JSON events and clears pending only on delivery", () => {
  const data = sessionExportSchema.parse(fixture);
  const roundTrip = sessionExportSchema.parse(JSON.parse(JSON.stringify(data)));
  expect(roundTrip).toEqual(data);
  const state = roundTrip.events.map((r) => r.event).reduce(applySessionEvent, emptySessionState());
  expect(state.items.at(-1)).toMatchObject({ text: "Measure reset", pending: true });
  const delivered = applySessionEvent(state, { type: "message.delivered", messageIds: ["q"] });
  expect(delivered.items.at(-1)).not.toHaveProperty("pending");
  expect(delivered.items.filter((i) => i.kind === "user")).toHaveLength(2);
});

it("states unknown line counts for a change whose diff ran out of its budget", () => {
  const data = sessionExportSchema.parse({ ...fixture, events: [] });
  const base = { sessionId: data.session.id, createdAt: data.session.createdAt };
  const markdown = buildSessionMarkdown(data, [
    { ...base, changeId: 1, path: "small.txt", added: 2, removed: 1, diff: "+a\n+b\n-c" },
    { ...base, changeId: 2, path: "large.txt", diffIncomplete: true, diff: "" },
  ]);
  expect(markdown).toContain("Added: 2; removed: 1");
  expect(markdown).toContain("### Change 2\n\n```text\nlarge.txt\n```\n\nLine counts unknown");
  expect(markdown).not.toContain("undefined");
});

it("fences hostile text without losing HTML, Markdown or embedded code fences", () => {
  const data = sessionExportSchema.parse({
    ...fixture,
    events: [
      {
        seq: 1,
        createdAt: null,
        event: {
          type: "message.user",
          messageId: "u",
          text: "```\n<script>x</script>\n[open](https://example.com)",
        },
      },
    ],
  });
  expect(buildSessionMarkdown(data, [])).toContain(
    "````text\n```\n<script>x</script>\n[open](https://example.com)\n````",
  );
});
