# Modbus (RTU und TCP)

Mit Modbus liest und schreibt der Agent eine SPS, einen Frequenzumrichter, einen Energiezähler oder einen Sensor über Modbus TCP oder Modbus RTU. Er identifiziert das Gerät, liest die Punkte, die ein Profil deklariert, zeichnet sie über die Zeit in eine CSV-Datei mit Statistik auf, vergleicht zwei Läufe innerhalb von Toleranzen und schreibt einen beschreibbaren Punkt innerhalb seiner Grenzen und liest ihn zurück. Die Ergebnisse landen in `electrical-automation-results/<run-id>/` in der Workbench.

## Was benötigt wird

- **modbus-tool**: ein Skript, das **Abhängigkeiten installieren** auf der Plugin-Seite installiert.
- `lab/resources.json` in der Workbench (Parameter `lab-resources`): ein Eintrag `modbus-device` mit Alias, Transport (`tcp` mit Host und Port oder `rtu` mit seriellem Port, Baudrate, Parität und Stoppbits) und Einheit; eine erwartete Identität (Hersteller, Produkt, Revision) ist optional und empfohlen. Der Abschnitt **Konfiguration** der Plugin-Seite zeigt, ob die Datei gültig ist.
- Ein Profil in der Workbench, das die Punkte des Geräts benennt: Tabelle, Adresse mit der Adressbasis der Dokumentation, Typ, Byte- und Wortreihenfolge, Skalierung, Einheit und für beschreibbare Punkte ihre Grenzen und ihre physische Wirkung. Ein Beispiel liegt dem Plugin bei.

## So wird es verwendet

- „Identifiziere das Gerät vfd.“ (Skill `modbus-devices`)
- „Schreibe ein Modbus-Profil für diesen Umrichter aus der Registertabelle in docs/vfd-manual.pdf.“ (Skill `modbus-profiles`)
- „Lies Ausgangsfrequenz und -strom von vfd.“
- „Zeichne die Ausgangsleistung eine Minute lang alle 500 ms auf.“
- „Vergleiche diese Aufzeichnung mit der von gestern.“
- „Setze den Drehzahlsollwert auf 25 Hz und bestätige ihn.“

## Risiko und Freigaben

- Sicher, läuft ohne Rückfrage: Beschreibung des Backends und eines Profils, Vergleich zweier Läufe und die Bereinigung durch VERA.
- Gerät lesen: das Gerät identifizieren, Punkte lesen und aufzeichnen (nur Leseanfragen).
- Gerät schreiben: einen Punkt schreiben und Register lesen, die sich beim Lesen löschen. Ein Punkt mit deklarierter physischer Wirkung (startet einen Motor, öffnet ein Ventil) wird erst geschrieben, nachdem der Agent dir die Wirkung genannt hat.

In den Modi Fragen und Automatisch bearbeiten fragt VERA vor jedem Lese- und Schreibbefehl am Gerät.

## Grenzen

- Windows x64 und Linux x64. Nur mit einem simulierten Gerät geprüft; noch kein echtes Gerät.
- Nur die Funktionscodes 1, 2, 3, 4, 5, 6, 16 und 43/14; kein Broadcast, kein Scan von Adressen oder Einheiten, keine Roh-Frames. Modbus ASCII, UDP und TLS werden nicht unterstützt.
- Ein Schreibvorgang wird einmal gesendet: Geht seine Antwort verloren, wurde er vielleicht ausgeführt und wird nicht wiederholt. Eine Aufzeichnung dauert höchstens 3500 s und 10000 Zyklen.
- Referenz: https://pymodbus.readthedocs.io/en/v3.16.2/
