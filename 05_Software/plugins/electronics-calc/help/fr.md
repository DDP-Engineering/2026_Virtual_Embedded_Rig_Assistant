# Calculs électroniques

Calculs électroniques fournit à l’agent une calculatrice pour les valeurs sur lesquelles repose une décision de conception, afin qu’il effectue le calcul au lieu de l’estimer. Elle couvre la loi d’Ohm, les résistances en série, en parallèle et de shunt, les valeurs normalisées des séries E, les ponts diviseurs, les constantes de temps RC, les filtres et les formes d’onde, les pertes dans les régulateurs linéaires, les résistances, les MOSFET, les diodes, les condensateurs et les inductances, les bilans de puissance, les convertisseurs abaisseurs et élévateurs, les résistances de tirage I2C, l’autonomie d’une batterie, les températures de jonction, de boîtier et de dissipateur avec la puissance ou la température ambiante maximale pour une limite de jonction, les réseaux de Foster transitoires avec impulsions uniques et trains d’impulsions, ainsi que l’analyse de tolérances au pire cas et par Monte Carlo. Chaque résultat indique ses unités, ses formules, ses hypothèses, ses limites et ses contrôles. Elle fonctionne hors ligne et ne touche à aucun matériel.

## Prérequis

- **elec-calc** : un script reposant sur la bibliothèque standard Python, installé automatiquement par **Installer les dépendances** sur la page du plugin. Rien n’est téléchargé.
- Les valeurs d’entrée avec leurs unités, idéalement avec la source dans la datasheet et les conditions de chacune. Les notations des schémas comme 4k7 ou 2R2 sont comprises. L’agent demande une valeur de datasheet manquante au lieu de l’inventer, de la lire sur une courbe ou de l’extrapoler à d’autres conditions ; lorsqu’une valeur peut être prise par défaut, comme un courant de repos de 0 A, le résultat nomme cette hypothèse.
- Aucun plugin, matériel ni configuration requis.

## Utilisation

- « Quelle résistance haute donne 3,3 V à partir de 5 V avec une résistance basse de 10 kΩ ? » (compétence `electronics-sizing`)
- « Combien le LDO dissipe-t-il avec 12 V en entrée, 3,3 V en sortie, 300 mA et un courant de repos de 5 mA ? »
- « La jonction du régulateur restera-t-elle sous 125 °C à 40 °C ambiants avec un thetaJA de 50 K/W sur une carte JEDEC 2s2p ? » (compétence `thermal-analysis`)
- « Quel dissipateur me faut-il pour 10 W à 50 °C ambiants ? »
- « Dimensionnez le convertisseur abaisseur de 12 V à 3,3 V sous 2 A avec 10 µH à 500 kHz, et choisissez des résistances normalisées pour son pont de contre-réaction. »
- « Quelles résistances de tirage conviennent à un bus I2C de 200 pF à 400 kHz ? »
- « Combien de temps tient une pile de 220 mAh avec 5 µA en veille et une impulsion de 20 mA pendant 1 s chaque minute ? »
- « Vérifiez la sortie du pont diviseur avec des résistances à 1 % et une entrée de 4,9 à 5,1 V, au pire cas et par Monte Carlo. »
- « Enregistrez ces calculs de l’étage de puissance dans un rapport. »

Un rapport va dans `electronics-results/<run-id>/` du banc de travail sous forme de `report.json` et `report.md` ; il n’écrase jamais une exécution existante. Dans un rapport, un calcul peut reprendre le résultat d’un calcul précédent, par exemple la dissipation d’un régulateur comme puissance de son estimation thermique.

## Risques et approbations

Toutes les commandes de ce plugin sont sûres et s’exécutent sans demander dans tous les modes d’autorisation, y compris Lecture seule. Les calculs lisent leur requête et ne modifient aucun fichier ; seul `report` crée un nouveau dossier de résultats dans le banc de travail. Il n’y a aucune commande de lecture appareil, d’écriture appareil ni irréversible.

## Limites

- Windows x64 et Linux x64. Vérifié sous Windows x64 ; pas encore exécuté sous Ubuntu x64 natif.
- L’analyse de tolérances accepte jusqu’à 6 sorties, 12 paramètres et 100 000 tirages Monte Carlo ; une grosse exécution peut prendre environ une minute. L’analyse des extrêmes ne trouve les extrêmes que là où une sortie est monotone par rapport à chaque paramètre, et le résultat indique où ce n’est pas le cas. Les limites sont vérifiées sur le pire cas, avec ou sans Monte Carlo.
- thetaJA n’est jamais combiné avec des résistances jonction-boîtier ; il décrit déjà tout le chemin sur sa carte de test (voir https://www.ti.com/lit/an/spra953d/spra953d.pdf).
- Convertisseurs en conduction continue uniquement ; le résultat indique quand l’ondulation en sort.
- Pas de certification thermique, de CFD ni de FEM, de réseaux de Cauer, d’impulsions de puissances différentes, d’estimation des pertes dans les noyaux magnétiques ni de dimensionnement d’isolement.
