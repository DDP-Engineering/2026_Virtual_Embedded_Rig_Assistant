# Visuelle Prüfung

Mit diesem Plugin prüft der Agent Teile in Kamerabildern mit einem Rezept: Prüfbereiche, wie die Objekte darin gefunden werden, und eine Regel für jede Messung - Fläche, Anzahl, Durchmesser, Winkel, Position, Abstand oder mittlerer Grauwert. Mit einer Kamerakalibrierung und einem Referenzbild eines Schachbretts auf der Vorrichtung werden Maße in Millimetern auf der Ebene der Vorrichtung angegeben. Jedes Kriterium ist bestanden, nicht bestanden oder unbekannt, und unbekannt zählt nie als bestanden. Auf einem gelabelten Bildsatz meldet es die Konfusionsmatrix sowie die Falschannahme- und Falschrückweisungsraten mit 95-%-Intervallen. Die Ergebnisse landen in `vision-results/`.

## Was es braucht

- **vision-inspect**, ein Python-Skript mit OpenCV, das VERA mit **Abhängigkeiten installieren** selbst installiert.
- **Bilder** der Teile, aus Dateien oder aus einer Aufnahme des Plugins vision-camera.
- Für Millimeter: eine **Kalibrierung** der Kamera (Plugin vision-camera) und ein **Referenzbild** eines Schachbretts, das auf der Vorrichtung liegt, mit derselben fest montierten Kamera aufgenommen.
- Für Fehlerraten: eine **Datensatzdatei**, die jedes Bild als good oder defect kennzeichnet und dem Satz tune oder test zuordnet.

## So nutzen Sie es

Der Agent nutzt den Skill `visual-inspection`.

- „Schreibe ein Rezept, das die vier 8-mm-Bohrungen der Platte in Bild a.png prüft.“
- „Prüfe das Rezept, werte es dann auf good.png und bad.png aus und zeig mir das Overlay.“
- „Werte das Rezept auf den tune-Bildern von dataset.json aus.“
- „Werte es jetzt einmal auf dem test-Satz aus und nenne mir die Falschannahmerate.“
- „Vergleiche die beiden Rezeptläufe.“

## Risiko und Freigaben

- **Sicher** (läuft ohne Rückfrage): alle Operationen. Das Plugin liest nur Bilder und Dateien in der Workbench und schreibt einen neuen Ergebnisordner.

Es steuert keine Kamera, Maschine, keinen Auswerfer und keine Aktorik.

## Grenzen

- Windows x64 und Linux x64.
- Gemessen wird auf einer Ebene: keine Höhe oder Tiefe. Ein Teil, das nicht flach auf der Vorrichtung liegt, wird falsch gemessen.
- Die Genauigkeit hängt vom Pixelmaßstab ab; prüfen Sie sie an Teilen bekannter Größe.
- Werden die Testbilder nach einer Rezeptänderung erneut ausgewertet, wird das Ergebnis als `test-reused` markiert: Diese Zahlen sind nicht mehr unabhängig.
- Nicht enthalten: trainierte Modelle (in einem eigenen Plugin geplant), Farbprüfungen und Maschinenaktionen anhand eines Urteils.
