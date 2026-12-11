export const previewCopy = {
  en: {
    title: "Offline terminal preview",
    intro: "Send any message to play a sample response. You can edit your next draft while it streams.",
    keys: "Enter send  ·  Shift+Enter newline  ·  Esc stop replay  ·  Ctrl+C exit",
    you: "You",
    sample: "Sample",
    reply:
      "The demo board uses a 3.3 V supply. Its status LED is connected to GPIO 13. This is a fixed offline response for testing the terminal.",
    stopped: "Replay stopped",
    tty: "Open chat in an interactive terminal.",
    failed: "The terminal preview could not continue.",
  },
  ro: {
    title: "Prototip de terminal offline",
    intro:
      "Trimite un mesaj pentru un răspuns demonstrativ. Poți scrie următorul mesaj în timp ce apare răspunsul.",
    keys: "Enter trimite  ·  Shift+Enter rând nou  ·  Esc oprește redarea  ·  Ctrl+C ieșire",
    you: "Tu",
    sample: "Exemplu",
    reply:
      "Placa demonstrativă folosește o alimentare de 3,3 V. LED-ul de stare este conectat la GPIO 13. Acesta este un răspuns offline predefinit pentru testarea terminalului.",
    stopped: "Redare oprită",
    tty: "Deschide chat într-un terminal interactiv.",
    failed: "Prototipul de terminal nu a putut continua.",
  },
  de: {
    title: "Offline-Terminalvorschau",
    intro:
      "Sende eine Nachricht für eine Beispielantwort. Während sie erscheint, kannst du die nächste Nachricht schreiben.",
    keys: "Enter senden  ·  Shift+Enter neue Zeile  ·  Esc Wiedergabe stoppen  ·  Ctrl+C beenden",
    you: "Du",
    sample: "Beispiel",
    reply:
      "Die Beispielplatine wird mit 3,3 V versorgt. Ihre Status-LED ist an GPIO 13 angeschlossen. Dies ist eine feste Offline-Antwort zum Testen des Terminals.",
    stopped: "Wiedergabe gestoppt",
    tty: "Öffne chat in einem interaktiven Terminal.",
    failed: "Die Terminalvorschau konnte nicht fortgesetzt werden.",
  },
  fr: {
    title: "Aperçu du terminal hors ligne",
    intro:
      "Envoyez un message pour lire un exemple de réponse. Vous pouvez rédiger le suivant pendant la lecture.",
    keys: "Entrée envoyer  ·  Maj+Entrée nouvelle ligne  ·  Échap arrêter la lecture  ·  Ctrl+C quitter",
    you: "Vous",
    sample: "Exemple",
    reply:
      "La carte de démonstration utilise une alimentation de 3,3 V. Son voyant d’état est relié au GPIO 13. Cette réponse hors ligne est prédéfinie pour tester le terminal.",
    stopped: "Lecture arrêtée",
    tty: "Ouvrez chat dans un terminal interactif.",
    failed: "Impossible de poursuivre l’aperçu du terminal.",
  },
} as const;

export type PreviewLanguage = keyof typeof previewCopy;
