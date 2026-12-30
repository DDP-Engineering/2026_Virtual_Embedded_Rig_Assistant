import type { HelpLanguage } from "@vera/shared";

const texts = {
  en: {
    dependencyArchive: "Dependency archive",
    crashed: "The VERA window stopped working twice in a row.",
    detail: "Running turns and programs continue. Reload the window, or quit VERA.",
    buttons: ["Reload", "Quit VERA"],
  },
  ro: {
    dependencyArchive: "Arhivă de dependență",
    crashed: "Fereastra VERA s-a oprit de două ori la rând.",
    detail: "Execuțiile și programele pornite continuă. Reîncarcă fereastra sau închide VERA.",
    buttons: ["Reîncarcă", "Închide VERA"],
  },
  de: {
    dependencyArchive: "Abhängigkeitsarchiv",
    crashed: "Das VERA-Fenster wurde zweimal hintereinander unerwartet beendet.",
    detail:
      "Laufende Durchläufe und Programme gehen weiter. Laden Sie das Fenster neu oder beenden Sie VERA.",
    buttons: ["Neu laden", "VERA beenden"],
  },
  fr: {
    dependencyArchive: "Archive de dépendance",
    crashed: "La fenêtre de VERA s’est arrêtée deux fois de suite.",
    detail: "Les tours et programmes en cours continuent. Rechargez la fenêtre ou quittez VERA.",
    buttons: ["Recharger", "Quitter VERA"],
  },
} satisfies Record<
  HelpLanguage,
  { dependencyArchive: string; crashed: string; detail: string; buttons: [string, string] }
>;

/** The name of the file type in the dialog that picks a dependency archive. */
export const dependencyArchiveName = (language: HelpLanguage) => texts[language].dependencyArchive;

/** The native question after the window stopped twice; the second button quits. */
export function crashQuestion(language: HelpLanguage) {
  const { crashed: message, detail, buttons } = texts[language];
  return { type: "error" as const, message, detail, buttons, defaultId: 0, cancelId: 0, noLink: true };
}
