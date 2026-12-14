import { powerSaveBlocker } from "electron";

let blockerId: number | undefined;

/** Prevents automatic system sleep while allowing the display to turn off. */
export function setKeepAwake(enabled: boolean): void {
  if (enabled) {
    blockerId ??= powerSaveBlocker.start("prevent-app-suspension");
  } else if (blockerId !== undefined) {
    powerSaveBlocker.stop(blockerId);
    blockerId = undefined;
  }
}
