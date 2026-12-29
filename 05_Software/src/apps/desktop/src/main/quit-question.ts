import type { HelpLanguage } from "@vera/shared";

const texts = {
  en: {
    message: "Quit VERA and stop the work in progress?",
    detail: "A turn or a program is still running, or an approval is waiting. Quitting stops it.",
    buttons: ["Cancel", "Quit VERA"],
  },
  ro: {
    message: "Închizi VERA și oprești lucrul în curs?",
    detail: "O execuție sau un program este încă în curs, ori o aprobare așteaptă. Închiderea le oprește.",
    buttons: ["Anulează", "Închide VERA"],
  },
  de: {
    message: "VERA beenden und die laufende Arbeit stoppen?",
    detail:
      "Ein Durchlauf oder ein Programm läuft noch, oder eine Freigabe wartet. Beim Beenden wird das gestoppt.",
    buttons: ["Abbrechen", "VERA beenden"],
  },
  fr: {
    message: "Quitter VERA et arrêter le travail en cours ?",
    detail: "Un tour ou un programme est encore en cours, ou une approbation attend. Quitter VERA l’arrête.",
    buttons: ["Annuler", "Quitter VERA"],
  },
} satisfies Record<HelpLanguage, { message: string; detail: string; buttons: [string, string] }>;

/** The native question before a quit that stops running work; the second button quits. */
export function quitQuestion(language: HelpLanguage) {
  return {
    type: "question" as const,
    ...texts[language],
    // Enter and Escape keep VERA running: a quit here cannot be undone.
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  };
}

/**
 * Whether a quit now stops running work. A downloaded update makes the quit wait for turns and
 * approvals, but not for a program.
 */
export function quitStopsWork(state: {
  sessions: boolean;
  programs: boolean;
  updateWaits: boolean;
}): boolean {
  return state.programs || (state.sessions && !state.updateWaits);
}

/** One open question at a time before a quit that would stop running work. */
export class QuitGate {
  private asking = false;

  constructor(
    private readonly host: {
      ask: () => Promise<boolean>;
      failed: (error: unknown) => void;
    },
  ) {}

  /** Asks, unless the question is open already. `proceed` runs after a yes, and when the question cannot be shown. */
  ask(proceed: () => void): void {
    if (this.asking) return;
    this.asking = true;
    void new Promise<boolean>((resolve) => resolve(this.host.ask()))
      .catch((error: unknown) => {
        // A question that cannot be shown must not leave the user unable to quit, nor may its log line.
        try {
          this.host.failed(error);
        } catch {}
        return true;
      })
      .then((quit) => {
        this.asking = false;
        if (quit) proceed();
      });
  }
}
