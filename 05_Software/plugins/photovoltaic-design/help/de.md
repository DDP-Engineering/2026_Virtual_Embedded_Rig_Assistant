# Photovoltaik-Ertrag (pvlib)

Mit diesem Plugin schätzt der Agent, wie viel Energie eine PV-Anlage an einem Standort erzeugt: Er prüft die Wetterdaten, simuliert mit pvlib Stunde für Stunde die Leistung jedes Modulfelds und jedes Wechselrichters, zeigt die durch Wechselrichterbegrenzung verlorene Energie, prüft Stringspannungen und -ströme gegen die Datenblattgrenzen des Wechselrichters und vergleicht die Erzeugung mit den Lasten Ihres elektrischen Modells. Die Ergebnisse landen in `electrical-automation-results/` neben den anderen elektrischen Ergebnissen und veralten, wenn sich Lasten, Projekt oder Wetterdatei ändern.

## Was es braucht

- **pv-design**, ein Python-Skript mit pvlib, das VERA mit **Abhängigkeiten installieren** selbst installiert.
- **Eine Wetterdatei** im Workbench: eine EPW-Datei, eine PVGIS-TMY-JSON-Datei oder eine CSV mit `time,ghi,dni,dhi,temp_air[,wind_speed]`, deren Zeiten einen UTC-Versatz tragen. Das Plugin lädt nichts herunter; laden Sie sie selbst herunter (etwa von PVGIS) oder lassen Sie den Agenten sie mit Ihrer Zustimmung herunterladen.
- **Eine PV-Projektdatei** (`vera-pv-project`): der Standort, die Wetterdatei, die Modul- und Wechselrichterwerte aus den Datenblättern mit Quelle, die Modulfelder, die Verluste und für den Lastabgleich die Lasten des elektrischen Modells mit einem Tagesprofil.

## So verwenden Sie es

Der Agent nutzt den Skill `pv-yield`.

- „Prüfe die Wetterdatei von pv/roof.json."
- „Simuliere den Ertrag des Dachs und sag mir, wie viel begrenzt wird."
- „Vergleiche 2 Strings mit je 9 Modulen mit 1 String aus 18."
- „Wie viel der Bürolast kann das Dach decken?"

## Risiko und Freigaben

- **Sicher** (läuft ohne Nachfrage): alle Operationen. Das Plugin liest Dateien des Workbench und schreibt einen neuen Ergebnisordner; es ändert nie das Projekt, die Wetterdatei oder das elektrische Modell und steuert keinen Wechselrichter.

## Grenzen

Die Zahlen sind vorläufige Schätzungen für ein Wetterszenario, keine Ertragsgarantie. Verschattung geht nur als Verlustprozentsatz ein; ein fehlender Datenblattwert lässt seine Prüfung „nicht bewertet". Die Netzanschlussgenehmigung bleibt außerhalb des Plugins.
