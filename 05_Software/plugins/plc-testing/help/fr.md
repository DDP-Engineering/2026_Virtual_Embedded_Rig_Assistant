# Tests d’applications automate

Le plugin de tests d’applications automate vérifie ce que fait le programme automate produit par le plugin d’ingénierie automate. Un plan de test décrit des scénarios : quelles entrées changent, combien de temps attendre et quelles sorties ou quels états vous attendez. Le plan est lié à une version du programme et de la liste d’E/S, s’exécute sur un simulateur de cycle intégré ou sur un automate logiciel CODESYS de labo, et produit des rapports JSON, JUnit et Markdown tracés jusqu’à vos exigences. Les résultats vont dans `electrical-automation-results/<run-id>/` du workbench.

## Ce qu’il faut

- **plc-test-tool** : un script installé par **Installer les dépendances** sur la page du plugin.
- Une exécution du plugin d’ingénierie automate (son programme, sa table de tags et sa liste d’E/S), ou un dossier de votre propre Structured Text (`program/*.st`).
- Un plan de test dans le workbench. L’agent l’écrit avec vous ; un exemple pour la station à deux pompes est fourni avec le plugin.
- Pour une exécution sur automate logiciel : le plugin CODESYS, une compilation réussie et un automate logiciel de labo sans E/S terrain, déclaré pour les tests.

## Comment l’utiliser

- « Écris des scénarios de test pour la station de pompage : mode automatique et manuel, alternance, capteur de niveau défaillant et pompe qui ne confirme pas sa marche. » (skill `plc-test-plans`)
- « Prépare le plan de test pour la dernière conception automate et exécute-le dans le simulateur. »
- « Quelle exigence n’est pas encore testée ? »
- « Exécute le plan préparé sur l’automate logiciel de labo et donne-moi le rapport JUnit. »

## Risques et approbations

- Toutes les commandes plc-test-tool sont sûres : elles lisent des fichiers et n’écrivent que leurs propres dossiers d’exécution. Elles ne contactent jamais un automate.
- Les tests n’écrivent que des entrées et des commandes logicielles. Les sorties ne sont jamais écrites ni forcées.
- Une exécution sur automate logiciel est un appel propre au plugin CODESYS, approuvé séparément car il modifie l’automate logiciel.

## Limites

- Le simulateur est un modèle simplifié du Structured Text généré. Un succès en simulation n’est pas un test de temps réel sur un automate.
- Quand le programme, les tags ou la liste d’E/S changent, un plan préparé est périmé et doit être préparé à nouveau.
- Les scénarios arrêtés, hors délai ou ignorés sont rapportés comme incomplets ou ignorés, jamais comme réussis.
- Le chemin automate logiciel n’est vérifié que sur un substitut ; TIA Portal et TwinCAT ne sont pas encore pris en charge.
