import { readFileSync } from "node:fs";
import { settingsSchema } from "@vera/shared";
import { expect, it } from "vitest";

const css = readFileSync(new URL("../renderer/styles/themes.css", import.meta.url), "utf8");

const themes = new Map(
  [...css.matchAll(/\[data-theme="([^"]+)"\]\s*\{([^}]*)\}/g)].map(([, name, body]) => [
    name,
    Object.fromEntries(
      [...(body ?? "").matchAll(/(--[\w-]+):\s*(#[\da-f]{6})\b/gi)].map(([, k, v]) => [k, v]),
    ),
  ]),
);
function luminance(hex: string) {
  const [r = 0, g = 0, b = 0] = [1, 3, 5]
    .map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
const pairs = [
  ["--foreground", "--background"],
  ["--muted-foreground", "--background"],
  ["--card-foreground", "--card"],
  ["--muted-foreground", "--card"],
  ["--muted-foreground", "--muted"],
  ["--popover-foreground", "--popover"],
  ["--primary-foreground", "--primary"],
  ["--secondary-foreground", "--secondary"],
  ["--accent-foreground", "--accent"],
  ["--destructive", "--card"],
  ["--ring", "--card"],
] as const;

it("gives every selectable theme a palette whose text tokens reach AA contrast on their surfaces", () => {
  const selectable = settingsSchema.shape.theme.options.filter((theme) => theme !== "system");
  expect([...themes.keys()].sort()).toEqual([...selectable].sort());
  for (const theme of selectable) {
    const tokens = themes.get(theme) ?? {};
    for (const [text, surface] of pairs) {
      const [a, b] = [tokens[text], tokens[surface]];
      expect(a && b, `${theme} ${text} ${surface}`).toBeTruthy();
      expect(contrast(a ?? "", b ?? ""), `${theme} ${text} on ${surface}`).toBeGreaterThanOrEqual(4.5);
    }
  }
});

it("keeps control borders, focus rings and colored text visible on every surface", () => {
  const surfaces = ["--background", "--card", "--popover", "--secondary", "--muted", "--accent"];
  const low: string[] = [];
  for (const [theme, tokens] of themes)
    for (const surface of surfaces)
      for (const [token, limit] of [
        ["--foreground", 4.5],
        ["--muted-foreground", 4.5],
        ["--primary", 4.5],
        ["--destructive", 4.5],
        ["--ring", 3],
        ["--input", 3],
      ] as const) {
        const ratio = contrast(tokens[token] ?? "", tokens[surface] ?? "");
        if (!(ratio >= limit)) low.push(`${theme}: ${token} on ${surface} ${ratio.toFixed(2)} < ${limit}`);
      }
  expect(low).toEqual([]);
});
