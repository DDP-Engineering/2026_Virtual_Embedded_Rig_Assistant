# USV- und Batterieauslegung

Mit diesem Plugin ermittelt der Agent, wie lange eine USV oder eine Batteriebank Ihre Lasten versorgt: Er bildet das Lastprofil aus den Lasten Ihres elektrischen Modells, liest die Entladetabellen des Batterieherstellers mit dem Abschnittsverfahren, prüft die Batterie gegen die USV (DC-Spannung, Abschaltspannung, Spitzenleistung und -strom, Ladegerät, Temperaturen), bemisst und reiht Kandidatenbatterien aus Ihrem Projekt oder einem Industriekatalog und vergleicht Systeme. Die Ergebnisse landen in `electrical-automation-results/` neben den anderen elektrischen Ergebnissen und veralten, wenn sich Lasten, Projekt oder Katalog ändern.

## Was es braucht

- **ups-sizing**, ein Python-Skript ohne zusätzliche Pakete, das VERA mit **Abhängigkeiten installieren** selbst installiert.
- **Eine Auslegungs-Projektdatei** (`vera-ups-project`): die Lastschritte, die geforderte Autonomie, Umgebungstemperatur, Alterungszustand und Auslegungsreserve, die Batterie- und USV-Werte aus ihren Datenblättern mit Quelle sowie die zu bewertenden Systeme oder Kandidaten.
- **Die Entladetabelle der Batterie** (Watt oder Ampere je Block oder Zelle für jede Dauer bis zu einer Entladeschlussspannung). Ohne sie ist die Abschätzung nur vorläufig.

## So wird es verwendet

Der Agent nutzt den Skill `ups-sizing`.

- „Wie lange hält die USV des Serverraums mit zwei Strängen?“
- „Wie viele Stränge dieser 12-V-Batterien brauche ich für 15 Minuten?“
- „Welche Batterie aus unserem Katalog passt zur 384-V-USV?“
- „Vergleiche einen und zwei Stränge.“

## Risiko und Freigaben

- **Sicher** (läuft ohne Rückfrage): jede Operation. Das Plugin liest Dateien der Workbench und schreibt einen neuen Ergebnisordner; es ändert nie Projekt, Modell oder Katalog und lädt, entlädt oder steuert nichts.

## Grenzen

Die Zahlen sind ingenieurmäßige Abschätzungen aus Ihren Daten, keine garantierte Autonomie. Fehlende Kurven, Wirkungsgrade oder Temperaturdaten machen die Abschätzung vorläufig und ein Bestehen „unbekannt“. Das Plugin legt weder BMS, Batterieschutz noch Ladeeinrichtung aus.
