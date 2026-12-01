# Bewertung von Edge-Modellen (ONNX)

Mit diesem Plugin prüft und bewertet der Agent einen ONNX-Bildklassifikator auf der CPU Ihres Computers: was das Modell enthält, ob seine Vorverarbeitung stimmt (an Beispielen mit bekannten Ausgaben), wie oft es auf einem gelabelten Bildsatz einen Fehler annimmt oder ein gutes Teil zurückweist, wie schnell es läuft und wie eine int8-Version abschneidet. Es nutzt dieselben Bildsätze und Fehlerraten wie das Plugin Visuelle Prüfung, sodass ein Modell mit einem Rezept verglichen werden kann. Die Ergebnisse landen in `vision-results/`.

## Was es braucht

- **edge-infer**, ein Python-Skript mit ONNX Runtime, das VERA mit **Abhängigkeiten installieren** selbst installiert.
- **Das Modell** als eigenständige `.onnx`-Datei und eine **Modellspezifikation**, die angibt, wie ein Bild zur Eingabe des Modells wird und was seine Ausgaben bedeuten.
- Für die Prüfung der Vorverarbeitung: einige Bilder mit den Ausgaben, die Ihr Trainingswerkzeug für sie erzeugt hat.
- Für Fehlerraten: eine **Datensatzdatei**, die Bilder als good oder defect kennzeichnet und in tune und test aufteilt.

## So nutzen Sie es

Der Agent nutzt den Skill `model-evaluation`.

- „Prüfe model.onnx und nenne mir Eingänge und Ausgänge.“
- „Prüfe die Spezifikation mit den Beispielen in examples.json.“
- „Führe das Modell einmal auf dem test-Satz von dataset.json aus und nenne mir die Falschannahmerate.“
- „Vergleiche den Modelllauf mit dem Rezeptlauf.“
- „Miss das Modell mit einem Thread, erzeuge dann einen int8-Kandidaten und vergleiche beide.“

## Risiko und Freigaben

- **Sicher** (läuft ohne Rückfrage): alle Operationen. Das Plugin liest Dateien in der Workbench, führt das Modell auf der CPU aus und schreibt einen neuen Ergebnisordner; ein quantisierter Kandidat wird dort gespeichert.

Es trainiert nichts, lädt nichts herunter und steuert keine Kamera, Maschine oder Aktorik.

## Grenzen

- Windows x64 und Linux x64; nur CPU (keine GPU oder NPU).
- Nur Bildklassifikatoren; Detektions- und Segmentierungsmodelle werden noch nicht unterstützt.
- Modelle mit Gewichten in separaten Dateien oder mit eigenen Operatoren werden abgelehnt.
- Ein Benchmark beschreibt diesen Computer, nicht einen Raspberry Pi oder ein anderes Zielgerät.
