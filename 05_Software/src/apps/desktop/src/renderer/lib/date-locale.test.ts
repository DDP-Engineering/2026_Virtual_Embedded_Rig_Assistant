import { afterEach, expect, it } from "vitest";
import { dateLocale, setSystemLocale } from "./date-locale.js";
import { formatMoment, weekDays } from "./schedule-format.js";

afterEach(() => setSystemLocale(""));

it.each([
  ["en", "ro-RO", "en-GB"],
  ["en", "en-US", "en-US"],
  ["en", "es-US", "en"],
  ["en", "en-AU", "en-AU"],
  ["de", "de-AT", "de-AT"],
  ["de", "en-US", "de"],
  ["ro", "", "ro"],
  ["fr", "not a locale", "fr"],
])("dates in %s on a %s system use %s", (language, system, expected) => {
  setSystemLocale(system);
  expect(dateLocale(language)).toBe(expected);
});

it("writes a scheduled time with the system's clock and week", () => {
  setSystemLocale("ro-RO");
  expect(formatMoment("2026-12-28T22:04:00", "en")).toMatch(/28 Dec, 22:04$/);
  expect(weekDays("en")[0]).toBe(1);
  setSystemLocale("en-US");
  expect(formatMoment("2026-12-28T22:04:00", "en")).toMatch(/Dec 28, 10:04\sPM$/);
  expect(weekDays("en")[0]).toBe(0);
});
