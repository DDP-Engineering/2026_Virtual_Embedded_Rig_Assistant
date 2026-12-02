# SPS-Engineering und E/A

Das SPS-Engineering-Plugin macht aus Ihren SPS-Anforderungen einen Engineering-Kandidaten: eine E/A-Liste, abgeglichen mit dem elektrischen Projektmodell, eine Auswahl von CPU, E/A-Modulen und Stromversorgung aus Ihrem Industriekatalog, eine Tag-Tabelle, IEC 61131-3 Structured Text und eine PLCopen-XML-Datei. Die Ergebnisse liegen in `electrical-automation-results/<run-id>/` der Workbench, zusammen mit der E/A-Liste, die das Inbetriebnahme-Plugin liest.

## Was es braucht

- **plc-tool**: ein Skript, das **Abhängigkeiten installieren** auf der Plugin-Seite installiert.
- Das elektrische Projektmodell (`electrical-automation-model.json`) mit der SPS, ihren E/A-Objekten, Klemmen, Feldgeräten und Tags.
- Einen Industriekatalog mit den SPS-CPUs, E/A-Modulen und Stromversorgungen, die Sie verwenden dürfen (Kategorien `plc-cpu`, `plc-io-module`, `plc-power-supply`), mit bestätigten Werten.
- Eine Entwurfsanfrage in der Workbench. Der Agent schreibt sie mit Ihnen; ein Beispiel liegt dem Plugin bei.

## So verwenden Sie es

- „Entwirf eine SPS-Entwurfsanfrage für die Zweipumpenstation aus den Anforderungen in docs/." (Skill `plc-design`)
- „Führe den SPS-Entwurf aus und zeig mir die E/A-Liste und die Modulauswahl."
- „Warum wurde kein Analogeingangsmodul ausgewählt?"
- „Ich habe prg_main.st geändert; prüfe es erneut."
- „Prüfe den Structured Text, den ich in conveyor/program geschrieben habe." (ohne Modell oder Katalog; es wird nichts geschrieben)
- „Lies diesen PLCopen-Export aus dem Herstellerwerkzeug und sag mir, was verloren ginge."
- „Ich gebe den Kandidaten als Automatisierungsingenieur frei."

## Risiko und Freigaben

- Jeder plc-tool-Befehl ist sicher: Er liest Dateien und schreibt nur seinen eigenen Laufordner in der Workbench. Er kontaktiert nie eine SPS.
- Eine Freigabe wird nur so erfasst, wie Sie sie angeben, und nur für Dateien, die die Prüfung unverändert bestanden haben. Sie ist keine Unterschrift.

## Grenzen

- Erzeugt wird nur Structured Text im Dialekt IEC 61131-3. Kontaktplan, FBS und AS werden nicht erzeugt.
- Die statische Prüfung ist keine Herstellerkompilierung und validiert keine Sicherheitsfunktionen. Code außerhalb ihres Parsers wird als nicht analysiert gemeldet, nie als bestanden.
- PLCopen XML deckt eine abgebildete Teilmenge ab: Datentypen, POUs mit ST-Rumpf, globale Variablen und eine Task. Alles andere wird als nicht abgebildet aufgeführt.
- Nur bestätigte Katalogwerte entscheiden eine Auswahl. Der Beispielkatalog ist fiktiv.
- Noch nicht in einem Herstellerwerkzeug oder einer Soft-SPS kompiliert oder getestet.
