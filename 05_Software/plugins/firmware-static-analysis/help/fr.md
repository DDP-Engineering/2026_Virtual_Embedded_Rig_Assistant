# Analyse statique du firmware

Ce plugin permet à l’agent d’analyser statiquement votre firmware C/C++ avec clang-tidy et le Clang Static Analyzer et, sur
demande, cppcheck comme second moteur indépendant, dans la configuration avec laquelle le projet est réellement compilé. Il lit le `compile_commands.json` du projet,
analyse chaque fichier source du projet et écrit un dossier d’exécution dans `firmware-quality-results/` avec les
constats (check, emplacement, chemin de l’analyseur dans le code, empreinte du fichier source), un fichier SARIF pour
d’autres outils, un rapport et des correctifs proposés par le moteur. Il liste chaque fichier qu’il n’a pas pu
analyser et la raison, de sorte que « aucun constat » ne cache jamais un fichier non analysé.

## Ce dont il a besoin

- **Une base de compilation** (`compile_commands.json`) issue du build du projet : CMake avec
  `CMAKE_EXPORT_COMPILE_COMMANDS`, ESP-IDF, Zephyr ou PlatformIO (`pio run -t compiledb`). Le plugin ne compile jamais.
- **clang-tidy 23.1.6 et cppcheck 2.22.0**, que VERA installe avec le script du plugin (**Installer les dépendances**).
  Aucun autre programme.
- Pour les compilateurs croisés, la chaîne d’outils sur le disque ; pour certains (ESP-IDF 6), l’agent demande à interroger une fois le compilateur.

## Comment l’utiliser

L’agent utilise le skill `static-analysis-triage`.

- « Analyse le firmware de build/compile_commands.json et trie les constats. »
- « Exécute le profil sécurité uniquement sur src/. »
- « Compare cette analyse avec l’exécution d’hier : qu’est-ce qui est nouveau ? »
- « Quels fichiers n’ont pas pu être analysés, et pourquoi ? »
- « Propose le correctif du moteur pour le point-virgule égaré et applique-le. »

## Risque et approbations

L’inspection, l’analyse, la comparaison et le rapport sont classés **Sûr** : ils lisent seulement vos sources et
écrivent un nouveau dossier d’exécution ; la commande de build enregistrée ne s’exécute jamais et aucun fichier source
n’est modifié. Interroger le compilateur sur ses dossiers d’en-têtes (`--query-driver`) est classé **Écriture
appareil** et demande votre accord, car ce compilateur s’exécute. Un correctif n’est appliqué que par l’outil
d’édition de VERA, qui suit votre mode d’autorisation.

## Limites

- Windows x64 et Linux x64. Compilateurs de style GCC et Clang ; MSVC (`cl`) et les autres compilateurs sont signalés
  comme non pris en charge.
- clang peut ne pas comprendre chaque option ou fonction intégrée GCC propre à un fabricant : un tel fichier est
  indiqué en échec et l’exécution comme incomplète.
- L’absence de constats ne prouve pas que le firmware est sans défaut, et le plugin ne revendique aucune conformité MISRA.
