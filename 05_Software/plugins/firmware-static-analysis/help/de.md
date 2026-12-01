# Statische Firmware-Analyse

Mit diesem Plugin analysiert der Agent Ihre C/C++-Firmware statisch mit clang-tidy und dem Clang Static Analyzer und auf
Wunsch mit cppcheck als zweiter, unabhängiger Engine, in der Konfiguration, mit der das Projekt tatsächlich gebaut wird. Es liest die `compile_commands.json` des Projekts,
analysiert jede Quelldatei des Projekts und schreibt einen Laufordner unter `firmware-quality-results/` mit den
Befunden (Check, Ort, der Pfad des Analysators durch den Code, der Hash der Quelldatei), einer SARIF-Datei für andere
Werkzeuge, einem Bericht und Korrekturvorschlägen der Engine. Es listet jede Datei, die es nicht analysieren konnte,
mit dem Grund auf, sodass „keine Befunde“ nie eine nicht geparste Datei verbirgt.

## Was es braucht

- **Eine Compile-Datenbank** (`compile_commands.json`) aus dem eigenen Build des Projekts: CMake mit
  `CMAKE_EXPORT_COMPILE_COMMANDS`, ESP-IDF, Zephyr oder PlatformIO (`pio run -t compiledb`). Das Plugin baut nie.
- **clang-tidy 23.1.6 und cppcheck 2.22.0**, die VERA mit dem Skript des Plugins installiert (**Abhängigkeiten installieren**).
  Kein anderes Programm.
- Für Cross-Compiler die Toolchain auf der Festplatte; bei manchen (ESP-IDF 6) bittet der Agent, den Compiler einmal abzufragen.

## So verwenden Sie es

Der Agent verwendet den Skill `static-analysis-triage`.

- „Analysiere die Firmware in build/compile_commands.json und bewerte die Befunde.“
- „Führe das Sicherheitsprofil nur auf src/ aus.“
- „Vergleiche diese Analyse mit dem Lauf von gestern: Was ist neu?“
- „Welche Dateien konnten nicht analysiert werden und warum?“
- „Schlage die Korrektur der Engine für das verirrte Semikolon vor und wende sie an.“

## Risiko und Freigaben

Inspizieren, Analysieren, Vergleichen und Berichten sind als **Sicher** eingestuft: Sie lesen nur Ihre Quellen und
schreiben einen neuen Laufordner; der aufgezeichnete Build-Befehl läuft nie und keine Quelldatei wird geändert. Den
Compiler nach seinen Header-Ordnern zu fragen (`--query-driver`) ist als **Gerät schreiben** eingestuft und braucht
Ihre Freigabe, weil dabei dieser Compiler läuft. Eine Korrektur wird nur über das Bearbeitungswerkzeug von VERA
angewendet, das Ihrem Berechtigungsmodus folgt.

## Grenzen

- Windows x64 und Linux x64. Compiler im GCC- und Clang-Stil; MSVC (`cl`) und andere Compiler werden als nicht
  unterstützt gemeldet.
- clang versteht möglicherweise nicht jede herstellerspezifische GCC-Option oder Builtin-Funktion: Eine solche Datei
  wird als fehlgeschlagen und der Lauf als unvollständig geführt.
- Keine Befunde sind kein Beweis, dass die Firmware fehlerfrei ist, und das Plugin erhebt keinen MISRA-Konformitätsanspruch.
