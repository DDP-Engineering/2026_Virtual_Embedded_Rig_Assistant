# Fuzzing firmware

Acest plugin îi permite agentului să facă fuzzing pe cod de firmware care se compilează și pentru calculatorul tău, cum
ar fi un parser de mesaje sau un codec: libFuzzer îi dă milioane de intrări generate, în timp ce AddressSanitizer și
UndefinedBehaviorSanitizer urmăresc erorile de memorie și comportamentul nedefinit. Fiecare rulare are un buget de timp,
de timp pe intrare, de memorie și de corpus. Un crash este păstrat cu intrarea care îl produce, stiva, compilatorul și
hash-urile surselor, iar agentul îl poate reproduce și poate micșora intrarea la cea mai mică ce încă produce crash-ul.

## De ce are nevoie

- **Un clang cu libFuzzer.** Pe Windows, **Instalează dependențele** descarcă toolchain-ul llvm-mingw fixat. Pe Ubuntu
  îl instalezi tu: `sudo apt install clang`.
- **Un harness**: un fișier C sau C++ mic cu `LLVMFuzzerTestOneInput`, care trimite octeții modulului tău. Agentul îl
  poate scrie împreună cu tine.
- Opțional, un folder cu intrări reale de exemplu, ca seed-uri.

## Cum îl folosești

Agentul folosește skill-ul `fuzz-portable-module`.

- „Fă fuzzing 60 de secunde pe parserul TLV din src/tlv.c.”
- „Scrie un harness de fuzzing pentru parse_frame și verifică-l înainte de build.”
- „Minimizează această intrare de crash și explică defectul.”
- „Am reparat bug-ul: vechea intrare mai produce crash?”

## Risc și aprobări

Verificarea, build-ul și rapoartele sunt clasificate **Sigur**. Rularea, reproducerea și minimizarea sunt clasificate
**Scriere dispozitiv** și cer aprobarea ta, pentru că rulează codul tău pe acest calculator (nu ating niciodată un
dispozitiv sau rețeaua). Rularea directă a clang este **Blocată**.

## Limite

- Windows x64 și Linux x64. Doar cod care se construiește pentru calculator: modulele cu headere de MCU, adrese de
  registre sau asamblare inline sunt refuzate.
- Sanitizere verificate: AddressSanitizer și AddressSanitizer cu UndefinedBehaviorSanitizer. Detectarea scurgerilor de
  memorie este oprită pe Windows.
- Lipsa crash-urilor într-un buget nu înseamnă că codul este corect.
