# Netzqualität und Blindleistungskompensation

Netzqualität und Blindleistungskompensation gibt dem Agenten das integrierte VERA-Werkzeug `power_quality` für die Blindleistungskompensation an einer Verteilung. Es importiert P/Q/S- und Oberschwingungs-Messdateien in einem deklarierten Format und liefert je Netzszenario und gemessenem Intervall Wirkleistung und Grundschwingungs-Blindleistung, den Verschiebungsfaktor und den Gesamtleistungsfaktor unter Verzerrung, den kvar-Bedarf bis zu einem Ziel, eine feste oder automatische Anlage aus gleichen Stufen mit einem Vorschlag für die Regellogik, Überkompensation bei Schwachlast, Prüfungen von Kondensator, Verdrosselung, Kondensatorschütz und Stufenschutz gegen zitierte Katalogdaten sowie die Parallelresonanz gegen die gemessenen Oberschwingungsordnungen. Jedes Ergebnis nennt Quellen, Einheiten, Annahmen und Grenzen. Es schlägt vor; es schaltet nie eine Stufe und stellt keinen Regler ein.

## Voraussetzungen

- Keine Programme: Das Plugin bringt einen Skill mit, und der Agent nutzt das integrierte Werkzeug von VERA, das nur bei aktiviertem Plugin angeboten wird. Es gibt nichts zu installieren.
- Die Verteilung im elektrischen Projektmodell mit einem aktuellen Netzergebnis (Skill `network-sizing`), einer Messdatei oder beidem. Die Kurzschlussleistung für die Resonanzprüfung ist der Wert, den Sie angeben, sonst die des Netzergebnisses, sonst die des speisenden Transformators.
- Für Messungen: die CSV-Datei genau so, wie Ihr Netzanalysator oder Energiezähler sie exportiert (`;` oder `,`, Dezimalkomma, Ortszeit, Datum und Uhrzeit in getrennten Spalten und kWh/kvarh-Intervalldaten sind in Ordnung), beschrieben durch eine kleine Datei mit Verteilung, Intervall, Nennspannung sowie Spaltennamen und Einheiten. Was der Export nicht angibt (Vorzeichenkonventionen, Frequenz, ob Q die Grundschwingung ist), erhält einen Standardwert, den das Ergebnis als Annahme aufführt.
- Den Ziel-Leistungsfaktor aus Ihrem Tarif und, wenn bekannt, die Ausgänge des Reglers und die Leistung der nichtlinearen Verbraucher. Spannungstoleranz (10 %), Resonanzabstand (10 %) und Oberschwingungsschwelle (0,5 %) haben Standardwerte, die Sie ändern können. Zitierte Katalogdaten (Kondensatoren, Drosseln, Schütze, Schutz) für die Geräteprüfungen.

## Verwendung

- „Importieren Sie diesen Analysator-Export für die Hauptverteilung und zeigen Sie Verschiebungsfaktor und Gesamtleistungsfaktor.“ (Skill `power-factor-correction`)
- „Wie viele kvar brauche ich für 0,95 an dieser Verteilung, in jedem Szenario?“
- „Schlagen Sie eine feste oder automatische Anlage vor und erklären Sie warum, einschließlich Überkompensation bei der kleinsten Last.“
- „Prüfen Sie diese Kondensatoren, Drosseln und Schütze gegen den Katalog.“
- „Gerät die Anlage bei 20 MVA Kurzschlussleistung nahe einer gemessenen Oberschwingungsordnung in Resonanz?“
- „Der Analysator misst die Grundschwingungs-Blindleistung: Deklarieren Sie das in der Messdatei.“

Messdateien liegen in `electrical-automation-measurements/`, jedes Ergebnis in `electrical-automation-results/<run-id>/`; ein Ergebnis überschreibt nie ein früheres und gilt als veraltet, sobald sich das Modell ändert.

## Risiko und Freigaben

Das Werkzeug schreibt: In Sitzungen im Modus Nur lesen wird es nicht angeboten, und VERA fragt vor dem Speichern eines Ergebnisses oder einer Messdatei nach, wie bei jedem Schreiben einer Datei. Es ändert das Modell nicht, schaltet keine Kondensatorstufe und stellt keinen Regler ein. Es gibt keine Befehle der Stufen Gerät lesen, Gerät schreiben oder Irreversibel.

## Grenzen

- Windows x64 und Linux x64. Geprüft unter Windows x64 und WSL2; unter nativem Ubuntu x64 noch nicht ausgeführt.
- Vorläufige Ingenieurunterstützung: kein geprüfter Entwurf, keine Konformitätserklärung und kein vollständiger Netzqualitätsbericht. Kondensatoren korrigieren nur den Verschiebungsanteil.
- Standardwerte stehen in jedem Ergebnis als Annahmen. Ohne Oberschwingungsmessung oder ohne jede Kurzschlussleistung ist das Resonanzurteil unbekannt; nicht gemessene Ordnungen werden vermerkt, nicht beurteilt. Die Leistung einer Kondensator-Drossel-Paarung wird nur aus einer zitierten Tabelle akzeptiert.
- Kein Filterentwurf und keine Schalttransienten. Die Resonanz wird bei der maximalen Kurzschlussleistung und, wenn das Netzergebnis sie enthält, bei der minimalen geprüft.
