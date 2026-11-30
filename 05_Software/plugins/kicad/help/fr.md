# Analyse de schémas et de PCB KiCad

Analyse de schémas et de PCB KiCad permet à l’agent d’analyser des projets KiCad (fichiers depuis KiCad 8) avec KiCad 10, sans les modifier. Il lit la hiérarchie des feuilles, les instances de symboles, les nets, les variantes, les couches de la carte, l’empilement, les statistiques et les classes de nets ; exécute l’ERC et le DRC de KiCad et présente chaque violation avec ses objets et ses positions, les exclusions à part ; liste des faits pour la revue (arbre d’alimentation, découplage, résistances de tirage I2C, nets de débogage, composants sans MPN) ; et produit une nomenclature (BOM) que le plugin parts-search importe, des brochages avec un en-tête C pour le micrologiciel, des différences entre révisions, des exports d’inspection, de fabrication (JLCPCB, PCBWay) et 3D, chacun vérifié, ainsi que les jobsets du projet. KiCad ne s’exécute que sur une copie du projet. Chaque exécution crée un dossier sous `electronics-results/` dans le banc de travail avec `result.json`, `report.md` et les fichiers propres à KiCad ; l’agent lit les longs résultats page par page.

## Prérequis

- **KiCad 10**, que vous installez vous-même depuis https://www.kicad.org/download/ (sous Ubuntu depuis le PPA KiCad 10). Utilisez ensuite **Vérifier les dépendances** sur la page du plugin.
- **kicad-tool** : un script du plugin, installé automatiquement par **Installer les dépendances**.
- Un projet KiCad (un fichier `.kicad_pro`, `.kicad_sch` ou `.kicad_pcb`, ou son dossier) dans le banc de travail. Les fichiers de KiCad 8 ou 9 sont traités avec un avertissement ; les fichiers antérieurs à KiCad 8 ou postérieurs à KiCad 10 sont refusés et doivent d’abord être enregistrés dans KiCad 10.
- Aucun plugin requis et aucun paramètre de configuration.

## Utilisation

- « Examinez le schéma dans hardware/sensor. » (compétence `schematic-review`)
- « Lancez le DRC sur la carte et vérifiez la parité avec le schéma. » (compétence `pcb-review`)
- « Préparez un dossier de fabrication JLCPCB de la carte. »
- « Écrivez le brochage de U1 comme en-tête C pour le micrologiciel. »
- « Qu’est-ce qui a changé dans le schéma depuis le dernier commit ? »
- « Exportez la BOM avec la colonne LCSC pour parts-search. »

L’agent ne demande pas d’options : les détails manquants reçoivent des valeurs par défaut (toutes les couches de cuivre pour les Gerber, zones remplies avant le DRC, composants DNP exclus des fichiers de placement), que le résultat liste comme hypothèses. Une feuille manquante ou une bibliothèque non résolue est un avertissement, pas un arrêt. Dans un examen, l’agent sépare les constats de KiCad de ses propres observations et marque chaque observation comme un fait ou une hypothèse. Il ne déclare pas un net ou un composant correctement dimensionné sans les exigences électriques qui le justifient. Zéro violation DRC ne valide ni le fonctionnement, ni la capacité en courant, ni l’impédance, ni les chemins de retour.

## Risques et approbations

- Sûr, exécuté sans demander dans tous les modes d’autorisation : toutes les opérations `kicad-tool`. Elles travaillent sur une copie temporaire et ne créent que de nouveaux dossiers d’exécution ; le projet n’est jamais modifié, et une exécution dont les sources ont changé entre-temps est écartée.
- Bloqué : l’exécution directe de `kicad-cli`, hors version ou aide, car il réécrit des fichiers dans le dossier de projet qu’il lit et peut enregistrer ou mettre à niveau un projet.

Il n’y a aucune commande de lecture appareil, d’écriture appareil ni irréversible.

## Limites

- Windows x64 et Linux x64. Vérifié avec KiCad 10.0.8 sous Windows 11 ; Ubuntu x64 natif et un KiCad Flatpak ne sont pas vérifiés.
- Les préréglages de fabrication utilisent les noms de colonnes publics des fabricants et n’appliquent aucune correction de rotation ; vérifiez l’aperçu d’assemblage du fabricant.
- Pas de modification de schéma ou de carte (voir le plugin kicad-layout) ni de mise à niveau.
- Référence : https://docs.kicad.org/10.0/en/cli/cli.html
