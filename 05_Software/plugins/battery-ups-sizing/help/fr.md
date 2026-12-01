# Dimensionnement d’onduleur et de batterie

Ce plugin permet à l’agent de calculer combien de temps un onduleur ou un parc de batteries alimente vos charges : il établit le profil de charge à partir des charges de votre modèle électrique, lit les tables de décharge du fabricant de la batterie par la méthode des sections, vérifie la batterie face à l’onduleur (tension DC, tension d’arrêt, puissance et courant de pointe, chargeur, températures), dimensionne et classe des batteries candidates de votre projet ou d’un catalogue industriel et compare des systèmes. Les résultats vont dans `electrical-automation-results/`, à côté des autres résultats électriques, et deviennent obsolètes lorsque les charges, le projet ou le catalogue changent.

## Ce qu’il faut

- **ups-sizing**, un script Python sans paquet supplémentaire que VERA installe lui-même avec **Installer les dépendances**.
- **Un fichier de projet** (`vera-ups-project`) : les étapes de charge, l’autonomie exigée, la température ambiante, l’état de santé et la marge de conception, les valeurs de la batterie et de l’onduleur tirées de leurs fiches techniques avec leur source, et les systèmes ou candidats à évaluer.
- **La table de décharge de la batterie** (watts ou ampères par bloc ou par élément pour chaque durée jusqu’à une tension de fin). Sans elle, l’estimation n’est que préliminaire.

## Utilisation

L’agent utilise la skill `ups-sizing`.

- « Combien de temps tient l’onduleur de la salle serveurs avec deux chaînes ? »
- « Combien de chaînes de ces batteries 12 V me faut-il pour 15 minutes ? »
- « Quelle batterie de notre catalogue convient à l’onduleur 384 V ? »
- « Compare une et deux chaînes. »

## Risque et approbations

- **Sûr** (s’exécute sans demander) : toutes les opérations. Le plugin lit des fichiers de l’espace de travail et écrit un nouveau dossier de résultats ; il ne modifie jamais le projet, le modèle ni un catalogue, et ne charge, ne décharge ni ne commande rien.

## Limites

Les chiffres sont des estimations d’ingénierie à partir de vos données, pas une autonomie garantie. L’absence de courbes, de rendement ou de données de température rend l’estimation préliminaire et une réussite « inconnue ». Le plugin ne conçoit ni le BMS, ni la protection de la batterie, ni l’installation de charge.
