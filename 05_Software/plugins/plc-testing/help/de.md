# SPS-Applikationstests

Das Plugin für SPS-Applikationstests prüft, was das SPS-Programm aus dem SPS-Projektierungs-Plugin tut. Ein Testplan beschreibt Szenarien: welche Eingänge sich ändern, wie lange gewartet wird und welche Ausgänge oder Zustände Sie erwarten. Der Plan ist an eine Version von Programm und E/A-Liste gebunden, läuft auf einem eingebauten Zyklussimulator oder auf einer CODESYS-Labor-Soft-SPS und erzeugt JSON-, JUnit- und Markdown-Berichte, die bis zu Ihren Anforderungen zurückverfolgt werden. Die Ergebnisse liegen in `electrical-automation-results/<run-id>/` der Workbench.

## Was es braucht

- **plc-test-tool**: ein Skript, das **Abhängigkeiten installieren** auf der Plugin-Seite einrichtet.
- Einen Lauf des SPS-Projektierungs-Plugins (Programm, Tag-Tabelle und E/A-Liste) oder einen Ordner mit eigenem Structured Text (`program/*.st`).
- Einen Testplan in der Workbench. Der Agent schreibt ihn mit Ihnen; ein Beispiel für die Zwei-Pumpen-Station liegt dem Plugin bei.
- Für Läufe auf einer Soft-SPS: das CODESYS-Plugin, einen bestandenen Build und eine Labor-Soft-SPS ohne Feld-E/A, die Sie für Tests deklariert haben.

## So verwenden Sie es

- „Schreibe Testszenarien für die Pumpstation: Automatik- und Handbetrieb, Wechselbetrieb, ein defekter Füllstandssensor und eine Pumpe ohne Laufrückmeldung.“ (Skill `plc-test-plans`)
- „Bereite den Testplan gegen den neuesten SPS-Entwurf vor und führe ihn im Simulator aus.“
- „Welche Anforderung ist noch nicht getestet?“
- „Führe den vorbereiteten Plan auf der Labor-Soft-SPS aus und gib mir den JUnit-Bericht.“

## Risiko und Freigaben

- Jeder plc-test-tool-Befehl ist sicher: Er liest Dateien und schreibt nur eigene Laufordner. Er kontaktiert nie eine SPS.
- Tests schreiben nur Eingänge und Softwarebefehle. Ausgänge werden nie geschrieben oder geforct.
- Ein Lauf auf einer Soft-SPS ist ein eigener Aufruf des CODESYS-Plugins und wird getrennt freigegeben, weil er die Soft-SPS verändert.

## Grenzen

- Der Simulator ist ein vereinfachtes Modell des erzeugten Structured Text. Ein Pass dort ist kein Zeitverhaltenstest auf einer echten SPS.
- Ändern sich Programm, Tags oder E/A-Liste, ist ein vorbereiteter Plan veraltet und muss neu vorbereitet werden.
- Gestoppte, zeitüberschrittene oder übersprungene Szenarien werden als unvollständig oder übersprungen gemeldet, nie als bestanden.
- Der Soft-SPS-Weg ist nur an einem Ersatz geprüft; TIA Portal und TwinCAT werden noch nicht unterstützt.
