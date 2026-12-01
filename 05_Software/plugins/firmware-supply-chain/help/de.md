# Firmware-SBOM und Schwachstellen

Mit diesem Plugin listet der Agent die Software von Drittanbietern auf, die Ihr Firmware-Projekt verwendet, als
Software-Stückliste (SBOM) in den Formaten CycloneDX und SPDX, und prüft sie offline gegen eine Datenbank bekannter
Schwachstellen. Es liest Lock-Dateien und Manifeste (Conan, vcpkg, Python, Rust, Go, npm und weitere) mit Syft und
ergänzt die in `dependencies.lock` festgelegten ESP-IDF-Komponenten. Grype gleicht das SBOM mit einer
Schwachstellendatenbank ab, deren Erstellungszeit und Prüfsumme bei jedem Scan festgehalten werden. Es vergleicht auch
zwei SBOMs, zum Beispiel zwischen Releases.

## Was es braucht

- **Syft und Grype**, die **Abhängigkeiten installieren** in den fixierten Versionen herunterlädt. Kein anderes Programm.
- **Eine Schwachstellendatenbank**: Der Agent fragt vor dem Herunterladen (etwa 3,5 GB entpackt), oder Sie importieren
  ein von einem anderen Computer kopiertes Archiv. Sie liegt in Ihrem Benutzerordner, nicht in der Workbench.

## So verwenden Sie es

Der Agent verwendet den Skill `sbom-vulnerability-triage`.

- „Erzeuge ein SBOM dieses Projekts für Release 1.2.0.“
- „Welche bekannten Schwachstellen betreffen unsere Abhängigkeiten?“
- „Ist die Schwachstellendatenbank aktuell?“
- „Was hat sich seit dem letzten Release an den Abhängigkeiten geändert?“
- „Welche Teile der Firmware konnten nicht erfasst werden?“

## Risiko und Freigaben

Inspizieren, Erzeugen, Validieren, Scannen, Vergleichen und Berichten sind als **Sicher** eingestuft: Sie arbeiten
offline und schreiben einen neuen Laufordner; Quellen und Binärdateien werden nie hochgeladen und nichts wird
aktualisiert. Das Herunterladen der Datenbank (`db-update`, Netzwerk) und das Importieren eines Datenbankarchivs sind
als **Gerät schreiben** eingestuft und brauchen Ihre Freigabe. Syft oder Grype direkt auszuführen ist **Blockiert**.

## Grenzen

- Windows x64 und Linux x64.
- Firmware-Binärdateien ohne Paketmetadaten, PlatformIO-`lib_deps` und Zephyr-`west.yml` werden nicht erfasst; sie
  werden als solche aufgeführt.
- Eine Übereinstimmung über den Produktnamen (CPE) müssen Sie prüfen, eine Übereinstimmung beweist nicht, dass die
  Firmware angreifbar ist, und keine Übereinstimmung beweist nicht, dass es keine Schwachstelle gibt. Eine Datenbank,
  die älter als 7 Tage ist, ergibt nie ein Bestanden.
