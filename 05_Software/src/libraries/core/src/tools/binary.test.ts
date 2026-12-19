import { expect, it } from "vitest";
import * as api from "../index.js";

it("detects binary NUL and replacement ratio only in the first8192 bytes", () => {
  expect(api.isBinary).toBeTypeOf("function");
  expect(api.isBinary(Buffer.from("Banc ă 日本語"))).toBe(false);
  expect(api.isBinary(Buffer.from([0]))).toBe(true);
  expect(api.isBinary(Buffer.from([0xff, ...Buffer.from("123456789")]))).toBe(false);
  expect(api.isBinary(Buffer.from([0xff, ...Buffer.from("12345678")]))).toBe(true);
  expect(api.isBinary(Buffer.concat([Buffer.alloc(8192, 65), Buffer.from([0])]))).toBe(false);
});

it("still classifies images, executables and archives as binary", () => {
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]),
    Buffer.from("IHDR"),
    Buffer.from([0, 0, 0, 0x10, 0, 0, 0, 0x10, 8, 6, 0, 0, 0]),
  ]);
  const exe = Buffer.concat([Buffer.from("MZ"), Buffer.from([0x90, 0, 3, 0, 0, 0, 4, 0, 0, 0, 0xff, 0xff])]);
  const zip = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4, 0x14, 0, 0, 0, 8, 0]), Buffer.alloc(20, 0)]);
  // Compressed data has no NUL majority but is mostly invalid UTF-8.
  const deflated = Buffer.from(Array.from({ length: 4096 }, (_, index) => 0x80 + ((index * 37) % 128)));
  for (const sample of [png, exe, zip, deflated]) expect(api.isBinary(sample)).toBe(true);
});

it("keeps single-byte text binary by its sample rule; read has asText for it (REQ-FUNC-f558632e)", () => {
  // The rule stays the active requirement's: a short Latin-1 text with >10% non-UTF-8 bytes is binary.
  expect(api.isBinary(Buffer.from("Température 25°C", "latin1"))).toBe(true);
  expect(api.isBinary(Buffer.from("Temperature 25 C plus a long ASCII tail é", "latin1"))).toBe(false);
});
