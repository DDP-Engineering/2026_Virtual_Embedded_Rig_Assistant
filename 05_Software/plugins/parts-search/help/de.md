# Bauteilsuche und Bauteilauswahl

Dieses Plugin hilft dem Agenten, elektronische Bauteile anhand von Belegen auszuwählen. Der Agent durchsucht die von Ihnen aktivierten Lieferantenkataloge (Mouser, DigiKey, TME, Farnell, Rutronik), mit Preisen für Ihre Menge, Bestand, Lebenszyklus und DigiKey-Alternativen, bestätigt kritische Werte im Datenblatt des Herstellers mit Seite und Testbedingungen und vergleicht die Kandidaten zuerst mit harten Anforderungen und dann mit Präferenzen. Er schreibt einen Vergleich, einen Einkaufsplan und eine vorgeschlagene Stückliste mit Alternativen in einen neuen Ordner unter `electronics-results/`. Nichts wird bestellt, und weder ein Schaltplan noch die Stückliste eines Projekts wird geändert.

## Voraussetzungen

- **parts-compare**, ein Python-Skript im Plugin, das VERA mit **Abhängigkeiten installieren** selbst installiert. Es vergleicht offline.
- **Lieferanten-Zugangsdaten** (`supplier-keys`): die API-Zugangsdaten jedes Lieferanten, den Sie durchsuchen möchten, mit der Region, die die Suchen verwenden. Legen Sie sie im Abschnitt **Konfiguration** der Plugin-Seite fest: Mouser (API-Schlüssel), DigiKey (Client-ID und Client-Secret), TME (API-Token und Anwendungsgeheimnis), Farnell (API-Schlüssel und Shop) und Rutronik (API-Schlüssel von Ihrem Rutronik-Ansprechpartner). Die Zugangsdaten bleiben im Zugangsdatenspeicher von VERA auf Ihrem Computer und werden nur an ihren Lieferanten gesendet; die Antworten der Lieferanten erreichen den Agenten so, wie sie gesendet wurden.
- **Webzugriff** in den **Einstellungen** eingeschaltet und das Plugin für die Workbench aktiviert. Die Suche wird nur angeboten, wenn beides eingeschaltet und mindestens ein Lieferant aktiviert ist.
- Keine Hardware und keine anderen Plugins.

## Verwendung

Der Agent verwendet den Skill `component-selection` für den Ablauf und `component-families` für die Prüfungen der einzelnen Bauteilfamilien (MOSFETs, Regler, Operationsverstärker, Widerstände, Kondensatoren, Dioden, Induktivitäten). Vor der Suche stimmt er die harten Anforderungen und Präferenzen mit Ihnen ab. Fehlende Angaben erhalten einen Standardwert, den der Vergleich unter **Annahmen** aufführt, damit die Arbeit nicht stehen bleibt.

- „Suchen Sie einen N-Kanal-MOSFET im SOT-23-Gehäuse, der 5 A bei 24 V mit 3,3-V-Gate-Ansteuerung schaltet, lieferbar für 500 Stück.“
- „Suchen Sie BSS806NE bei den aktivierten Lieferanten und zeigen Sie die Angebote für 1000 Stück.“
- „Vergleichen Sie diese drei LDOs für 3,3 V bei 300 mA aus 5 V, günstigste zuerst, für 500 Stück in EUR.“
- „Hat dieser MLCC bei 12 V DC-Bias noch 10 µF? Prüfen Sie das Datenblatt.“
- „Schlagen Sie einen pinkompatiblen Ersatz für den Regler auf der Platine vor und nennen Sie die Alternativen von DigiKey.“
- „Lesen Sie meine KiCad-Stückliste für 20 Platinen mit 5 % Ausschuss ein und beschaffen Sie jede Zeile.“

Der Vergleich reiht Bauteile, die nicht für neue Designs empfohlen, abgekündigt oder obsolet sind, nach aktiven ein und nennt die Risiken: Lebenszyklus, Bestand unter der Menge, nur ein Lieferant, Lieferzeit. Der Einkaufsplan bestellt eine größere Preisstaffel, wenn sie insgesamt weniger kostet, und teilt eine Bestellung auf Lieferanten auf, wenn keiner allein den Bestand hat. `bom.csv` ist UTF-8 und verwendet das Listentrennzeichen, das Ihre Windows-Regionseinstellungen Excel vorgeben (in vielen europäischen Einstellungen ein Semikolon mit Dezimalkomma).

## Risiko und Freigaben

Das Vergleichen von Kandidaten, das Entwerfen einer Anfrage und das Lesen oder Zusammenführen von Stücklisten sind als **Sicher** eingestuft: Sie laufen offline auf Ihrem Computer, öffnen keine Netzwerkverbindung, überschreiben nie etwas und laufen ohne Rückfrage. Eine Lieferantensuche sendet nur den Suchtext oder die Teilenummer, den Hersteller und den Wunsch nach Lagerware an die von Ihnen aktivierten Lieferanten.

## Grenzen

- Windows x64 und Linux x64.
- Jede Suche ist live, und VERA speichert kein Lieferantenergebnis. Angebote sind eine Momentaufnahme ohne Steuern und Versand.
- Lieferantenparameter gelten als unbestätigt, bis sie im Datenblatt geprüft sind. Werte aus Kurven oder gescannten Seiten müssen Sie selbst bestätigen.
- Die Alternativen und der Lagerfilter von DigiKey sowie die Währungen der Farnell-Shops folgen der veröffentlichten Dokumentation der Lieferanten und wurden nicht an den Live-Diensten geprüft.
- TME-Daten: powered by TME.eu Data; keine Gewähr für die Richtigkeit der Daten.
