import { expect, it, vi } from "vitest";
import { PluginProvisionJobs } from "./plugin-provision-jobs.js";

it("reports stages and cancels only the matching dependency install", async () => {
  const emit = vi.fn();
  const jobs = new PluginProvisionJobs(emit);
  const target = { id: "tools", workbenchId: "bench-a" };
  const install = jobs.run(target, async (signal, report) => {
    report("installing", "tool");
    await new Promise((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
  });
  await Promise.resolve();
  jobs.cancel({ ...target, workbenchId: "bench-b" });
  await expect(jobs.run(target, async () => {})).rejects.toMatchObject({ code: "BUSY" });
  expect(emit.mock.calls.map(([event]) => [event.stage, event.program])).toEqual([
    ["queued", undefined],
    ["installing", "tool"],
  ]);
  jobs.cancel(target);
  await expect(install).rejects.toMatchObject({ messageKey: "plugins.installCancelled" });
  await expect(jobs.run(target, async () => "retried")).resolves.toBe("retried");
  await jobs.close();
});
