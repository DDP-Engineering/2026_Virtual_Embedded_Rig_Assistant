# Conception mécanique FreeCAD

Ce plugin permet à l’agent de modéliser, de modifier et de contrôler des composants mécaniques avec FreeCAD. Il réalise tout composant à partir d’un script FreeCAD que l’agent écrit pour vous, avec vos cotes comme paramètres, et modifie de la même façon les modèles existants. Il inspecte et valide des modèles FreeCAD, STEP et BREP, change des paramètres isolés sur une copie, compare deux modèles, vérifie si les pièces s’ajustent, calcule la résistance et l’échauffement et exporte en STEP, STL, BREP ou en dessin SVG A3. Chaque exécution écrit un nouveau dossier sous `mechanical-results/` avec un fichier de résultat, un rapport et, pour un modèle nouveau ou modifié, un candidat FCStd, son STEP, un dessin et des images. L’agent regarde les images avant de rendre compte, si votre modèle d’IA peut voir les images.

## Ce dont il a besoin

- **FreeCAD 1.1 ou 26.3.** Sous Windows, **Install dependencies** télécharge FreeCAD 1.1.4 officiel épinglé (environ 420 Mo) dans le dossier de programmes de VERA ; VERA trouve aussi votre propre installation et ignore les autres versions. Sous Ubuntu, installez l’une d’elles vous-même (PPA FreeCAD, ou l’AppImage officielle extraite avec `--appimage-extract`, son `usr/bin` dans le `PATH`). La section **Dependencies** de la page du plugin indique ce qui a été trouvé.
- **freecad-tool**, un script Python du plugin, que VERA installe lui-même. L’agent passe toujours par lui.
- Aucun matériel et aucune configuration.

## Comment l’utiliser

L’agent utilise la compétence `mechanical-cad`. Il demande les cotes dont il a besoin et n’en invente jamais.

- « Fais une entretoise : collerette de 30 mm, épaisse de 4 mm, axe de 16 mm, long de 20 mm, alésage de 8 mm. » / « La même avec un alésage de 10 mm. »
- « Fais un collier pour un câble de 12 mm avec deux trous de fixation de 4,5 mm, espacés de 40 mm. »
- « Ajoute deux trous de 3,2 mm dans mech/plate.FCStd, à 10 mm du bord avant. »
- « Que contient mech/pump.step, et quelles sont ses dimensions ? »
- « Valide mech/gearbox.FCStd et liste ses paramètres. »
- « Rends la collerette 2 mm plus épaisse, puis applique la modification. »
- « Compare la nouvelle version avec l’ancienne. » / « Exporte le collier en STL. »
- « Le moteur tient-il dans le cadre avec 0,5 mm de jeu autour ? Il est à 30 mm du bord gauche. » (l’agent demande où se trouve chaque pièce, puis signale les chevauchements, les plus petites distances et les trous décalés)
- « Le dernier résultat est-il toujours à jour ? »
- « Cette paroi est-elle assez épaisse ? » / « Quel est le diamètre du trou sélectionné ? » (avec VERA Link, ci-dessous)
- « Le levier tient-il 50 N en bout ? Il est en acier S235. » / « Quelle température atteint la plaque à 3 W ? » (MEF statique linéaire ou thermique stationnaire avec CalculiX ; l’agent demande les valeurs du matériau et leur source et signale bilans, convergence et singularités de contrainte)

Un clic sur un modèle CAO dans le chat l’ouvre dans FreeCAD, tout comme **Ouvrir avec** dans le menu de **Fichiers** (FCStd, STEP, BREP et STL). Un FreeCAD déjà ouvert reçoit le fichier et reste ouvert quand vous fermez VERA. Sans FreeCAD, le programme par défaut du système ouvre le fichier.

## VERA Link : travailler avec le document ouvert

VERA Link est une petite extension pour votre FreeCAD. Avec elle, l’agent sait quels documents sont ouverts et ce que vous avez sélectionné, voit votre vue actuelle et peut copier le document avec les modifications pas encore enregistrées. Après votre approbation, elle modifie aussi le document ouvert.

