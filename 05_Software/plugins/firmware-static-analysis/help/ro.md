# Analiză statică a firmware-ului

Acest plugin îi permite agentului să analizeze static firmware-ul tău C/C++ cu clang-tidy și Clang Static Analyzer și, la cerere,
cu cppcheck ca al doilea motor independent, în configurația în care proiectul este construit efectiv. Citește `compile_commands.json` al proiectului, analizează
fiecare fișier sursă al proiectului și scrie un folder de rulare în `firmware-quality-results/` cu finding-urile
(check, locație, traseul analizorului prin cod, hash-ul fișierului sursă), un fișier SARIF pentru alte unelte, un
raport și propuneri de fix ale motorului. Listează fiecare fișier pe care nu l-a putut analiza și motivul, astfel că
„fără finding-uri” nu ascunde niciodată un fișier neparsat.

## De ce are nevoie

- **O bază de compilare** (`compile_commands.json`) din build-ul propriu al proiectului: CMake cu
  `CMAKE_EXPORT_COMPILE_COMMANDS`, ESP-IDF, Zephyr sau PlatformIO (`pio run -t compiledb`). Pluginul nu face build.
- **clang-tidy 23.1.6 și cppcheck 2.22.0**, pe care VERA le instalează cu scriptul pluginului (**Instalează dependențele**).
  Niciun alt program.
- Pentru compilatoare încrucișate, toolchain-ul pe disc; pentru unele (ESP-IDF 6) agentul cere să interogheze o dată compilatorul.

## Cum îl folosești

Agentul folosește skill-ul `static-analysis-triage`.

- „Analizează firmware-ul din build/compile_commands.json și triază finding-urile.”
- „Rulează profilul de securitate doar pe src/.”
- „Compară analiza aceasta cu rularea de ieri: ce e nou?”
- „Ce fișiere nu au putut fi analizate și de ce?”
- „Propune fix-ul motorului pentru punctul și virgula rătăcit și aplică-l.”

## Risc și aprobări

Inspecția, analiza, comparația și raportul sunt clasificate **Sigur**: doar citesc sursele și scriu un nou folder de
rulare; comanda de build înregistrată nu rulează niciodată și niciun fișier sursă nu se modifică. Interogarea
compilatorului pentru folderele de headere (`--query-driver`) este clasificată **Scriere dispozitiv** și cere
aprobarea ta, pentru că rulează acel compilator. Un fix se aplică doar prin unealta de editare VERA, care urmează
modul tău de permisiuni.

## Limite

- Windows x64 și Linux x64. Compilatoare în stil GCC și Clang; MSVC (`cl`) și alte compilatoare sunt raportate ca
  nesuportate.
- clang poate să nu înțeleagă fiecare opțiune sau funcție builtin GCC specifică unui producător: un astfel de fișier
  apare ca eșuat, iar rularea ca incompletă.
- Lipsa finding-urilor nu dovedește că firmware-ul nu are defecte, iar pluginul nu declară conformitate MISRA.
