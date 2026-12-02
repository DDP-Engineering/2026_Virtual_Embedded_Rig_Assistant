# Ingénierie automate et E/S

Le plugin d’ingénierie automate transforme vos exigences automate en candidat d’ingénierie : une liste d’E/S rapprochée du modèle électrique du projet, un choix de CPU, de modules d’E/S et d’alimentation dans votre catalogue industriel, une table des tags, du Structured Text IEC 61131-3 et un fichier PLCopen XML. Les résultats vont dans `electrical-automation-results/<run-id>/` du banc de travail, avec la liste d’E/S que lit le plugin de mise en service.

## Ce dont il a besoin

- **plc-tool** : un script installé par **Installer les dépendances** sur la page du plugin.
- Le modèle électrique du projet (`electrical-automation-model.json`) avec l’automate, ses objets io, ses bornes, ses appareils de terrain et ses tags.
- Un catalogue industriel des CPU, modules d’E/S et alimentations automate que vous pouvez utiliser (catégories `plc-cpu`, `plc-io-module`, `plc-power-supply`), avec des valeurs confirmées.
- Une demande de conception dans le banc de travail. L’agent la rédige avec vous ; un exemple est fourni avec le plugin.

## Comment l’utiliser

- « Rédige une demande de conception automate pour la station à deux pompes à partir des exigences de docs/. » (skill `plc-design`)
- « Lance la conception automate et montre-moi la liste d’E/S et le choix des modules. »
- « Pourquoi aucun module d’entrées analogiques n’a été choisi ? »
- « J’ai modifié prg_main.st ; contrôle-le à nouveau. »
- « Contrôle le Structured Text que j’ai écrit dans conveyor/program. » (sans modèle ni catalogue ; rien n’est écrit)
- « Lis cet export PLCopen de l’outil du fabricant et dis-moi ce qui serait perdu. »
- « J’approuve le candidat en tant qu’ingénieur automatisme. »

## Risque et approbations

- Chaque commande plc-tool est sûre : elle lit des fichiers et n’écrit que son propre dossier d’exécution dans le banc de travail. Elle ne contacte jamais d’automate.
- Une approbation n’est enregistrée que telle que vous la déclarez, pour des fichiers qui ont passé le contrôle sans changement. Ce n’est pas une signature.

## Limites

- Seul du Structured Text dans le dialecte IEC 61131-3 est généré. Ladder, FBD et SFC ne sont pas générés.
- Le contrôle statique n’est pas une compilation de l’outil du fabricant et ne valide pas de fonction de sécurité. Le code hors de son analyseur est signalé comme non analysé, jamais comme réussi.
- PLCopen XML couvre un sous-ensemble repris : types de données, POU avec corps ST, variables globales et une tâche. Tout le reste est listé comme non repris.
- Seules les valeurs confirmées du catalogue décident d’un choix. Le catalogue d’exemple est fictif.
- Pas encore compilé ni testé dans un outil de fabricant ou un automate logiciel.
