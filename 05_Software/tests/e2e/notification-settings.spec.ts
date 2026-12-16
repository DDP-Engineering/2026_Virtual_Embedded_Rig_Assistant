import { expect, test } from "./fixtures.js";
import { saveSettings } from "./settings-navigation.js";

test("imports and previews a local sound and keeps the draft through a failed save", {
  tag: "@parallel-browser",
}, async ({ page, rendererUrl }) => {
  await page.goto(rendererUrl);
  await page.locator('[data-i18n="nav.settings"]').click();
  for (const section of ["commands", "dictation", "shortcuts", "updates", "data"]) {
    await page.getByRole("tab", { selected: true }).press("ArrowDown");
    await expect(page.locator(`[data-section="${section}"]`)).toBeFocused();
  }
  const tab = page.getByRole("tab", { name: "Data & privacy", exact: true });
  await expect(tab).toBeFocused();
  const panel = page.getByRole("tabpanel", { name: "Data & privacy" });
  const displayMask = panel.locator('[data-mask-area="display"] input');
  const completion = panel.getByRole("combobox", { name: "Turn completion" });
  const approvals = panel.getByRole("switch", { name: "Approval requests in background" });
  const questions = panel.getByRole("switch", { name: "Question notifications" });
  const sound = panel.getByRole("combobox", { name: "Notification sound" });
  const preview = panel.getByRole("button", { name: "Preview sound" });
  const importSounds = panel.getByRole("button", { name: "Import sounds" });
  const localSound = { id: `local:${"a".repeat(64)}`, name: "Test theme" };
  const save = panel.getByRole("button", { name: "Save", exact: true });
  const cancel = panel.getByRole("button", { name: "Cancel", exact: true });
  for (let step = 0; step < 10; step++) {
    await page.keyboard.press("Tab");
    if (await panel.evaluate((element) => document.activeElement === element)) break;
  }
  await expect(panel).toBeFocused();
  for (let step = 0; step < 10; step++) {
    await page.keyboard.press("Tab");
    if (await completion.evaluate((element) => document.activeElement === element)) break;
  }
  await expect(completion).toBeFocused();
  await expect(completion).toHaveValue("background");
  await expect(approvals).toBeChecked();
  await expect(questions).toBeChecked();
  await expect(sound).toHaveValue("off");
  const classic = sound.locator('optgroup[label="Classic"]');
  await expect(classic.locator("option")).toHaveCount(16);
  await expect(classic.locator('option[value="bell"]')).toHaveText("Bell");
  await expect(classic.locator('option[value="beep"]')).toHaveText("Beep");
  await expect(preview).toBeDisabled();
  await expect(displayMask).not.toBeChecked();
  await expect(save).toBeDisabled();
  await expect(cancel).toBeDisabled();

  await completion.press("End");
  await page.keyboard.press("Tab");
  await expect(approvals).toBeFocused();
  await approvals.press("Space");
  await expect(approvals).not.toBeChecked();
  await expect(completion).toHaveValue("always");
  await page.keyboard.press("Tab");
  await expect(questions).toBeFocused();
  await questions.press("Space");
  await expect(questions).not.toBeChecked();
  await displayMask.check();
  await page.evaluate(async (localSound) => {
    const modulePath = "/api/index.ts";
    const { api } = await import(modulePath);
    const invoke = api.invoke.bind(api);
    let imported = false;
    api.invoke = async (channel: string, request: unknown) => {
      if (channel === "notificationSounds.list") return imported ? [localSound] : [];
      if (channel === "notificationSounds.import") {
        imported = true;
        return {
          sounds: [localSound],
          imported: 1,
          duplicates: 0,
          rejected: [{ name: "Too short", reason: "duration" }],
        };
      }
      if (channel === "notificationSounds.read") {
        if ((request as { id: string }).id !== localSound.id) return null;
        const response = await fetch("/notification-sounds/bell.wav");
        const bytes = new Uint8Array(await response.arrayBuffer());
        return { wav: btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join("")) };
      }
      return invoke(channel, request);
    };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      start.apply(this, args);
      if (this.context.state === "running" && this.buffer)
        document.documentElement.dataset.notificationPreviewDuration = String(this.buffer.duration);
    };
  }, localSound);
  await importSounds.click();
  await expect(panel.getByRole("status")).toContainText("1 imported · 0 already present");
  await expect(panel.getByRole("status")).toContainText("Too short · Audio must last 0.3 to 5 seconds.");
  await expect(sound.locator('optgroup[label="Cinema"] option')).toHaveText([localSound.name]);
  await sound.selectOption(localSound.id);
  await preview.click();
  await expect(page.locator("html")).toHaveAttribute("data-notification-preview-duration", "0.72");
  await cancel.click();
  await expect(sound).toHaveValue("off");
  await expect(completion).toHaveValue("background");
  await expect(approvals).toBeChecked();
  await expect(questions).toBeChecked();
  await expect(displayMask).not.toBeChecked();

  await page.evaluate(async () => {
    const modulePath = "/api/index.ts";
    const { api } = await import(modulePath);
    const original = api.updateSettings.bind(api);
    api.updateSettings = async () => {
      api.updateSettings = original;
      throw { code: "BUSY", messageKey: "errors.BUSY" };
    };
  });
  await completion.selectOption("never");
  await approvals.uncheck();
  await questions.uncheck();
  await sound.selectOption(localSound.id);
  await displayMask.check();
  await save.click();
  await expect(panel.getByRole("alert")).toBeVisible();
  await expect(completion).toHaveValue("never");
  await expect(approvals).not.toBeChecked();
  await expect(questions).not.toBeChecked();
  await expect(sound).toHaveValue(localSound.id);
  await expect(displayMask).toBeChecked();
  expect(
    await page.evaluate(async () => {
      const modulePath = "/api/index.ts";
      const { api } = await import(modulePath);
      const { notifications, privacy } = (await api.getSettings()).settings;
      return { notifications, display: privacy?.mask?.display };
    }),
  ).toEqual({
    notifications: {
      turnCompletion: "background",
      approvalRequests: true,
      questionRequests: true,
      sound: "off",
    },
    display: false,
  });
  await expect(save).toBeEnabled();
  await saveSettings(page);
  await expect(panel.getByRole("alert")).toHaveCount(0);
  await page.locator('[data-section="updates"]').click();
  await tab.click();
  await expect(completion).toHaveValue("never");
  await expect(approvals).not.toBeChecked();
  await expect(questions).not.toBeChecked();
  await expect(sound).toHaveValue(localSound.id);
  await expect(displayMask).toBeChecked();

  await completion.selectOption("always");
  const updates = page.locator('[data-section="updates"]');
  await updates.click();
  await expect(page.locator("[data-confirmation-cancel]")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(updates).toBeFocused();
  await expect(completion).toHaveValue("always");
  await updates.click();
  await page.locator("[data-confirmation-accept]").click();
  await expect(updates).toHaveAttribute("aria-selected", "true");
  await tab.click();
  await expect(completion).toHaveValue("never");
});

