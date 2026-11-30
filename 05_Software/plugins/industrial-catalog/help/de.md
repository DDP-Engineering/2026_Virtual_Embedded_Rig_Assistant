# Industriekatalog und dokumentierte Auswahl

Industriekatalog und dokumentierte Auswahl lässt den Agenten Niederspannungsgeräte anhand von Herstellernachweisen auswählen, statt aus dem Gedächtnis oder nach dem Produkttext eines Händlers. Abgedeckt sind Schütze, Motorschutzschalter, Überlastrelais, Sicherungen, FI-Schutzschalter, Überspannungsschutz, Sanftanlasser, Antriebe, SPS- und E/A-Module sowie Zubehör. Kataloge sind Dateien in der Workbench, die Bestellnummer des Herstellers, Variante und Zubehör getrennt von den Artikelnummern der Händler führen; jeder Parameter ist mit Quelle, Revision und Seite oder Tabelle unter seinen Bedingungen belegt. Der Agent wählt anhand Ihrer festen Anforderungen aus, erklärt jeden Ausschluss und nennt Quellen, Einheiten, Annahmen und Grenzen. Er läuft offline und berührt keine Hardware.

## Voraussetzungen

- Keine Programme und nichts zu installieren: Das Plugin hat keine. Der Agent nutzt die integrierten VERA-Werkzeuge `industrial_catalog` und `industrial_catalog_import`, die nur angeboten werden, solange das Plugin aktiviert ist.
- Ein Katalog in `electrical-automation-catalogs/` in der Workbench. Der Agent kann den Startkatalog importieren, eine CSV-, XLSX- oder ODS-Tabelle importieren, die Sie aus dem Auswahlwerkzeug eines Herstellers exportiert haben, oder einen Katalog von Hand schreiben; jedes davon ist ein freigegebener Dateischreibvorgang. Ein defekter Eintrag wird mit einer Warnung beiseitegelegt, der Rest bleibt nutzbar.
- Ihre Anforderungen. Hängt ein Wert von einer Bedingung ab, die Sie nicht genannt haben, nimmt der Agent eine genannte Vorgabe (die Spannung der Quelle des Modells, sonst 400 V; AC-3 für ein Schütz) und sagt es Ihnen.
- Keine benötigten Plugins, keine Hardware und keine Konfiguration.

## Verwendung

- „Importieren Sie den Startkatalog und zeigen Sie mir, was er abdeckt.“ (Skill `industrial-selection`)
- „Importieren Sie tables/contactors.xlsx als Katalog von Schützen von Schneider Electric.“
- „Welche Schütze im Katalog passen zu einem 4-kW-Motor mit 400 V in AC-3 und 230-V-Spule?“
- „Welche Motorschutzschalter beherrschen 20 kA bei 400 V und lassen sich auf 8,5 A einstellen?“
- „Finden Sie LC1D09P7 und sagen Sie mir, ob 394-9790 eine Bestellnummer oder eine Händler-Artikelnummer ist.“
- „Welche Sicherungen koordinieren Typ 2 mit LC1D18P7 bei 400 V?“
- „Welche anderen Schütze im Katalog erfüllen die Bemessungswerte von LC1D09P7?“
- „Ich habe die Werte der Seite von GV2ME14 geprüft: Markieren Sie sie als bestätigt.“
- „Schlagen Sie dieses Schütz für das Modell mit Hersteller und Bestellnummer vor, mit dem Katalog als Quelle.“

Jedes Ergebnis lautet geeignet, unbekannt oder ausgeschlossen, und jeder Wert wird mit seinen Bedingungen und seiner Quelle zitiert. Ein niedrigerer Preis, mehr Lagerbestand oder ein ähnlicher Name machen zwei Artikel nie gleichwertig. Der Agent ändert einen Katalog nie ohne Ihre Freigabe.

## Risiko und Freigaben

`industrial_catalog` liest nur Dateien: Es verlangt keine Freigabe, schlägt nichts live nach und speichert nichts. `industrial_catalog_import` schreibt eine neue Katalogdatei oder markiert Werte eines Katalogs als bestätigt und verlangt eine Freigabe wie jeder Dateischreibvorgang; es ersetzt nie einen Katalog. Eine Modelländerung, die Ihre Wahl festhält (`electrical_model_change`), verlangt ebenfalls eine Freigabe. Nichts wird von Webseiten abgegriffen, bestellt oder in einem Schaltplan ersetzt; es gibt keine Befehle der Stufen Gerät lesen, Gerät schreiben oder Irreversibel.

## Grenzen

- Windows x64 und Linux x64. Geprüft unter Windows x64 und WSL2; unter nativem Ubuntu x64 noch nicht ausgeführt.
- Fehlende oder unbestätigte Werte bleiben unbekannt und gelten nie als bestanden. Ein importierter oder extrahierter Wert ist nicht gegen die Quelle geprüft und entscheidet über keine Anforderung, bis Sie ihn bestätigen.
- Koordinationstabellen gelten nur für die genauen Produkte und Bedingungen, die sie nennen; sonst bleibt die Koordination unbekannt. Ein nur bei höherer Spannung genanntes Schaltvermögen gilt auch bei niedrigerer, und ein Bemessungswert wird nur mit genannten Minderungsfaktoren gemindert.
- Äquivalente erfüllen die bestätigten Bemessungswerte der Referenz im selben Katalog; sie sind Kandidaten, kein direkter Ersatz, und Auslösepunkte werden nicht verglichen.
- Der Startkatalog ist eine kleine Auswahl von Werten, die von öffentlichen Produktseiten abgetippt wurden (gelesen am 15.11.2026), mit ihren Lizenzbedingungen; er enthält keinen vollständigen Herstellerkatalog, keine IEC-Tabellen und keine lizenzierten Koordinationstabellen. BMEcat- und ETIM-Dateien werden nicht importiert: Exportieren Sie die benötigten Spalten als CSV oder XLSX.
- Live-Preise und Lagerbestände kommen vom Plugin parts-search und sind nur kommerzielle Informationen. Eine Auswahl ist ein Vorschlag, keine Designfreigabe.
