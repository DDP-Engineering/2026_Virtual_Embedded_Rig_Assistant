import { pathToFileURL } from "node:url";
import { expect, test } from "vitest";

const load = () =>
  import(/* @vite-ignore */ pathToFileURL(`${process.cwd()}/../02_Tools/build/plugin-catalogue.mjs`).href);

test("the plugin catalogue lists every manifest with its version, dependencies and dependants", async () => {
  const { readCatalogue, renderCatalogue } = await load();
  const catalogue = await readCatalogue();
  expect(catalogue.list.length).toBeGreaterThan(0);
  expect(catalogue.byId.get("serial-monitor").requiredBy).toContain("esp32-idf");
  const html = renderCatalogue(catalogue, "en", new Date(2026, 10, 30));
  for (const plugin of catalogue.list) {
    expect(html).toContain(`id="plugin-${plugin.id}"`);
    expect(html).toContain(`<code>${plugin.version}</code>`);
  }
  expect(html).toContain("Generated 2026-11-30");
  expect(renderCatalogue(catalogue, "de", new Date(2026, 10, 30))).toContain("Benötigt von");
});

test("the committed plugin catalogue is current", async () => {
  const { main } = await load();
  expect(await main(["--check"])).toBe(0);
});
