# Fuzzing du firmware

Ce plugin permet à l’agent de fuzzer du code firmware qui se compile aussi pour votre ordinateur, comme un parseur de
messages ou un codec : libFuzzer lui fournit des millions d’entrées générées pendant qu’AddressSanitizer et
UndefinedBehaviorSanitizer surveillent les erreurs mémoire et les comportements indéfinis. Chaque exécution a un budget de
temps, de temps par entrée, de mémoire et de corpus. Un crash est conservé avec l’entrée qui le provoque, la pile, le
compilateur et les empreintes de vos sources, et l’agent peut le reproduire et réduire l’entrée à la plus petite qui
plante encore.

## Ce dont il a besoin

- **Un clang avec libFuzzer.** Sous Windows, **Installer les dépendances** télécharge la chaîne llvm-mingw épinglée.
  Sous Ubuntu, installez-le vous-même : `sudo apt install clang`.
- **Un harness** : un petit fichier C ou C++ avec `LLVMFuzzerTestOneInput` qui transmet les octets à votre module.
  L’agent peut l’écrire avec vous.
- En option, un dossier d’entrées réelles comme graines.

## Comment l’utiliser

L’agent utilise le skill `fuzz-portable-module`.

- « Fuzze le parseur TLV de src/tlv.c pendant 60 secondes. »
- « Écris un harness de fuzzing pour parse_frame et vérifie-le avant le build. »
- « Minimise cette entrée de crash et explique le défaut. »
- « J’ai corrigé le bug : l’ancienne entrée plante-t-elle encore ? »

## Risque et approbations

La vérification, le build et les rapports sont classés **Sûr**. L’exécution, la reproduction et la minimisation sont
classées **Écriture appareil** et demandent votre accord, car elles exécutent votre code sur cet ordinateur (jamais sur
un appareil ni sur le réseau). Exécuter clang directement est **Bloqué**.

## Limites

- Windows x64 et Linux x64. Uniquement du code qui se construit pour l’ordinateur : les modules avec des en-têtes de
  MCU, des adresses de registres ou de l’assembleur en ligne sont refusés.
- Sanitizers vérifiés : AddressSanitizer, et AddressSanitizer avec UndefinedBehaviorSanitizer. La détection de fuites
  est désactivée sous Windows.
- L’absence de crash dans un budget ne signifie pas que le code est correct.
