# Catalogue industriel et sélection documentée

Catalogue industriel et sélection documentée permet à l’agent de choisir des équipements basse tension d’après les preuves du fabricant, et non de mémoire ni d’après le texte d’un distributeur. Il couvre les contacteurs, les disjoncteurs-moteurs, les relais thermiques, les fusibles, les différentiels, les parafoudres, les démarreurs progressifs, les variateurs, les modules d’automate et d’E/S et les accessoires. Les catalogues sont des fichiers du banc de travail qui tiennent la référence de commande du fabricant, la variante et les accessoires à part des SKU des distributeurs ; chaque paramètre est cité avec sa source, sa révision et sa page ou son tableau, dans ses conditions. L’agent sélectionne d’après vos exigences fermes, explique chaque élimination et indique ses sources, ses unités, ses hypothèses et ses limites. Il fonctionne hors ligne et ne touche à aucun matériel.

## Prérequis

- Aucun programme et rien à installer : le plugin n’en a pas. L’agent utilise les outils intégrés `industrial_catalog` et `industrial_catalog_import` de VERA, proposés uniquement tant que le plugin est activé.
- Un catalogue dans `electrical-automation-catalogs/` du banc de travail. L’agent peut importer le catalogue de départ, importer un tableau CSV, XLSX ou ODS que vous avez exporté de l’outil de sélection d’un fabricant, ou en écrire un à la main ; chacun est une écriture de fichier approuvée. Une entrée défectueuse est mise de côté avec un avertissement et le reste reste utilisable.
- Vos exigences. Quand une valeur dépend d’une condition que vous n’avez pas nommée, l’agent prend une valeur par défaut déclarée (la tension de la source du modèle, sinon 400 V ; AC-3 pour un contacteur) et vous le dit.
- Aucun plugin, matériel ni configuration requis.

## Utilisation

- « Importe le catalogue de départ et montre-moi ce qu’il couvre. » (skill `industrial-selection`)
- « Importe tables/contactors.xlsx comme catalogue de contacteurs Schneider Electric. »
- « Quels contacteurs du catalogue conviennent à un moteur de 4 kW sous 400 V en AC-3 avec une bobine 230 V ? »
- « Quels disjoncteurs-moteurs supportent 20 kA sous 400 V et se règlent sur 8,5 A ? »
- « Trouve LC1D09P7 et dis-moi si 394-9790 est une référence de commande ou un SKU de distributeur. »
- « Quels fusibles assurent une coordination de type 2 avec LC1D18P7 sous 400 V ? »
- « Quels autres contacteurs du catalogue satisfont aux valeurs assignées de LC1D09P7 ? »
- « J’ai vérifié les valeurs de la page du GV2ME14 : marque-les comme confirmées. »
- « Propose ce contacteur pour le modèle avec fabricant et référence de commande, le catalogue comme source. »

Chaque résultat est éligible, inconnu ou éliminé, et chaque valeur est citée avec ses conditions et sa source. Un prix plus bas, plus de stock ou un nom semblable ne rendent jamais deux articles équivalents. L’agent ne modifie jamais un catalogue sans votre approbation.

## Risques et approbations

`industrial_catalog` ne fait que lire des fichiers : il ne demande aucune approbation, ne consulte rien en direct et n’enregistre rien. `industrial_catalog_import` écrit un nouveau fichier de catalogue, ou marque confirmées des valeurs d’un catalogue, et demande une approbation comme toute écriture de fichier ; il ne remplace jamais un catalogue. Une modification du modèle qui enregistre votre choix (`electrical_model_change`) demande aussi une approbation. Rien n’est aspiré, commandé ni remplacé dans un schéma, et il n’y a aucune commande de lecture ou d’écriture d’appareil ni irréversible.

## Limites

- Windows x64 et Linux x64. Vérifié sous Windows x64 et WSL2 ; pas encore exécuté sous Ubuntu x64 natif.
- Les valeurs manquantes ou non confirmées restent inconnues et ne passent jamais. Une valeur importée ou extraite n’est pas vérifiée dans sa source et ne décide d’aucune exigence tant que vous ne l’avez pas confirmée.
- Les tableaux de coordination ne s’appliquent qu’aux produits exacts et aux conditions qu’ils nomment ; sinon la coordination reste inconnue. Un pouvoir de coupure cité seulement à une tension plus élevée est considéré valable à une tension plus basse, et une valeur assignée n’est déclassée qu’avec des facteurs de déclassement cités.
- Les équivalents satisfont aux valeurs assignées confirmées de la référence dans le même catalogue ; ce sont des candidats, pas des remplacements directs, et les seuils de déclenchement ne sont pas comparés.
- Le catalogue de départ est un petit échantillon de valeurs saisies depuis des pages produit publiques (lues le 15/11/2026), avec leurs conditions de licence ; il ne contient aucun catalogue fabricant complet, aucun tableau CEI ni tableau de coordination sous licence. Les fichiers BMEcat et ETIM ne sont pas importés : exportez les colonnes utiles en CSV ou XLSX.
- Les prix et stocks en direct viennent du plugin parts-search et ne sont que des informations commerciales. Une sélection est une proposition, pas une approbation de conception.
