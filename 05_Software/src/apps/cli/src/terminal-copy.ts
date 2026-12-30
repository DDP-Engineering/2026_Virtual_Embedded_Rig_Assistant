export const previewCopy = {
  en: {
    signIn:
      "Complete ChatGPT sign-in in your browser. If the browser cannot return, paste the final redirect URL here and press Enter (hidden input). Esc or Ctrl+C cancels.",
    browserFailed: "Could not open the sign-in page in your system browser.",
    loginFailed: "ChatGPT sign-in failed. Restart chat to try again.",
    callbackBusy: "Port 1455 is busy. Finish the other sign-in and try again.",
    loginTimeout: "ChatGPT sign-in timed out. Restart chat to try again.",
    missingModel:
      "The requested model is unavailable in this ChatGPT account. Omit --model to select an available model.",
    workbenchInUse:
      "This workbench is open in another VERA, the desktop app or another vera-cli. Close it there, then try again.",
    liveTitle: "Workbench chat",
    liveKeys: "Enter send  ·  Shift+Enter newline  ·  Esc cancel turn",
    working: "Working…",
    waiting: "Waiting for a decision. Press Esc to cancel this turn.",
    cancelled: "Turn cancelled",
    turnFailed: "Turn failed",
    promptTooLong:
      "This message is longer than {{limit}} characters and was not sent. Shorten it and press Enter again.",
    turnErrors: {
      "errors.OFFLINE": "Cannot reach the model provider. Retry.",
      "errors.PROVIDER": "The provider could not complete the request.",
      "errors.INTERNAL": "An internal application error occurred. Retry.",
      "errors.CONTEXT_LIMIT": "The context limit was reached.",
      "provider.auth": "Authentication failed. Check the saved credential in Providers settings.",
      "provider.timeout": "The model did not respond within {{seconds}} s.",
      "provider.context":
        "The provider rejected the context size. Reduce input or check the configured window.",
      "provider.requestTooLarge":
        "The provider rejected the request because it was too large. Try less text or fewer, smaller images.",
      "provider.modelUnavailable":
        "This session's model or provider is no longer available. Choose another model.",
      "provider.emptyReply":
        "The model returned no answer. Retry, or check this model's settings in Providers: a reasoning model may need a larger maximum output.",
    } as Record<string, string>,
    limit: "Turn limit reached",
    live: "Live chat",
    hostFailed: "Cannot open the workbench chat. Check the workbench and provider options.",
    hostLost: "The VERA app closed the connection, so the chat ended. Start it again with vera-cli chat.",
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
    signIn:
      "Finalizează autentificarea ChatGPT în browser. Dacă browserul nu revine, lipește aici adresa finală de redirecționare și apasă Enter (intrare ascunsă). Esc sau Ctrl+C anulează.",
    browserFailed: "Pagina de autentificare nu s-a putut deschide în browserul implicit.",
    loginFailed: "Autentificarea ChatGPT a eșuat. Repornește conversația pentru a reîncerca.",
    callbackBusy: "Portul 1455 este ocupat. Încheie cealaltă autentificare și reîncearcă.",
    loginTimeout: "Timpul de autentificare ChatGPT a expirat. Repornește conversația pentru a reîncerca.",
    missingModel:
      "Modelul solicitat este indisponibil în acest cont ChatGPT. Omite --model pentru a selecta un model disponibil.",
    workbenchInUse:
      "Acest workbench este deschis în alt VERA, aplicația desktop sau alt vera-cli. Închide-l acolo, apoi încearcă din nou.",
    liveTitle: "Conversație în workbench",
    liveKeys: "Enter trimite  ·  Shift+Enter rând nou  ·  Esc anulează tura",
    working: "Se procesează…",
    waiting: "Se așteaptă o decizie. Apasă Esc pentru a anula tura.",
    cancelled: "Tură anulată",
    turnFailed: "Tura a eșuat",
    promptTooLong:
      "Mesajul depășește {{limit}} de caractere și nu a fost trimis. Scurtează-l și apasă din nou Enter.",
    turnErrors: {
      "errors.OFFLINE": "Furnizorul modelului nu poate fi accesat. Reîncearcă.",
      "errors.PROVIDER": "Furnizorul nu a putut finaliza cererea.",
      "errors.INTERNAL": "A apărut o eroare internă a aplicației. Reîncearcă.",
      "errors.CONTEXT_LIMIT": "Limita contextului a fost atinsă.",
      "provider.auth": "Autentificare eșuată. Verifică datele salvate în setările furnizorilor.",
      "provider.timeout": "Modelul nu a răspuns în {{seconds}} s.",
      "provider.context":
        "Furnizorul a respins dimensiunea contextului. Redu intrarea sau verifică fereastra configurată.",
      "provider.requestTooLarge":
        "Furnizorul a refuzat cererea fiindcă este prea mare. Încearcă mai puțin text sau imagini mai puține și mai mici.",
      "provider.modelUnavailable":
        "Modelul sau furnizorul acestei sesiuni nu mai este disponibil. Alege alt model.",
      "provider.emptyReply":
        "Modelul nu a dat niciun răspuns. Reîncearcă sau verifică setările modelului în Furnizori: un model care raționează poate avea nevoie de o ieșire maximă mai mare.",
    } as Record<string, string>,
    limit: "Limita turei a fost atinsă",
    live: "Conversație cu modelul",
    hostFailed: "Conversația nu a putut porni. Verifică workbench-ul și opțiunile furnizorului.",
    hostLost:
      "Aplicația VERA a închis conexiunea, iar conversația s-a încheiat. Pornește-o din nou cu vera-cli chat.",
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
    signIn:
      "Schließe die ChatGPT-Anmeldung im Browser ab. Falls die Rückkehr fehlschlägt, füge die letzte Weiterleitungs-URL hier ein und drücke Enter (verdeckte Eingabe). Esc oder Strg+C bricht ab.",
    browserFailed: "Die Anmeldeseite konnte im Standardbrowser nicht geöffnet werden.",
    loginFailed: "Die ChatGPT-Anmeldung ist fehlgeschlagen. Starte den Chat erneut.",
    callbackBusy: "Port 1455 ist belegt. Schließe die andere Anmeldung ab und versuche es erneut.",
    loginTimeout: "Die Zeit für die ChatGPT-Anmeldung ist abgelaufen. Starte den Chat erneut.",
    missingModel:
      "Das angeforderte Modell ist für dieses ChatGPT-Konto nicht verfügbar. Lasse --model weg, um ein verfügbares Modell zu wählen.",
    workbenchInUse:
      "Diese Workbench ist in einem anderen VERA geöffnet, der Desktop-App oder einem anderen vera-cli. Schließen Sie sie dort und versuchen Sie es erneut.",
    liveTitle: "Workbench-Chat",
    liveKeys: "Enter senden  ·  Shift+Enter neue Zeile  ·  Esc Runde abbrechen",
    working: "In Arbeit…",
    waiting: "Eine Entscheidung steht aus. Esc bricht die Runde ab.",
    cancelled: "Runde abgebrochen",
    turnFailed: "Runde fehlgeschlagen",
    promptTooLong:
      "Diese Nachricht ist länger als {{limit}} Zeichen und wurde nicht gesendet. Kürze sie und drücke erneut Enter.",
    turnErrors: {
      "errors.OFFLINE": "Der Modellanbieter ist nicht erreichbar. Erneut versuchen.",
      "errors.PROVIDER": "Der Anbieter konnte die Anfrage nicht abschließen.",
      "errors.INTERNAL": "Ein interner Anwendungsfehler ist aufgetreten. Erneut versuchen.",
      "errors.CONTEXT_LIMIT": "Das Kontextlimit wurde erreicht.",
      "provider.auth":
        "Authentifizierung fehlgeschlagen. Gespeicherte Zugangsdaten in den Anbietereinstellungen prüfen.",
      "provider.timeout": "Das Modell hat nicht innerhalb von {{seconds}} s geantwortet.",
      "provider.context":
        "Der Anbieter hat die Kontextgröße abgelehnt. Eingabe reduzieren oder das konfigurierte Fenster prüfen.",
      "provider.requestTooLarge":
        "Der Anbieter hat die Anfrage abgelehnt, weil sie zu groß war. Versuchen Sie es mit weniger Text oder weniger und kleineren Bildern.",
      "provider.modelUnavailable":
        "Das Modell oder der Anbieter dieser Sitzung ist nicht mehr verfügbar. Wählen Sie ein anderes Modell.",
      "provider.emptyReply":
        "Das Modell hat keine Antwort geliefert. Versuchen Sie es erneut oder prüfen Sie die Einstellungen des Modells unter Anbieter: Ein Reasoning-Modell braucht eventuell eine größere maximale Ausgabe.",
    } as Record<string, string>,
    limit: "Rundenlimit erreicht",
    live: "Chat mit Modell",
    hostFailed: "Chat konnte nicht geöffnet werden. Prüfe Workbench und Anbieteroptionen.",
    hostLost:
      "Die VERA-App hat die Verbindung geschlossen, der Chat ist beendet. Starte ihn mit vera-cli chat neu.",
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
    signIn:
      "Terminez la connexion à ChatGPT dans votre navigateur. Si le navigateur ne revient pas, collez ici l’URL de redirection finale et appuyez sur Entrée (saisie masquée). Échap ou Ctrl+C annule la connexion.",
    browserFailed: "Impossible d’ouvrir la page de connexion dans le navigateur par défaut.",
    loginFailed: "La connexion à ChatGPT a échoué. Relancez la conversation pour réessayer.",
    callbackBusy: "Le port 1455 est occupé. Terminez l’autre connexion, puis réessayez.",
    loginTimeout: "Le délai de connexion à ChatGPT a expiré. Relancez la conversation pour réessayer.",
    missingModel:
      "Le modèle demandé est indisponible pour ce compte ChatGPT. Omettez --model pour sélectionner un modèle disponible.",
    workbenchInUse:
      "Ce workbench est ouvert dans un autre VERA, l’application de bureau ou un autre vera-cli. Fermez-le là-bas, puis réessayez.",
    liveTitle: "Conversation dans le workbench",
    liveKeys: "Entrée envoyer  ·  Maj+Entrée nouvelle ligne  ·  Échap annuler le tour",
    working: "En cours…",
    waiting: "En attente d’une décision. Échap annule le tour.",
    cancelled: "Tour annulé",
    turnFailed: "Échec du tour",
    promptTooLong:
      "Ce message dépasse {{limit}} caractères et n’a pas été envoyé. Raccourcissez-le, puis appuyez de nouveau sur Entrée.",
    turnErrors: {
      "errors.OFFLINE": "Impossible de joindre le fournisseur du modèle. Réessayez.",
      "errors.PROVIDER": "Le fournisseur n’a pas pu traiter la requête.",
      "errors.INTERNAL": "Une erreur interne de l’application s’est produite. Réessayez.",
      "errors.CONTEXT_LIMIT": "La limite de contexte a été atteinte.",
      "provider.auth":
        "Échec de l’authentification. Vérifiez l’identifiant enregistré dans les paramètres Fournisseurs.",
      "provider.timeout": "Le modèle n’a pas répondu dans un délai de {{seconds}} s.",
      "provider.context":
        "Le fournisseur a refusé la taille du contexte. Réduisez l’entrée ou vérifiez la fenêtre configurée.",
      "provider.requestTooLarge":
        "Le fournisseur a refusé la requête car elle est trop volumineuse. Essayez avec moins de texte ou des images moins nombreuses et plus petites.",
      "provider.modelUnavailable":
        "Le modèle ou le fournisseur de cette session n’est plus disponible. Choisissez un autre modèle.",
      "provider.emptyReply":
        "Le modèle n’a renvoyé aucune réponse. Réessayez ou vérifiez les réglages du modèle dans Fournisseurs : un modèle de raisonnement peut nécessiter une sortie maximale plus grande.",
    } as Record<string, string>,
    limit: "Limite du tour atteinte",
    live: "Conversation avec le modèle",
    hostFailed: "Impossible d’ouvrir la conversation. Vérifiez le workbench et le fournisseur.",
    hostLost:
      "L’application VERA a fermé la connexion ; la conversation est terminée. Relancez-la avec vera-cli chat.",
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

export interface TurnFailure {
  code?: unknown;
  messageKey?: unknown;
  params?: Record<string, string | number> | undefined;
}

export function turnFailureText(language: PreviewLanguage, failure?: TurnFailure): string {
  const copy = previewCopy[language];
  const code =
    typeof failure?.code === "string" && /^[A-Z][A-Z0-9_]{0,39}$/.test(failure.code)
      ? failure.code
      : undefined;
  const key = typeof failure?.messageKey === "string" ? failure.messageKey : undefined;
  const text = (key && copy.turnErrors[key]) ?? (code && copy.turnErrors[`errors.${code}`]);
  const reason = text
    ? text.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(failure?.params?.[name] ?? "?"))
    : code;
  return reason ? `${copy.turnFailed}: ${reason}` : copy.turnFailed;
}
