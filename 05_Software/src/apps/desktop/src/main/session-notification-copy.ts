import type { HelpLanguage } from "@vera/shared";
import type { NotificationConstructorOptions } from "electron";

const copy = {
  en: {
    completion: "A reply is ready.",
    approval: "An approval request needs your attention.",
    question: "A question is waiting for your answer.",
    plan: "A plan is waiting for your decision.",
    failure: "A scheduled task failed.",
  },
  ro: {
    completion: "Un răspuns este gata.",
    approval: "O cerere de aprobare necesită atenția ta.",
    question: "O întrebare așteaptă răspunsul tău.",
    plan: "Un plan așteaptă decizia ta.",
    failure: "O sarcină programată a eșuat.",
  },
  de: {
    completion: "Eine Antwort ist verfügbar.",
    approval: "Eine Anfrage wartet auf Ihre Freigabe.",
    question: "Eine Frage wartet auf Ihre Antwort.",
    plan: "Ein Plan wartet auf Ihre Entscheidung.",
    failure: "Eine geplante Aufgabe ist fehlgeschlagen.",
  },
  fr: {
    completion: "Une réponse est prête.",
    approval: "Une demande d’approbation attend votre décision.",
    question: "Une question attend votre réponse.",
    plan: "Un plan attend votre décision.",
    failure: "Une tâche planifiée a échoué.",
  },
} satisfies Record<HelpLanguage, Record<"completion" | "approval" | "question" | "plan" | "failure", string>>;

export const windowsNotificationAppId = (testBuild: boolean) =>
  testBuild ? "engineering.ddp.vera.test" : "engineering.ddp.vera";

const escapeXmlText = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export function notificationOptions(
  kind: keyof (typeof copy)["en"],
  language: HelpLanguage,
  tag: string,
  platform: string,
): NotificationConstructorOptions {
  const body = copy[language][kind];
  return {
    title: "VERA",
    body,
    silent: true,
    id: tag,
    ...(platform === "win32" && {
      toastXml: `<toast launch="type=click&amp;tag=${tag}"><visual><binding template="ToastGeneric"><text>VERA</text><text>${escapeXmlText(body)}</text></binding></visual><audio silent="true"/></toast>`,
    }),
  };
}
