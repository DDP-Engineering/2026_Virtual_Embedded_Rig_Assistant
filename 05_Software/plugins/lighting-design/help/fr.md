# Conception d’éclairage

Conception d’éclairage fournit à l’agent l’outil intégré `lighting_design` de VERA pour l’éclairage intérieur ou de sécurité d’un local rectangulaire. Un local et un luminaire avec son fichier `.ies` ou `.ldt` suffisent : chaque valeur manquante prend une valeur par défaut indiquée (réflectances 0,7/0,5/0,2, plan utile à 0,75 m, facteur de maintenance 0,8, la grille de l’EN 12464-1) que vous pouvez modifier ensuite. Le niveau préliminaire donne la composante directe sur la grille, la part interréfléchie, la moyenne, le minimum et l’uniformité estimés, l’UGR aux observateurs supposés ou donnés, les éclairements des murs, du plafond et cylindrique, les luminaires nécessaires, la puissance installée, le LENI et un contrôle des charges d’éclairage du modèle électrique, avec un tableau de synthèse en tête. Il peut proposer une implantation, classer les luminaires d’un catalogue et exporter les positions en CSV. Le niveau de vérification lit un rapport DIALux evo, en fiche ou en texte, et donne les verdicts du moteur lorsqu’il correspond au projet. VERA n’écrit aucun fichier DIALux et n’exécute pas DIALux.

## Prérequis

- Aucun programme : le plugin apporte une compétence, et l’agent utilise l’outil intégré de VERA, proposé uniquement tant que le plugin est activé. Il n’y a rien à installer.
- Un projet d’éclairage, au minimum un local et un luminaire. L’agent saisit ce que vous savez ; tout le reste est une valeur par défaut listée sous Hypothèses dans le résultat.
- Les fichiers `.ies` ou `.ldt` du fabricant, non modifiés, dans `electrical-automation-photometry/` ou là où ils se trouvent déjà dans le workbench. Un luminaire sans fichier mais avec un flux issu du catalogue ou du projet est calculé comme un downlight lambertien, hypothèse indiquée.
- En option : un catalogue industriel avec des luminaires, votre propre tableau d’exigences avec les lignes de la norme qui s’applique à vous, un modèle électrique avec les charges d’éclairage.
- Pour la vérification : DIALux evo sous Windows, où vous construisez le même local, calculez et exportez le rapport.

## Utilisation

- « Calcule ce bureau de 8 sur 6 m avec ces dalles. » (compétence `lighting-design`)
- « Combien de ces luminaires me faut-il pour 500 lx, et où les placer ? Exporte les positions. »
- « Quel luminaire du catalogue donne 500 lx à ce local avec la plus faible puissance ? »
- « Vérifie l’éclairage de sécurité du chemin d’évacuation le long du couloir. »
- « La charge d’éclairage du modèle correspond-elle encore aux luminaires ? Mets-la à jour. »
- « Voici le texte du rapport DIALux : vérifie le local par rapport à lui. »

Les fichiers de projet, de photométrie, de tableaux d’exigences et de rapports se trouvent dans `electrical-automation-lighting/` et `electrical-automation-photometry/` ; chaque résultat va dans `electrical-automation-results/<run-id>/` et n’écrase jamais un résultat précédent. Un résultat devient obsolète quand les charges d’éclairage du modèle ou l’un des fichiers lus changent.

## Risques et approbations

L’outil écrit : il n’est pas proposé dans les sessions en lecture seule, et VERA demande avant d’enregistrer un résultat, un fichier d’implantation ou un fichier de projet, comme pour toute écriture de fichier. Il ne modifie jamais lui-même le modèle électrique : quand les charges d’éclairage diffèrent des luminaires, il propose la modification, et le modèle n’est modifié que par la modification de modèle approuvée habituelle. Il ne lance aucun programme. Il n’y a aucune commande de lecture d’appareil, d’écriture d’appareil ou irréversible.

## Limites

- Windows x64 et Linux x64. Vérifié sous Windows x64 et WSL2 ; pas encore exécuté sous Ubuntu x64 natif.
- Le niveau préliminaire est une estimation : la part interréfléchie est une moyenne du local, donc le minimum et l’uniformité estimés restent proches de ceux de la composante directe. Une conception vérifiée nécessite le rapport d’un moteur photométrique.
- UGR selon la formule de la CIE 117 aux positions d’observateur ; l’UGR tabulaire de la CIE 190 n’est pas calculé.
- L’éclairage de sécurité est contrôlé selon l’EN 1838 sur la lumière directe au niveau du sol ; la durée, la signalisation et l’alimentation de sécurité ne sont pas contrôlées. L’éclairage extérieur et routier n’est pas pris en charge.
- VERA ne fournit aucun tableau de norme : les exigences viennent de vous ou de votre tableau d’exigences.
