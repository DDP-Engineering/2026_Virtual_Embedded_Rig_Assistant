# MicroPython

Ce plugin permet à l’agent de travailler avec une carte qui exécute MicroPython 1.22 ou plus récent. Il liste les ports série, identifie le firmware de la carte, liste, lit et supprime ses fichiers, déploie des fichiers du banc de travail via des copies temporaires vérifiées (un projet entier en une exécution), installe des paquets micropython-lib, exécute un script du banc de travail depuis la RAM avec une échéance et un verdict réussi/échoué, capture la console et réinitialise la carte. Sur un ESP32 ou un Raspberry Pi Pico, l’agent peut aussi d’abord installer MicroPython sur la carte. Il n’y a pas de REPL interactif. Les résultats vont dans `arduino-iot-results/`.

## Prérequis

- **micropython-tool**, un script Python du plugin avec un mpremote épinglé, que VERA installe lui-même avec **Installer les dépendances**.
- Une carte connectée en série USB qui exécute déjà MicroPython 1.22 ou plus récent. Les autres firmwares, CircuitPython compris, sont refusés. Sur un ESP32, l’agent installe MicroPython avec le plugin **ESP32 esptool** (compétence `micropython-install`), ce qui efface la mémoire flash de la carte ; sur un Raspberry Pi Pico, il copie lui-même le firmware, sans le bouton BOOTSEL ; sur les autres cartes, utilisez l’outil du fabricant.
- Aucune configuration. L’installation de paquets nécessite un accès à Internet sur cet ordinateur.

## Utilisation

L’agent utilise les compétences `micropython-install`, `micropython-deploy` et `micropython-test-script`. Il désigne la carte par son port et par l’identité qu’affiche la liste des ports, et vous demande quelle carte se trouve derrière un pont USB-série.

- « Listez les ports série et identifiez la carte MicroPython sur COM5. »
- « Montrez les fichiers de /lib sur la carte et l’espace libre. »
- « Déployez app/sensor.py vers /lib/sensor.py sur la carte, puis redémarrez-la. »
- « Déployez tous les fichiers du dossier app sur la carte et installez le paquet aioble. »
- « Installez MicroPython sur l’ESP32 de COM14. »
- « Installez le dernier MicroPython sur le Raspberry Pi Pico de COM20. »
- « Écrivez un script qui balaie le bus I2C, exécutez-le sur la carte avec un délai de 30 secondes et donnez-moi le verdict. »
- « Capturez la console de la carte pendant 10 secondes après un redémarrage. »

## Risques et approbations

Presque toutes les opérations sur la carte interrompent le programme qu’elle exécute (Ctrl-C) ; l’agent le signale donc d’abord. Avec `--restart`, le programme redémarre ensuite.

- **Sûr** (exécuté sans demander) : liste des ports sans les ouvrir et résumé des dossiers d’exécution.
- **Lecture appareil** (demande en mode **Demander**, exécuté directement en mode **Modification auto**) : identification de la carte, liste et lecture des fichiers, capture de la console et réinitialisation de la carte, qui relance le programme enregistré.
- **Écriture appareil** (demande en modes **Demander** et **Modification auto**) : déploiement de fichiers, suppression d’un fichier, installation d’un paquet et exécution d’un script depuis la RAM. L’approbation est liée au hash de chaque fichier ; les fichiers d’un paquet sont vérifiés par rapport à l’index des paquets avant tout accès à la carte. Un script peut piloter les broches de la carte et tout ce qui y est câblé.
- **Irréversible** (demande, et vous tapez le mot de confirmation affiché sur la carte) : remplacement de boot.py ou main.py, qui s’exécutent à chaque démarrage ; un fichier défectueux peut bloquer l’accès au REPL jusqu’à la réinstallation du firmware. En mode **Contournement — accès complet**, cette opération s’exécute sans demander.

## Limites

- Windows x64 et Linux x64.
- Il n’y a pas de sauvegarde ni de restauration des fichiers de la carte.
- Arrêter ne termine que l’utilitaire sur votre ordinateur ; le code déjà en cours d’exécution sur la carte continue de tourner.
- VERA réserve le port série pour l’exécution.
