# Batteriezellen-Simulation (PyBaMM)

Mit diesem Plugin simuliert der Agent eine Lithium-Ionen-Zelle mit PyBaMM: wie sich Spannung, Ladezustand und Temperatur über ein Lastprofil entwickeln, wann eine Spannungs-, SOC- oder Temperaturgrenze sie stoppt, wie sich das Ergebnis über eine Variation ändert und wie gut das Modell zu einer gemessenen Entladung passt. Es kann das Profil je Zelle einer mit battery-ups-sizing ausgelegten Batterie simulieren. Die Ergebnisse landen in `electrical-automation-results/` neben den anderen elektrischen Ergebnissen und veralten, wenn sich Projekt, Profil oder Messdaten ändern.

## Was es braucht

- **cell-sim**, ein Python-Skript mit PyBaMM, das VERA mit **Abhängigkeiten installieren** selbst installiert.
- **Eine Simulations-Projektdatei** (`vera-cell-simulation`): Modell, Parametersatz und etwaige Überschreibungen mit Quelle, Anfangs-SOC, Umgebungstemperatur, Grenzen und Profil.
- Der Parametersatz beschreibt die Zelle, an der er gemessen wurde (ORegan2022 = LG M50, 5 Ah), und gilt in seinem erklärten Bereich (etwa 25-27,5 °C, Entladungen bis C/2 mit DFN oder SPMe konzentriert thermisch, sonst bis C/10); außerhalb wird ein Lauf abgelehnt, sofern Sie keine vorläufige Extrapolation akzeptieren.

## So wird es verwendet

Der Agent nutzt den Skill `cell-simulation`.

- „Simuliere die LG-M50-Zelle mit C/2 ab voll und zeige mir Spannung und Temperatur.“
- „Bleiben die Zellen der ausgelegten USV-Batterie 15 Minuten über 3,0 V?“
- „Variiere die Umgebungstemperatur von 25 bis 27 °C.“
- „Vergleiche die Simulation mit meiner gemessenen C/2-Entladung.“

## Risiko und Freigaben

- **Sicher** (läuft ohne Rückfrage): jede Operation. Das Plugin liest Dateien der Workbench und schreibt einen neuen Ergebnisordner; die PyBaMM-Telemetrie ist aus, es wird nichts heruntergeladen und keine Zelle und kein BMS gesteuert.

## Grenzen

Es wird eine Zelle simuliert; eine Batterie gilt als aus gleichen, ausgeglichenen Zellen bestehend. Es gibt kein Alterungsmodell, daher werden weder Zyklenzahl noch Lebensdauer vorhergesagt. Ein Solverfehler wird mit seiner Diagnose gemeldet, nie als Ergebnis.
