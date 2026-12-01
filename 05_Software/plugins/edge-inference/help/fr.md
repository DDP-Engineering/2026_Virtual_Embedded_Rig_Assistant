# Évaluation de modèles pour l’edge (ONNX)

Ce plugin permet à l’agent de vérifier et d’évaluer un classifieur d’images ONNX sur le processeur de votre ordinateur : ce que contient le modèle, si son prétraitement est correct (sur des exemples aux sorties connues), à quelle fréquence il accepte un défaut ou rejette une pièce bonne sur un jeu d’images étiqueté, à quelle vitesse il s’exécute et comment se compare une version int8. Il utilise les mêmes jeux d’images et taux d’erreur que le plugin Inspection visuelle, si bien qu’un modèle peut être comparé à une recette. Les résultats vont dans `vision-results/`.

## Ce qu’il faut

- **edge-infer**, un script Python avec ONNX Runtime que VERA installe lui-même avec **Installer les dépendances**.
- **Le modèle** sous forme de fichier `.onnx` autonome et une **spécification du modèle** qui indique comment une image devient l’entrée du modèle et ce que signifient ses sorties.
- Pour vérifier le prétraitement : quelques images avec les sorties que votre outil d’entraînement a produites pour elles.
- Pour les taux d’erreur : un **fichier de jeu de données** qui étiquette les images good ou defect et les répartit en tune et test.

## Comment l’utiliser

L’agent utilise le skill `model-evaluation`.

- « Inspecte model.onnx et donne-moi ses entrées et sorties. »
- « Vérifie la spécification avec les exemples de examples.json. »
- « Exécute le modèle une seule fois sur le jeu test de dataset.json et donne-moi le taux de fausse acceptation. »
- « Compare l’exécution du modèle à celle de la recette. »
- « Mesure le modèle avec un thread, puis crée un candidat int8 et compare-les. »

## Risque et approbations

- **Sûr** (s’exécute sans demander) : toutes les opérations. Le plugin lit des fichiers du workbench, exécute le modèle sur le CPU et écrit un nouveau dossier de résultats ; un candidat quantifié y est enregistré.

Il n’entraîne rien, ne télécharge rien et ne commande aucune caméra, machine ni actionneur.

## Limites

- Windows x64 et Linux x64 ; CPU uniquement (ni GPU ni NPU).
- Classifieurs d’images uniquement ; les modèles de détection et de segmentation ne sont pas encore pris en charge.
- Les modèles qui gardent leurs poids dans des fichiers séparés ou utilisent des opérateurs personnalisés sont refusés.
- Un benchmark décrit cet ordinateur, pas un Raspberry Pi ni un autre appareil cible.
