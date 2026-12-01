# Firmware-Fuzzing

Mit diesem Plugin fuzzt der Agent Firmware-Code, der sich auch für Ihren Computer übersetzen lässt, etwa einen
Nachrichtenparser oder einen Codec: libFuzzer füttert ihn mit Millionen erzeugter Eingaben, während AddressSanitizer und
UndefinedBehaviorSanitizer auf Speicherfehler und undefiniertes Verhalten achten. Jeder Lauf hat ein Budget für Zeit,
Zeit pro Eingabe, Speicher und Korpus. Ein Absturz wird mit der auslösenden Eingabe, dem Stack, dem Compiler und den
Hashes Ihrer Quellen festgehalten, und der Agent kann ihn reproduzieren und die Eingabe auf die kleinste verkürzen, die
noch abstürzt.

## Was es braucht

- **Ein clang mit libFuzzer.** Unter Windows lädt **Abhängigkeiten installieren** die fixierte llvm-mingw-Toolchain
  herunter. Unter Ubuntu installieren Sie es selbst: `sudo apt install clang`.
- **Einen Harness**: eine kleine C- oder C++-Datei mit `LLVMFuzzerTestOneInput`, die die Bytes an Ihr Modul übergibt.
  Der Agent kann ihn mit Ihnen schreiben.
- Optional einen Ordner mit echten Beispieleingaben als Seeds.

## So verwenden Sie es

Der Agent verwendet den Skill `fuzz-portable-module`.

- „Fuzze den TLV-Parser in src/tlv.c 60 Sekunden lang.“
- „Schreibe einen Fuzz-Harness für parse_frame und prüfe ihn vor dem Build.“
- „Minimiere diese Absturz-Eingabe und erkläre den Fehler.“
- „Ich habe den Fehler behoben: Stürzt die alte Eingabe noch ab?“

## Risiko und Freigaben

Prüfen, Bauen und Berichte sind als **Sicher** eingestuft. Ausführen, Reproduzieren und Minimieren sind als **Gerät
schreiben** eingestuft und brauchen Ihre Freigabe, weil dabei Ihr Code auf diesem Computer läuft (nie auf einem Gerät
oder im Netzwerk). clang direkt auszuführen ist **Blockiert**.

## Grenzen

- Windows x64 und Linux x64. Nur Code, der für den Computer baut: Module mit MCU-Headern, Registeradressen oder
  Inline-Assembler werden abgelehnt.
- Geprüfte Sanitizer: AddressSanitizer sowie AddressSanitizer mit UndefinedBehaviorSanitizer. Die Leck-Erkennung ist
  unter Windows aus.
- Kein Absturz innerhalb eines Budgets heißt nicht, dass der Code korrekt ist.