- **Modifier le document ouvert :** sélectionnez un trou et écrivez « Mets ce trou à 4,3 mm ». L’agent essaie la modification sur une copie, la contrôle et demande votre approbation. Elle apparaît ensuite dans FreeCAD en une seule étape : **Annuler** la retire, et vous seul enregistrez. Si vous avez continué à travailler entre-temps ou si le résultat diffère de la copie, votre document reste tel quel.
- **Installer :** demandez à l’agent « Installe VERA Link », approuvez **freecad-tool link install** et redémarrez FreeCAD. Avec plusieurs versions de FreeCAD, laissez ouverte pendant l’installation celle que vous utilisez. L’extension va dans `Mod/VERALink`, dans votre dossier utilisateur FreeCAD. Après une mise à jour du plugin, l’agent propose la nouvelle version.
- **Désactiver :** cliquez sur **VERA** dans la barre d’outils de FreeCAD. VERA ne voit alors plus ce FreeCAD jusqu’à ce que vous cliquiez de nouveau.
- **Supprimer :** demandez à l’agent « Supprime VERA Link ». Ses fichiers sont effacés.

L’extension ne parle à VERA que sur votre ordinateur et n’ouvre aucun port réseau. Ce que l’agent lit va au modèle d’IA que vous avez choisi, comme tout fichier qu’il lit.

## Risque et approbations

**freecad-tool script** est classé **Écriture appareil** et demande votre approbation en modes **Demander** et **Modification auto** : il ne s’agit pas ici d’un appareil connecté, mais du script Python de l’agent, qui s’exécute sur votre ordinateur avec vos droits. Il pourrait lire, modifier ou supprimer n’importe lequel de vos fichiers et lancer des programmes ; lisez donc le script avant de l’approuver. Votre modèle reste tel quel ; le résultat va dans le dossier d’exécution. **freecad-tool link** demande de la même façon, car il copie une extension dans votre FreeCAD ou l’en supprime, et **freecad-tool live apply** aussi, car il modifie votre document ouvert ; si la modification est un script, celui-ci s’exécute alors dans votre FreeCAD avec vos droits. Toutes les autres opérations de freecad-tool sont classées **Safe** : FreeCAD travaille sur une copie du modèle, sur votre ordinateur, et ne le modifie jamais ; les autres opérations **live** ne font que lire la fenêtre ouverte. Lancer directement le programme console de FreeCAD est **Blocked**, car il exécute n’importe quel script qu’on lui donne. Un candidat ne remplace votre modèle que par **apply_candidate**, qui demande votre approbation comme toute modification de fichier ; avec VERA Link, il refuse tant que le document a des modifications non enregistrées dans FreeCAD ; sinon FreeCAD charge lui-même le nouveau fichier. Sans VERA Link, fermez d’abord le document dans FreeCAD, car FreeCAD ne verrouille pas le fichier.

## Limites

- Windows x64 et Linux x64 ; FreeCAD 1.1 ou 26.3.
- FreeCAD s’exécute en mode sans échec : vos extensions, macros et préférences FreeCAD n’interviennent pas. Le code d’un objet d’add-on dans un document ne s’exécute jamais : l’agent peut regarder, mesurer et exporter sa forme enregistrée, mais ni modifier, ni valider, ni calculer un tel document. Pour cela, exportez la pièce en STEP depuis votre FreeCAD.
- Un document peut lier des pièces d’autres fichiers FCStd s’ils se trouvent dans le workbench. L’agent ne modifie que le document que vous nommez, pas les fichiers liés.
- Les dessins sont en SVG, pas en PDF. Pas de FAO, de G-code ni de pilotage d’imprimante.
- Le rapport indique les cotes contrôlées et celles que personne n’a déclarées. Un contrôle réussi compare le modèle aux nombres que l’agent a tirés de votre demande.
- Le contrôle d’ajustement ne connaît que les formes des fichiers : ce qui manque au modèle, par exemple un câble ou une vis, n’est pas contrôlé, et chaque pièce se trouve là où vous l’indiquez.
- Les résultats décrivent le modèle FreeCAD, pas une pièce mesurée, et ne constituent pas une certification mécanique.
