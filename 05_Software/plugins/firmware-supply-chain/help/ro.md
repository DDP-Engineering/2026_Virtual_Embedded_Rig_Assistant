# SBOM și vulnerabilități firmware

Acest plugin îi permite agentului să listeze software-ul terț folosit de proiectul tău de firmware, ca listă de
materiale software (SBOM) în formatele CycloneDX și SPDX, și să o verifice offline pe o bază de vulnerabilități
cunoscute. Citește fișiere lock și manifeste (Conan, vcpkg, Python, Rust, Go, npm și altele) cu Syft și adaugă
componentele ESP-IDF fixate în `dependencies.lock`. Grype compară SBOM-ul cu o bază de vulnerabilități al cărei moment
de build și checksum sunt înregistrate la fiecare scanare. Compară și două SBOM-uri, de exemplu între versiuni.

## De ce are nevoie

- **Syft și Grype**, pe care **Instalează dependențele** le descarcă la versiunile fixate. Niciun alt program.
- **O bază de vulnerabilități**: agentul cere aprobarea înainte de descărcare (circa 3,5 GB despachetată) sau imporți
  o arhivă copiată de pe alt calculator. Se păstrează în folderul tău de utilizator, nu în workbench.

## Cum îl folosești

Agentul folosește skill-ul `sbom-vulnerability-triage`.

- „Generează un SBOM al acestui proiect pentru versiunea 1.2.0.”
- „Ce vulnerabilități cunoscute afectează dependențele noastre?”
- „Baza de vulnerabilități este actuală?”
- „Ce s-a schimbat în dependențe de la ultima versiune?”
- „Ce părți ale firmware-ului nu au putut fi inventariate?”

## Risc și aprobări

Inspecția, generarea, validarea, scanarea, comparația și raportul sunt clasificate **Sigur**: lucrează offline și scriu
un nou folder de rulare; sursele și binarele nu sunt încărcate nicăieri și nu se face niciun upgrade. Descărcarea bazei
(`db-update`, rețea) și importul unei arhive a bazei sunt clasificate **Scriere dispozitiv** și cer aprobarea ta.
Rularea directă a Syft sau Grype este **Blocată**.

## Limite

- Windows x64 și Linux x64.
- Binarele de firmware fără metadate de pachet, `lib_deps` din PlatformIO și `west.yml` din Zephyr nu sunt
  inventariate; apar listate ca atare.
- O potrivire după numele produsului (CPE) trebuie verificată de tine, o potrivire nu dovedește că firmware-ul poate fi
  exploatat, iar lipsa potrivirilor nu dovedește lipsa vulnerabilităților. O bază mai veche de 7 zile nu dă niciodată pass.
