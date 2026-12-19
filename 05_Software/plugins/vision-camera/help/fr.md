# Capture et calibration de caméra

Ce plugin permet à l’agent d’utiliser une caméra USB sur le banc : lister les caméras, en inspecter une, capturer un nombre limité d’images PNG sans perte, observer les LED d’une carte quelques secondes (allumées en continu, clignotantes avec leur fréquence et leur rapport cyclique, un motif de clignotement), imprimer une mire en damier à l’échelle exacte, calibrer la caméra et vérifier la calibration sur des vues qu’elle n’a pas vues. Chaque image porte l’identité de la caméra, les réglages relus et un contrôle de qualité (sombre, claire, écrêtée ou floue). Une calibration ne s’applique qu’aux images de la même caméra, résolution et mise au point. Les résultats vont dans `vision-results/`.

## Ce qu’il faut

- **camera**, un script Python avec OpenCV que VERA installe lui-même avec **Installer les dépendances**.
- **Une caméra USB** (UVC). Sous Windows le plugin utilise DirectShow, sous Linux Video4Linux2 ; WSL n’a pas de pilote de caméra.
- **Le registre du banc** `lab/resources.json` dans le workbench (obligatoire), qui déclare la caméra par son identifiant USB, par exemple `{"alias": "cam1", "kind": "camera", "resource": "usb:1d6c:0103"}`. `camera list` affiche les identifiants. La section **Configuration** de la page du plugin indique si le fichier est présent et valide.
- Une imprimante et un pied à coulisse pour la mire de calibration.

## Comment l’utiliser

L’agent utilise les skills `camera-capture` et `camera-calibration`.

- « Liste les caméras et déclare la webcam USB comme cam1. »
- « Inspecte cam1 et dis-moi quelles résolutions elle prend en charge. »
- « Capture 5 images de la carte en 1920x1080 avec la mise au point verrouillée. »
- « Observe la carte 8 secondes : quelles LED clignotent, et à quelle vitesse ? »
- « Crée une mire 9x6 à cases de 20 mm pour A4. »
- « Calibre cam1 à partir de cette capture et valide-la sur la deuxième capture. »
- « Corrige la distorsion des images de la capture X avec cette calibration. »

## Risque et approbations

- **Sûr** (s’exécute sans demander) : la mire, la calibration, la validation et la correction de distorsion, qui ne lisent que des images du workbench.
- **Lecture d’appareil** (demande en mode **Ask**, s’exécute seul en **Auto-edit**) : lister les caméras, en inspecter une, et une capture ou une observation avec les réglages automatiques de la caméra. Les images peuvent montrer des personnes ou la pièce.
- **Écriture d’appareil** (demande en **Ask** et **Auto-edit**) : une capture ou une observation qui règle l’exposition, le gain ou la mise au point (les valeurs précédentes sont restaurées et relues) et le nettoyage de VERA après une capture interrompue.

Une caméra n’est jamais choisie par son index : une caméra absente ou ambiguë est refusée. Rien n’est diffusé ni téléversé.

## Limites

- Windows x64 et Linux x64 ; la capture en direct est prouvée sous Windows avec une webcam USB, pas encore sur un Linux natif.
- Une caméra démarre souvent en 640x480. L’agent demande la plus grande résolution prise en charge pour les images qu’il regarde ; vous pouvez en nommer une, par exemple « en 1920x1080 ».
- Une capture compte au plus 200 images ; des images d’au plus 40 mégapixels. Une observation dure au plus 60 secondes et mesure jusqu’à 16 lumières.
- Une observation distingue les clignotements jusqu’à la moitié de la fréquence d’images de la caméra (environ 15 Hz pour une webcam à 30 i/s) ; les LED plus rapides ou gradées par MLI apparaissent trop rapides ou continues.
- Les valeurs des réglages sont celles que rapporte le pilote de la caméra, dans ses propres unités.
- La calibration couvre une caméra, une résolution et une mise au point. La validation vérifie le modèle de la caméra et la correction de distorsion sur un plan ; sans référence, elle ne peut pas vérifier une taille absolue.
- Non fourni : aperçu en direct, enregistrement vidéo, stéréo ou profondeur, inspection ou mesure de pièces.
