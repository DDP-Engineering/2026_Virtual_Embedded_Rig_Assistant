// REQ-FUNC-66feb27c, REQ-FUNC-97540c87, REQ-FUNC-d1ba52d3
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import type { LlmRequest } from "../llm/gateway.js";
import { ReplayGateway } from "../llm/replay.js";
import { openDb } from "../storage/db.js";
import { type SessionHost, SessionService } from "./service.js";

const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const text = "You are VERA.\n\n<workbench>\nBoard notes\n</workbench>\n\nEnvironment:\n- Date";
const sections = [
  { kind: "workbench" as const, start: 15, end: 15 + "<workbench>\nBoard notes\n</workbench>".length },
  { kind: "environment" as const, start: text.indexOf("Environment:"), end: text.length },
];

it("keeps the last request's prompt text in memory and its breakdown in the session", async () => {
  const root = await mkdtemp(join(tmpdir(), "vera-context-prompt-"));
  await mkdir(join(root, ".vera"));
  await writeFile(join(root, "board.txt"), "Board uses 3.3 V.\n");
  const path = join(root, ".vera/vera.db");
  const options = { workbenchId: "wb_test", appVersion: "0" };
  let storage = await openDb(path, options);
  const gateway = new ReplayGateway({ dir: resolve("tests/fixtures/llm-scripts"), now: () => 123 });
  const requests: LlmRequest[] = [];
  const original = gateway.stream.bind(gateway);
  vi.spyOn(gateway, "stream").mockImplementation((request) => {
    requests.push(request);
    return original(request);
  });
  const host = (db = storage.db): SessionHost => ({
    root,
    db,
    gateway,
    clock: { now: () => new Date(1_763_657_640_000), sleep: async () => {} },
    model: () => "replay/read-then-answer",
    prompt: () => ({ text, characters: text.length, sections }),
  });
  let service = new SessionService(host());
  await service.waitReady();
  cleanup.push(async () => {
    await service.close();
    storage.close();
    await rm(root, { recursive: true, force: true });
  });
  const id = service.create().id;
  // REQ-FUNC-97540c87: nothing sent yet in this process.
  expect(service.contextPrompt(id)).toBeNull();

  service.send(id, "Read the board");
  await service.waitIdle(id);
  const last = requests.at(-1);
  const prompt = service.contextPrompt(id);
  expect(prompt?.system).toBe(last?.system);
  expect(prompt?.tools).toEqual(last?.tools);
  expect(prompt?.sections).toEqual(sections);
  expect(prompt?.system.slice(sections[0]?.start, sections[0]?.end)).toBe(
    "<workbench>\nBoard notes\n</workbench>",
  );
  const breakdown = service.get(id).snapshot.usage.breakdown;
  expect(breakdown?.workbench).toBeGreaterThan(0);
  expect(breakdown?.files).toBeGreaterThan(0);

  // After a restart the breakdown is still in the session, the text is not.
  await service.close();
  storage.close();
  storage = await openDb(path, options);
  service = new SessionService(host(storage.db));
  await service.waitReady();
  expect(service.get(id).snapshot.usage.breakdown).toEqual(breakdown);
  expect(service.contextPrompt(id)).toBeNull();
  expect(service.contextPrompt("unknown")).toBeNull();
});
