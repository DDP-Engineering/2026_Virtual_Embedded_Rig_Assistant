import { expect, type Page } from "@playwright/test";

export async function saveSettings(page: Page) {
  const save = page.locator("[data-settings-save]");
  if (!(await save.count()) || !(await save.isEnabled())) return;
  await save.click();
  await expect
    .poll(() =>
      page
        .locator("[data-settings-header]")
        .evaluate(
          (header) =>
            header.getAttribute("aria-busy") === "false" &&
            (header.querySelector("[data-settings-save]") as HTMLButtonElement).disabled,
        ),
    )
    .toBe(true);
}

export async function changeSetting(page: Page, section: string, edit: () => Promise<unknown>) {
  const previous = await page.locator('[role="tab"][aria-selected="true"]').getAttribute("data-section");
  await page.locator(`[data-section="${section}"]`).click();
  await edit();
  await saveSettings(page);
  if (previous && previous !== section) await page.locator(`[data-section="${previous}"]`).click();
}
