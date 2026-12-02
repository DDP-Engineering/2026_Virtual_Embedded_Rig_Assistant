import { expect, it } from "vitest";
import { wiresharkCaptureToolSchema } from "./wireshark.js";
import { deriveCaptureToolSchema } from "./wireshark-files.js";

const statistics = {
  operation: "statistics",
  source: { path: "captures/board.pcapng" },
  statistic: { kind: "protocol_hierarchy" },
};

it("names the inputs a capture operation does not take, so the model can correct its call", () => {
  const result = wiresharkCaptureToolSchema.safeParse({ ...statistics, offset: 12, evidenceMode: "compact" });
  expect(result.success).toBe(false);
  expect(result.error?.issues[0]?.message).toMatch(
    /statistics does not take (offset, evidenceMode|evidenceMode, offset)/,
  );
  expect(wiresharkCaptureToolSchema.safeParse(statistics).success).toBe(true);
});

it("names the inputs a capture-file operation does not take", () => {
  const result = deriveCaptureToolSchema.safeParse({
    operation: "merge",
    sources: [{ path: "a.pcapng" }, { path: "b.pcapng" }],
    protocol: "http",
  });
  expect(result.success).toBe(false);
  expect(result.error?.issues[0]?.message).toContain("merge does not take protocol");
});
