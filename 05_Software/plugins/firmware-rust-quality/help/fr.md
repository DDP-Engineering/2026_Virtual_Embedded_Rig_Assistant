# Qualité du firmware Rust

Ce plugin permet à l’agent de vérifier du code Rust embarqué avec clippy, le linter de Rust, et de fuzzer des crates
`no_std` avec cargo-fuzz. Le profil **embedded** ajoute les lints qui comptent sur un microcontrôleur : indexation
pouvant provoquer un panic, `unwrap`, `expect` et `panic!`, arithmétique pouvant déborder et `unsafe` non documenté.
Chaque exécution liste chaque paquet comme analysé ou en échec, conserve les constats avec l’empreinte de chaque fichier
source et peut être comparée à une exécution précédente pour voir ce qui est nouveau et ce qui est corrigé. L’agent peut
appliquer les correctifs proposés par clippy lui-même, après votre accord.

## Ce qu’il faut

- **Rust installé avec rustup** (<https://rustup.rs>), puis `rustup component add clippy` et votre cible, par exemple
  `rustup target add thumbv7em-none-eabihf`.
- **Un Cargo.lock** dans le projet. Cargo s’exécute verrouillé et hors ligne : rien n’est résolu ni téléchargé pendant
  une vérification ; l’agent télécharge d’abord les dépendances verrouillées avec **fetch**, qui demande votre accord.
- Pour le fuzzing (Linux uniquement) : `rustup toolchain install nightly`, `cargo install cargo-fuzz` et un dossier de
  fuzzing créé avec `cargo fuzz init`.

## Comment l’utiliser

L’agent utilise le skill `rust-embedded-quality`.

- « Lance clippy avec le profil embedded sur ce firmware pour thumbv7em-none-eabihf. »
- « Quels constats clippy sont nouveaux depuis la dernière exécution ? »
- « Applique les correctifs proposés par clippy pour src/lib.rs. »
- « Fuzze la cible du parseur de trames pendant deux minutes et explique le panic. »

## Risque et accords

L’inspection, la liste des correctifs, les comparaisons et les rapports sont **Sûrs**. clippy, fetch, fuzz et reproduce
sont **Écriture sur l’appareil** et demandent votre accord : la compilation exécute les scripts de build et les macros du
projet sur cet ordinateur, et fetch utilise le réseau. Exécuter cargo directement est **Bloqué**.

## Limites

- Windows x64 et Linux x64 pour clippy ; fuzzing sous Linux uniquement (WSL2 fonctionne).
- L’absence de constats ne signifie pas que le code est correct.
