import { setTimeout } from "node:timers/promises";
import type { Clock } from "@vera/core";

export const systemClock: Clock = {
  now: () => new Date(),
  sleep: async (milliseconds) => {
    await setTimeout(milliseconds);
  },
};

/** The current time, for times that the user sets in the local time of the computer. */
export function localNow(): Date {
  // V8 keeps the time zone it has seen first and asks again only when this variable changes. On Windows it then
  // gets the zone of the process, which Chromium keeps current. A zone in the variable is the user's choice.
  if (process.env.TZ === undefined) delete process.env.TZ;
  return new Date();
}
