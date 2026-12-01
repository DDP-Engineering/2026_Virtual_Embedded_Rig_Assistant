# Mise en service (FAT/SAT)

Le plugin de mise en service permet à l’agent d’exécuter des essais de réception en usine et sur site à partir d’un plan. Chaque étape est liée aux exigences, appareils, bornes, tags d’E/S et aux versions de l’application, de la documentation et de l’IHM testées. Les étapes automatiques passent par le plugin Modbus ou OPC UA, et leurs résultats sont conservés comme preuves. Les inspections, mesures et confirmations de l’opérateur sont enregistrées telles que vous les déclarez. Les résultats vont dans `electrical-automation-results/<run-id>/` du workbench.

## Ce qu’il lui faut

- **commissioning-tool** : un script installé par **Installer les dépendances** sur la page du plugin.
- Un plan et ses fichiers d’entrée dans le workbench : la liste d’E/S, l’identité de l’application et, en option, la liste des tags de l’IHM. Des exemples sont fournis avec le plugin.
- Pour les étapes automatiques : le plugin Modbus ou OPC UA, les appareils dans `lab/resources.json` (paramètre `lab-resources`) et leurs profils, dont les points portent les tags d’E/S.

## Comment l’utiliser

- « Écris un plan FAT pour la station de pompage à partir de la liste d’E/S et des exigences de docs/. » (skill `commissioning-plans`)
- « Vérifie le plan et démarre l’essai FAT. » (skill `commissioning-runs`)
- « Exécute l’étape suivante. »
- « Le contrôle du câblage est bon ; enregistre-le comme inspecteur FAT. »
- « Rédige le rapport FAT. »

## Risque et approbations

- Chaque commande de mise en service est sûre : elle vérifie le plan, tient le dossier de l’essai et affiche des commandes d’appareil, mais ne contacte jamais un appareil.
- Chaque commande d’appareil passe par le plugin Modbus ou OPC UA et demande l’approbation de ce plugin. Avant une écriture à effet physique (elle démarre un moteur, ouvre une vanne), l’agent vous indique l’effet.
- Les confirmations et validations ne sont enregistrées que telles que vous les déclarez. Ce ne sont pas des signatures.

## Limites

- Un stimulus n’écrit que des tags logiciels (commandes et consignes). Les entrées et sorties ne sont jamais forcées.
- Après une écriture dont la réponse a été perdue, le point reste dans un état inconnu jusqu’à sa relecture. Aucune écriture n’est répétée d’elle-même, et rien ne redémarre après Stop.
- Le rapport n’est ni un certificat ni une déclaration de conformité. Les non-conformités ouvertes restent visibles.
- Vérifié uniquement avec un simulateur Modbus local. Pas encore d’installation ni d’automate réels.
