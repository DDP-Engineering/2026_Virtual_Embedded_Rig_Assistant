# CODESYS-Projektierung und Laborlaufzeit

Das CODESYS-Plugin arbeitet mit Ihrem eigenen CODESYS Development System 3.5 (SP19 oder neuer) unter Windows. Es prüft, importiert, exportiert und übersetzt ein Projekt und kann die Applikation auf einer CODESYS-Control-Soft-SPS in Ihrem Labor laden, starten und stoppen. CODESYS läuft ohne Fenster und nur mit dem festen Adapterskript des Plugins; der Agent schreibt nie ein Skript dafür. Ergebnisse landen in `electrical-automation-results/<run-id>/` im Workbench.

## Voraussetzungen

- **codesys-tool**: ein Skript, installiert über **Install dependencies** auf der Plugin-Seite.
- CODESYS Development System 3.5 SP19 oder neuer aus der Standarddistribution unter Program Files. Starten Sie es nach der Installation einmal selbst, damit es seine eigene Installation abschließt.
- Bei mehreren installierten CODESYS-Versionen oder Profilen: `codesys/environment.json` im Workbench mit der zu verwendenden Version und dem Profil.
- Für Download, Start und Stopp: eine in `lab/resources.json` deklarierte CODESYS-Control-Soft-SPS (Art `codesys-runtime`) mit Gateway, Host, Port und Gerätename sowie ihr Gerätebenutzer unter CODESYS-Gerätebenutzer in der Konfiguration dieses Plugins.

## Verwendung

- „Welches CODESYS habe ich, und welches Profil verwendest du?“
- „Prüfe pump-station.project und sag mir, welche Gerätebeschreibungen fehlen.“
- „Importiere die PLCopen-Datei des letzten SPS-Entwurfs in eine Kopie des Projekts und übersetze sie.“
- „Zeig mir die Übersetzungswarnungen mit Objekten und Zeilen.“
- „Lade diesen Build auf die Labor-Soft-SPS.“ Dann getrennt: „Starte sie.“ und später „Stoppe sie.“

## Risiko und Freigaben

- Discover, inspect, import, export und build sind sicher: CODESYS öffnet eine Kopie Ihres Projekts in einem neuen Laufordner, Ihre Projektdatei ändert sich also nie, und keine SPS wird kontaktiert. Ein Build lädt nie.
- Login liest von der Soft-SPS. Download, Start und Stopp ändern sie; jeder Aufruf braucht eine eigene Freigabe, und die Soft-SPS ist für den Aufruf reserviert.
- Download nimmt nur einen bestandenen Build mit unveränderten Dateien zu einer Laufzeit, die den deklarierten Gerätenamen meldet. Start verlangt genau diese Applikation auf der Laufzeit.
- Test führt einen plc-testing-Plan auf einer von Ihnen für Tests deklarierten Soft-SPS ohne Feld-E/A aus: Er setzt die Applikation je Szenario zurück, startet sie und schreibt nur Eingänge und Softwarebefehle, nie geforct. Er braucht eine eigene Freigabe.
- Stopp beendet CODESYS und alles, was es gestartet hat. Nichts wird wiederholt; nach einem unterbrochenen Download, Start oder Stopp ist der Zustand der Laufzeit bis zum nächsten Login unbekannt.

## Grenzen

- Nur Windows und nur die Standarddistribution von CODESYS; OEM-Ausgaben werden nicht gesucht.
- Nur Labor-Soft-SPSen (CODESYS Control Win oder Control for Linux SL).
- Importierte Objekte werden der Applikation hinzugefügt; ein Objekt mit vorhandenem Namen wird abgelehnt, sofern Sie nicht Ersetzen verlangen. Die importierte Kopie als Projekt zu übernehmen ist Ihr Schritt.
- Ein Build ist kein Test und keine Sicherheitsvalidierung.
- Verbinden Sie sich vor dem ersten Laufzeitaufruf einmal selbst in CODESYS mit der Laufzeit (Gateway hinzufügen, Zertifikat vertrauen, Gerätebenutzer anlegen) und speichern Sie diesen Gerätebenutzer in der Konfiguration dieses Plugins. Ein Laufzeitaufruf erhält ihn über seine Eingabe, und der Agent kann ihn mit `credential_get` lesen, wenn eine Aufgabe ihn braucht. VERA legt nie Gateways oder Benutzer an.
