# Calitatea firmware-ului Rust

Acest plugin îi permite agentului să verifice cod Rust embedded cu clippy, linter-ul limbajului Rust, și să facă fuzzing
pe crate-uri `no_std` cu cargo-fuzz. Profilul **embedded** adaugă lint-urile care contează pe un microcontroler:
indexare care poate produce panic, `unwrap`, `expect` și `panic!`, aritmetică ce poate depăși și cod `unsafe`
nedocumentat. Fiecare rulare listează fiecare pachet ca analizat sau eșuat, păstrează finding-urile cu hash-ul fiecărui
fișier sursă și poate fi comparată cu o rulare anterioară, ca să vezi ce e nou și ce s-a rezolvat. Agentul poate aplica
fix-urile propuse chiar de clippy, după aprobarea ta.

## De ce are nevoie

- **Rust instalat cu rustup** (<https://rustup.rs>), apoi `rustup component add clippy` și ținta ta, de exemplu
  `rustup target add thumbv7em-none-eabihf`.
- **Un Cargo.lock** în proiect. Cargo rulează blocat și offline, deci nimic nu se rezolvă și nu se descarcă în timpul
  unei verificări; agentul descarcă mai întâi dependențele blocate cu **fetch**, care cere aprobarea ta.
- Pentru fuzzing (doar Linux): `rustup toolchain install nightly`, `cargo install cargo-fuzz` și un folder de fuzzing
  creat cu `cargo fuzz init`.

## Cum îl folosești

Agentul folosește skill-ul `rust-embedded-quality`.

- „Rulează clippy cu profilul embedded pe acest firmware pentru thumbv7em-none-eabihf."
- „Care finding-uri clippy sunt noi față de ultima rulare?"
- „Aplică fix-urile propuse de clippy pentru src/lib.rs."
- „Fă fuzzing pe ținta parserului de cadre două minute și explică panic-ul."

## Risc și aprobări

Inspecția, lista de fix-uri, comparațiile și rapoartele sunt **Sigure**. clippy, fetch, fuzz și reproduce sunt
**Scriere pe dispozitiv** și cer aprobarea ta: build-ul rulează scripturile de build și macro-urile proiectului pe acest
calculator, iar fetch folosește rețeaua. Rularea directă a cargo este **Blocată**.

## Limite

- Windows x64 și Linux x64 pentru clippy; fuzzing doar pe Linux (merge și în WSL2).
- Lipsa finding-urilor nu înseamnă că acel cod este corect.
