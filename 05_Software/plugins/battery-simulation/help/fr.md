# Simulation de cellule de batterie (PyBaMM)

Ce plugin permet à l’agent de simuler une cellule lithium-ion avec PyBaMM : comment évoluent sa tension, son état de charge et sa température sur un profil de charge, quand une limite de tension, de SOC ou de température l’arrête, comment le résultat varie dans un balayage et à quel point le modèle reproduit une décharge mesurée. Il peut simuler le profil par cellule d’une batterie dimensionnée avec battery-ups-sizing. Les résultats vont dans `electrical-automation-results/`, à côté des autres résultats électriques, et deviennent obsolètes lorsque le projet, le profil ou les données mesurées changent.

## Ce qu’il faut

- **cell-sim**, un script Python avec PyBaMM que VERA installe lui-même avec **Installer les dépendances**.
- **Un fichier de projet de simulation** (`vera-cell-simulation`) : le modèle, le jeu de paramètres et les éventuelles surcharges avec leur source, le SOC initial, la température ambiante, les limites et le profil.
- Le jeu de paramètres décrit la cellule sur laquelle il a été mesuré (ORegan2022 = LG M50, 5 Ah) et vaut dans son domaine déclaré (environ 25-27,5 °C, décharges jusqu’à C/2 avec DFN ou SPMe thermique concentré, sinon jusqu’à C/10) ; en dehors, un calcul est refusé, sauf si vous acceptez une extrapolation préliminaire.

## Utilisation

L’agent utilise la skill `cell-simulation`.

- « Simule la cellule LG M50 à C/2 depuis la pleine charge et montre-moi la tension et la température. »
- « Les cellules de la batterie d’onduleur dimensionnée restent-elles au-dessus de 3,0 V pendant 15 minutes ? »
- « Balaye la température ambiante de 25 à 27 °C. »
- « Compare la simulation à ma décharge mesurée à C/2. »

## Risque et approbations

- **Sûr** (s’exécute sans demander) : toutes les opérations. Le plugin lit des fichiers de l’espace de travail et écrit un nouveau dossier de résultats ; la télémétrie de PyBaMM est coupée, rien n’est téléchargé et aucune cellule ni aucun BMS n’est commandé.

## Limites

Une seule cellule est simulée ; une batterie est considérée comme faite de cellules identiques et équilibrées. Il n’y a pas de modèle de vieillissement : ni nombre de cycles ni durée de vie ne sont prédits. Un échec du solveur est signalé avec son diagnostic, jamais comme un résultat.
