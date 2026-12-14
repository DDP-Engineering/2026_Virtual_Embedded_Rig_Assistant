import { powerSaveBlocker } from "electron";
import { expect, it, vi } from "vitest";
import { setKeepAwake } from "./keep-awake.js";

vi.mock("electron", () => ({ powerSaveBlocker: { start: vi.fn(), stop: vi.fn() } }));

it("keeps one system-sleep blocker and releases it even when its ID is zero", () => {
  const start = vi.mocked(powerSaveBlocker.start).mockReturnValueOnce(0).mockReturnValueOnce(1);
  const stop = vi.mocked(powerSaveBlocker.stop);

  setKeepAwake(false);
  expect(start).not.toHaveBeenCalled();
  expect(stop).not.toHaveBeenCalled();

  setKeepAwake(true);
  setKeepAwake(true);
  expect(start).toHaveBeenCalledExactlyOnceWith("prevent-app-suspension");

  setKeepAwake(false);
  setKeepAwake(false);
  expect(stop).toHaveBeenCalledExactlyOnceWith(0);

  setKeepAwake(true);
  setKeepAwake(false);
  expect(stop).toHaveBeenLastCalledWith(1);
});
