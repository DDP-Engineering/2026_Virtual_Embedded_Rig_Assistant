// REQ-DATA-fd1933a1, REQ-SEC-1a37ade3, REQ-FUNC-4c3f4f0c
import { expect, it } from "vitest";
import { downloadApprovalSchema, downloadFilenameSchema, webDownloadSchema } from "./downloads.js";
import { sessionEventSchema } from "./events.js";
import { channels } from "./ipc.js";

const downloadId = "f203834e-881c-40da-940d-432276c10d04";
const workbenchId = `wb_${"0".repeat(26)}`;
it("accepts multiple file types while retaining portable file names", () => {
  for (const name of ["chip.pdf", "firmware.bin", "notes.txt", "archive.zip", "manifest.json"])
    expect(downloadFilenameSchema.safeParse(name).success).toBe(true);
  for (const name of ["../archive.zip", "C:\\notes.txt", "CON.bin", ".vera-download.json"])
    expect(downloadFilenameSchema.safeParse(name).success).toBe(false);
});
it("validates scoped UUID requests and excludes arbitrary paths and launch arguments", () => {
  expect(channels["downloads.open"].request.safeParse({ workbenchId, downloadId }).success).toBe(true);
  for (const request of [
    { downloadId },
    { workbenchId, downloadId: "../escape.pdf" },
    { workbenchId, downloadId, path: "C:/outside.pdf" },
    { workbenchId, downloadId, external: true },
  ])
    expect(channels["downloads.open"].request.safeParse(request).success).toBe(false);
  expect(channels["downloads.reveal"].request.safeParse({ downloadId }).success).toBe(true);
  for (const request of [
    {},
    { downloadId: "../escape.zip" },
    { downloadId, path: `.vera/downloads/${downloadId}/escape.zip` },
  ])
    expect(channels["downloads.reveal"].request.safeParse(request).success).toBe(false);
});
it("requires a matching immutable managed path and bounded PDF metadata", () => {
  const record = {
    downloadId,
    name: "chip.pdf",
    path: `.vera/downloads/${downloadId}/chip.pdf`,
    sessionId: `ses_${"0".repeat(26)}`,
    callId: "pdf-call",
    sourceUrl: "https://example.org/chip.pdf",
    finalUrl: "https://example.org/chip.pdf",
    mime: "application/pdf",
    bytes: 100,
    pages: 2,
    sha256: "a".repeat(64),
    createdAt: "2026-10-30T12:00:00.000Z",
  };
  expect(webDownloadSchema.safeParse(record).success).toBe(true);
  for (const patch of [
    { path: "docs/chip.pdf" },
    { name: "../chip.pdf" },
    // Above the largest Download size setting.
    { bytes: 1000 * 1024 * 1024 + 1 },
    { mime: "text/html" },
    { pages: 0 },
    { sha256: "unknown" },
    { data: "base64-not-allowed" },
  ])
    expect(webDownloadSchema.safeParse({ ...record, ...patch }).success).toBe(false);
});
it("requires source and budget in PDF approvals and forbids misleading file diffs", () => {
  const approval = {
    type: "approval.requested",
    approvalId: "apv",
    callId: "call",
    requestSha256: "a".repeat(64),
    tool: "web_download",
    path: ".vera/downloads/id/chip.pdf",
    bytes: 0,
    diff: "",
  };
  expect(sessionEventSchema.safeParse(approval).success).toBe(false);
  const download = { url: "https://example.org/chip.pdf", maxBytes: 100 * 1024 * 1024 };
  expect(sessionEventSchema.safeParse({ ...approval, download }).success).toBe(true);
  expect(sessionEventSchema.safeParse({ ...approval, download, bytes: 999 }).success).toBe(false);
  expect(sessionEventSchema.safeParse({ ...approval, download, tool: "write" }).success).toBe(false);
  expect(downloadApprovalSchema.safeParse({ ...download, url: "file:///outside.pdf" }).success).toBe(false);
  // REQ-SEC-740f01ff: a URL with a user name and password is approved and shown as written.
  const login = { ...download, url: "https://admin:pw@192.168.1.20/config.json" };
  expect(downloadApprovalSchema.safeParse(login).success).toBe(true);
  expect(sessionEventSchema.safeParse({ ...approval, download: login }).success).toBe(true);
  expect(
    downloadApprovalSchema.safeParse({ ...download, url: "http://operator@device.local/log.csv" }).success,
  ).toBe(true);
  // REQ-FUNC-8a1eea8b: any bound size within the Download size range validates; outside it does not.
  for (const mib of [10, 500, 1000])
    expect(downloadApprovalSchema.safeParse({ ...download, maxBytes: mib * 1024 * 1024 }).success).toBe(true);
  for (const bytes of [10 * 1024 * 1024 - 1, 1000 * 1024 * 1024 + 1])
    expect(downloadApprovalSchema.safeParse({ ...download, maxBytes: bytes }).success).toBe(false);
});
