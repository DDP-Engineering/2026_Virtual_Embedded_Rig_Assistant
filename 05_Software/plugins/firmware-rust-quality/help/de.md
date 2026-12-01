# Qualität von Rust-Firmware

Mit diesem Plugin prüft der Agent Embedded-Rust-Code mit clippy, dem Linter von Rust, und fuzzt `no_std`-Crates mit
cargo-fuzz. Das Profil **embedded** ergänzt die Lints, die auf einem Mikrocontroller zählen: Indizierung, die einen
Panic auslösen kann, `unwrap`, `expect` und `panic!`, Arithmetik, die überlaufen kann, und undokumentiertes `unsafe`.
Jeder Lauf führt jedes Paket als analysiert oder fehlgeschlagen auf, behält die Befunde mit dem Hash jeder Quelldatei
und lässt sich mit einem früheren Lauf vergleichen, sodass Sie sehen, was neu und was behoben ist. Der Agent kann die
von clippy selbst vorgeschlagenen Korrekturen nach Ihrer Zustimmung anwenden.

## Was es braucht

- **Rust, mit rustup installiert** (<https://rustup.rs>), danach `rustup component add clippy` und Ihr Ziel, zum
  Beispiel `rustup target add thumbv7em-none-eabihf`.
- **Eine Cargo.lock** im Projekt. Cargo läuft gesperrt und offline, während einer Prüfung wird also nichts aufgelöst
  oder heruntergeladen; der Agent lädt die gesperrten Abhängigkeiten zuerst mit **fetch** herunter, das Ihre Freigabe
  braucht.
- Für Fuzzing (nur Linux): `rustup toolchain install nightly`, `cargo install cargo-fuzz` und ein mit `cargo fuzz init`
  angelegter Fuzz-Ordner.

## So nutzen Sie es

Der Agent nutzt den Skill `rust-embedded-quality`.

- „Führe clippy mit dem Profil embedded für thumbv7em-none-eabihf auf dieser Firmware aus."
- „Welche clippy-Befunde sind seit dem letzten Lauf neu?"
- „Wende die von clippy vorgeschlagenen Korrekturen für src/lib.rs an."
- „Fuzze das Ziel des Frame-Parsers zwei Minuten lang und erkläre den Panic."

## Risiko und Freigaben

Untersuchen, Korrekturen auflisten, Vergleiche und Berichte sind **Sicher**. clippy, fetch, fuzz und reproduce sind
**Schreiben auf das Gerät** und brauchen Ihre Freigabe: Der Build führt Build-Skripte und Makros des Projekts auf diesem
Computer aus, und fetch nutzt das Netzwerk. cargo direkt auszuführen ist **Blockiert**.

## Grenzen

- Windows x64 und Linux x64 für clippy; Fuzzing nur unter Linux (WSL2 funktioniert).
- Keine Befunde bedeuten nicht, dass der Code korrekt ist.
