# Conception mécanique FreeCAD

Ce plugin permet à l’agent de concevoir et de contrôler des pièces mécaniques avec FreeCAD. Il réalise toute pièce à partir d’un script FreeCAD que l’agent écrit pour vous, avec vos cotes comme paramètres, et modifie de la même façon les modèles existants. Il génère aussi un boîtier paramétrique pour une carte (fond, parois, entretoises aux trous de fixation, découpes de connecteurs, couvercle) ou une équerre en L, contrôle chaque cote par rapport à des valeurs calculées à partir de vos chiffres, inspecte et valide des modèles FreeCAD et STEP, change des paramètres sur une copie, exporte en STEP, STL, BREP ou en dessin SVG A3 et compare deux modèles. Chaque exécution écrit un nouveau dossier sous `mechanical-results/` avec un fichier de résultat, un rapport et, pour un modèle nouveau ou modifié, un candidat FCStd, son STEP, un dessin et des images. L’agent regarde les images avant de rendre compte, si votre modèle d’IA peut voir les images.

## Ce dont il a besoin

- **FreeCAD 1.1 ou 26.3.** Sous Windows, **Install dependencies** télécharge FreeCAD 1.1.4 officiel épinglé (environ 420 Mo) dans le dossier de programmes de VERA ; VERA trouve aussi votre propre installation et ignore les autres versions. Sous Ubuntu, installez l’une d’elles vous-même (PPA FreeCAD, ou l’AppImage officielle extraite avec `--appimage-extract`, son `usr/bin` dans le `PATH`). La section **Dependencies** de la page du plugin indique ce qui a été trouvé.
- **freecad-tool**, un script Python du plugin, que VERA installe lui-même. L’agent passe toujours par lui.
- Aucun matériel et aucune configuration.

## Comment l’utiliser

L’agent utilise la compétence `mechanical-cad`. Il demande les cotes dont il a besoin et n’en invente jamais.

- « Fais un boîtier pour ma carte de 60 x 40 mm : quatre trous M3 à 3,5 mm des coins, un USB-C à l’avant, composants jusqu’à 12 mm. »
- « Génère une équerre en L de 40 x 30 x 20 mm en tôle de 3 mm avec deux trous de 4,3 mm sur chaque aile. »
- « Fais une entretoise : collerette de 30 mm, épaisse de 4 mm, axe de 16 mm, long de 20 mm, alésage de 8 mm. » / « La même avec un alésage de 10 mm. »
- « Ajoute deux trous de 3,2 mm dans mech/plate.FCStd, à 10 mm du bord avant. »
- « Inspecte mech/case.FCStd et liste ses paramètres. »
- « Valide mech/case.FCStd. »
- « Rends le boîtier 2 mm plus haut, puis applique-le. »
- « Exporte le couvercle en STL. » / « Compare les deux boîtiers. »
- « Vérifie que ma carte KiCad tient dans le boîtier et que l’USB-C est accessible. » (l’agent lance d’abord kicad-tool inspect et un export STEP, puis contrôle collisions, distances, trous de fixation et accès aux connecteurs ; les composants sans modèle 3D sont signalés comme inconnus)
- « Le rapport d’ajustement est-il toujours à jour ? »
- « L’équerre tient-elle 50 N en bout ? Elle est en acier S235. » / « Quelle température atteint la plaque du dissipateur à 3 W ? » (MEF statique linéaire ou thermique stationnaire avec CalculiX ; l’agent demande les valeurs du matériau et leur source et signale bilans, convergence et singularités de contrainte)

Un clic sur un modèle CAO dans le chat l’ouvre dans FreeCAD, tout comme **Ouvrir avec** dans le menu de **Fichiers** (FCStd, STEP, BREP et STL). Un FreeCAD déjà ouvert reçoit le fichier et reste ouvert quand vous fermez VERA. Sans FreeCAD, le programme par défaut du système ouvre le fichier.

## Risque et approbations

**freecad-tool script** est classé **Écriture appareil** et demande votre approbation en modes **Demander** et **Modification auto** : il ne s’agit pas ici d’un appareil connecté, mais du script Python de l’agent, qui s’exécute sur votre ordinateur avec vos droits. Il pourrait lire, modifier ou supprimer n’importe lequel de vos fichiers et lancer des programmes ; lisez donc le script avant de l’approuver. Votre modèle reste tel quel ; le résultat va dans le dossier d’exécution. Toutes les autres opérations de freecad-tool sont classées **Safe** : FreeCAD travaille sur une copie du modèle, sur votre ordinateur, et ne le modifie jamais. Lancer directement le programme console de FreeCAD est **Blocked**, car il exécute n’importe quel script qu’on lui donne. Un candidat ne remplace votre modèle que par **apply_candidate**, qui demande votre approbation comme toute modification de fichier ; fermez d’abord le document dans FreeCAD, car FreeCAD ne verrouille pas le fichier.

## Limites

- Windows x64 et Linux x64 ; FreeCAD 1.1 ou 26.3.
- FreeCAD s’exécute en mode sans échec : vos extensions, macros et préférences FreeCAD n’interviennent pas. Les documents contenant des objets Python extérieurs à FreeCAD, des valeurs Python sérialisées par pickle ou des liens vers d’autres fichiers sont refusés.
- Deux gabarits (boîtier et équerre en L) ; les dessins sont en SVG, pas en PDF. Pas de FAO, de G-code ni de pilotage d’imprimante.
- Le rapport indique les cotes contrôlées et celles que personne n’a déclarées. Un contrôle réussi compare le modèle aux nombres que l’agent a tirés de votre demande.
- Les résultats décrivent le modèle FreeCAD, pas une pièce mesurée, et ne constituent pas une certification mécanique.