test("localizes and fits the notification controls in all four interface languages", {
  tag: "@parallel-browser",
}, async ({ page, rendererUrl }) => {
  await page.goto(rendererUrl);
  await page.locator('[data-i18n="nav.settings"]').click();
  await page.setViewportSize({ width: 1440, height: 900 });
  const classicLabels = { en: "Classic", ro: "Clasice", de: "Klassische Töne", fr: "Classiques" } as const;
  const importLabels = {
    en: "Import sounds",
    ro: "Importă sunete",
    de: "Töne importieren",
    fr: "Importer des sons",
  } as const;
  const labels = [
    [
      "en",
      "Notifications",
      "Turn completion",
      "Approval requests in background",
      "Question notifications",
      "Notification sound",
      "Preview sound",
      "Never",
      "In background",
      "Always",
    ],
    [
      "ro",
      "Notificări",
      "Finalizarea unei ture",
      "Cereri de aprobare în fundal",
      "Notificări pentru întrebări",
      "Sunet notificări",
      "Redă mostra",
      "Niciodată",
      "În fundal",
      "Întotdeauna",
    ],
    [
      "de",
      "Benachrichtigungen",
      "Abschluss eines Durchlaufs",
      "Freigabeanfragen im Hintergrund",
      "Benachrichtigungen zu Fragen",
      "Benachrichtigungston",
      "Ton anhören",
      "Nie",
      "Im Hintergrund",
      "Immer",
    ],
    [
      "fr",
      "Notifications",
      "Fin d’un tour",
      "Demandes d’approbation en arrière-plan",
      "Notifications de questions",
      "Son de notification",
      "Écouter le son",
      "Jamais",
      "En arrière-plan",
      "Toujours",
    ],
  ] as const;
  for (const [
    language,
    title,
    completion,
    approvals,
    questions,
    sound,
    preview,
    never,
    background,
    always,
  ] of labels) {
    await page.locator('[data-section="appearance"]').click();
    await page.locator("#language").selectOption(language);
    await saveSettings(page);
    await page.locator('[data-section="data"]').click();
    const panel = page.getByRole("tabpanel").getByRole("region", { name: title, exact: true });
    await expect(panel.getByRole("combobox", { name: completion }).getByRole("option")).toHaveText([
      never,
      background,
      always,
    ]);
    await expect(panel.getByRole("switch", { name: approvals })).toBeChecked();
    await expect(panel.getByRole("switch", { name: questions })).toBeChecked();
    await expect(panel.getByRole("combobox", { name: sound })).toHaveValue("off");
    await expect(panel.locator(`optgroup[label="${classicLabels[language]}"] option`)).toHaveCount(16);
    await expect(panel.getByRole("button", { name: importLabels[language] })).toBeEnabled();
    await expect(panel.getByRole("button", { name: preview })).toBeDisabled();
    const settings = page.getByRole("tabpanel");
    const privacy = settings.locator("[data-mask-area]");
    await expect(privacy).toHaveCount(4);
    const pairs = settings.locator("[data-mask-area], .notification-controls > label");
    await expect
      .poll(() =>
        pairs.evaluateAll((labels) => {
          const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
          return labels.every((label) => {
            const control = label.querySelector("input, select");
            if (!control) return false;
            const text = document.createRange();
            text.setStart(label, 0);
            text.setEndBefore(control);
            const gap = control.getBoundingClientRect().left - text.getBoundingClientRect().right;
            return gap >= 0 && gap <= rem;
          });
        }),
      )
      .toBe(true);
    const controls = panel.locator(".notification-controls:not(.notification-sound-controls) > label");
    await expect(controls).toHaveCount(3);
    await expect
      .poll(() =>
        controls.evaluateAll((labels) => {
          const centers = labels.map((label) => {
            const { top, height } = label.getBoundingClientRect();
            return top + height / 2;
          });
          return Math.max(...centers) - Math.min(...centers);
        }),
      )
      .toBeLessThan(1);
  }

  await page.setViewportSize({ width: 720, height: 900 });
  const controls = page
    .getByRole("region", { name: "Notifications", exact: true })
    .locator(".notification-controls:not(.notification-sound-controls) > label");
  await expect
    .poll(() =>
      controls.evaluateAll((labels) => {
        const centers = labels.map((label) => {
          const { top, height } = label.getBoundingClientRect();
          return top + height / 2;
        });
        return Math.max(...centers) - Math.min(...centers);
      }),
    )
    .toBeGreaterThan(16);
});
