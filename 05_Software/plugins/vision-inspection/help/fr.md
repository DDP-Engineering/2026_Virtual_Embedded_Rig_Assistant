# Inspection visuelle

Ce plugin permet à l’agent d’inspecter des pièces dans des images de caméra avec une recette : des zones d’intérêt, la façon d’y trouver les objets et une règle pour chaque mesure - aire, nombre, diamètre, angle, position, distance ou niveau de gris moyen. Avec une calibration de la caméra et une image de référence d’un damier posé sur le montage, les mesures sont en millimètres sur le plan du montage. Chaque critère est réussi, échoué ou inconnu, et inconnu n’est jamais compté comme réussi. Sur un jeu d’images étiqueté, il indique la matrice de confusion et les taux de fausse acceptation et de faux rejet avec des intervalles à 95 %. Les résultats vont dans `vision-results/`.

## Ce qu’il faut

- **vision-inspect**, un script Python avec OpenCV que VERA installe lui-même avec **Installer les dépendances**.
- Des **images** des pièces, depuis des fichiers ou une capture du plugin vision-camera.
- Pour les millimètres : une **calibration** de la caméra (plugin vision-camera) et une **image de référence** d’un damier posé sur le montage, prise avec la même caméra fixe.
- Pour les taux d’erreur : un **fichier de jeu de données** qui étiquette chaque image good ou defect et la place dans le jeu tune ou test.

## Comment l’utiliser

L’agent utilise le skill `visual-inspection`.

- « Écris une recette qui vérifie les quatre trous de 8 mm de la plaque dans l’image a.png. »
- « Vérifie la recette, puis évalue-la sur good.png et bad.png et montre-moi l’image annotée. »
- « Évalue la recette sur les images tune de dataset.json. »
- « Évalue-la maintenant une seule fois sur le jeu test et donne-moi le taux de fausse acceptation. »
- « Compare les deux exécutions de recettes. »

## Risque et approbations

- **Sûr** (s’exécute sans demander) : toutes les opérations. Le plugin ne fait que lire des images et des fichiers du workbench et écrit un nouveau dossier de résultats.

Il ne commande aucune caméra, machine, éjecteur ni actionneur.

## Limites

- Windows x64 et Linux x64.
- Les mesures se font sur un plan : ni hauteur ni profondeur. Une pièce qui ne repose pas à plat sur le montage est mal mesurée.
- La précision dépend de l’échelle du pixel ; vérifiez-la sur des pièces de taille connue.
- Si les images de test sont réévaluées après une modification de la recette, le résultat est marqué `test-reused` : ces chiffres ne sont plus indépendants.
- Non fourni : modèles entraînés (prévus dans un plugin distinct), contrôles de couleur et actions machine selon un verdict.
