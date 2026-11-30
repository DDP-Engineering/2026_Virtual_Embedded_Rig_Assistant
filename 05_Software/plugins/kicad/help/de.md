# KiCad-Schaltplan- und PCB-Analyse

KiCad-Schaltplan- und PCB-Analyse ermöglicht dem Agenten, KiCad-Projekte (Dateien ab KiCad 8) mit KiCad 10 zu analysieren, ohne sie zu ändern. Er liest die Blatthierarchie, Symbolinstanzen, Netze, Designvarianten, Platinenlagen, den Lagenaufbau, Statistiken und Netzklassen; führt ERC und DRC von KiCad aus und meldet jede Verletzung mit ihren Objekten und Positionen, Ausschlüsse getrennt; listet Fakten für das Review (Versorgungsbaum, Entkopplung, I2C-Pull-ups, Debug-Netze, Teile ohne MPN); und erzeugt eine Stückliste, die das Plugin parts-search importiert, Pinbelegungen mit C-Header für die Firmware, Vergleiche zwischen Revisionen, Prüf-, Fertigungs- (JLCPCB, PCBWay) und 3D-Exporte, jeweils geprüft, sowie die Jobsets des Projekts. KiCad läuft nur auf einer Kopie des Projekts. Jeder Lauf legt in der Workbench unter `electronics-results/` einen Ordner mit `result.json`, `report.md` und KiCads eigenen Dateien an; lange Ergebnisse liest der Agent seitenweise.

## Voraussetzungen

- **KiCad 10**, das Sie selbst von https://www.kicad.org/download/ installieren (unter Ubuntu aus dem KiCad-10-PPA). Verwenden Sie dann **Abhängigkeiten prüfen** auf der Plugin-Seite.
- **kicad-tool**: ein Skript im Plugin, das **Abhängigkeiten installieren** automatisch installiert.
- Ein KiCad-Projekt (eine `.kicad_pro`-, `.kicad_sch`- oder `.kicad_pcb`-Datei oder ihr Ordner) in der Workbench. Dateien aus KiCad 8 oder 9 laufen mit einer Warnung; Dateien älter als KiCad 8 oder neuer als KiCad 10 werden abgelehnt und müssen zuerst in KiCad 10 gespeichert werden.
- Keine benötigten Plugins und keine Konfigurationsparameter.

## Verwendung

- „Prüfen Sie den Schaltplan in hardware/sensor.“ (Skill `schematic-review`)
- „Führen Sie DRC auf der Platine aus und prüfen Sie die Übereinstimmung mit dem Schaltplan.“ (Skill `pcb-review`)
- „Erstellen Sie ein JLCPCB-Fertigungspaket der Platine.“
- „Schreiben Sie die Pinbelegung von U1 als C-Header für die Firmware.“
- „Was hat sich im Schaltplan seit dem letzten Commit geändert?“
- „Exportieren Sie die Stückliste mit der LCSC-Spalte für parts-search.“

Der Agent fragt nicht nach Optionen: fehlende Angaben erhalten Vorgaben (alle Kupferlagen für Gerber, Zonen vor dem DRC neu gefüllt, DNP-Teile nicht in Bestückungsdateien), die das Ergebnis als Annahmen nennt. Ein fehlendes Blatt oder eine nicht auflösbare Bibliothek ist eine Warnung, kein Abbruch. Bei einem Review hält der Agent die Befunde von KiCad von seinen eigenen Beobachtungen getrennt und kennzeichnet jede Beobachtung als Fakt oder Hypothese. Er erklärt ein Netz oder ein Bauteil nicht für ausreichend dimensioniert, ohne die elektrischen Anforderungen dahinter zu kennen. Null DRC-Verletzungen bestätigen weder die Funktion noch die Strombelastbarkeit, die Impedanz oder die Rückstrompfade.

## Risiko und Freigaben

- Sicher, läuft in jedem Berechtigungsmodus ohne Rückfrage: alle `kicad-tool`-Operationen. Sie arbeiten auf einer temporären Kopie und legen nur neue Laufordner an; das Projekt wird nie geändert, und ein Lauf, dessen Quellen sich zwischenzeitlich geändert haben, wird verworfen.
- Gesperrt: `kicad-cli` direkt auszuführen, außer für Version oder Hilfe, weil es Dateien im gelesenen Projektordner neu schreibt und ein Projekt speichern oder aktualisieren kann.

Es gibt keine Befehle zum Lesen oder Schreiben von Geräten und keine irreversiblen Befehle.

## Grenzen

- Windows x64 und Linux x64. Geprüft mit KiCad 10.0.8 unter Windows 11; natives Ubuntu x64 und ein Flatpak-KiCad sind nicht geprüft.
- Fertigungsvorlagen verwenden die öffentlichen Spaltennamen der Leiterplattenhersteller und keine Rotationskorrekturen; prüfen Sie die Bestückungsvorschau des Herstellers.
- Keine Änderungen an Schaltplan oder Platine (siehe das Plugin kicad-layout) und keine Aktualisierungen.
- Referenz: https://docs.kicad.org/10.0/en/cli/cli.html
