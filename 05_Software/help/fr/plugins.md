# Plugins

Les plugins permettent à l’agent de piloter les outils de votre poste de test : outils de programmation flash et de débogage, moniteurs série, analyseurs de bus, simulateurs, instruments de mesure. Un plugin déclare ses programmes, la façon dont VERA les installe, le niveau de risque de chaque commande et les compétences qui apprennent à l’agent à les utiliser. Ouvrez **Détails → Aide** sur la carte du plugin pour lire ses instructions.

## Trouver et installer un plugin

1. Sur la page **Plugins**, sélectionnez **Parcourir les plugins disponibles**. Filtrez par **Écosystème**, **Activité**, **Provenance**, **Maturité**, **Prérequis** ou état, ou lancez une recherche. **Prérequis** ne garde que les plugins qui ont tous les prérequis cochés : **Compétences uniquement** (sans programme), **Script Python**, **Programme téléchargé par VERA**, **Programme à installer** et **Paramètres**.
2. Ouvrez **Détails** pour voir ce dont le plugin a besoin, y compris les plugins et programmes requis.
3. Sélectionnez **Installer**, ou **Installer avec les dépendances** pour installer aussi les plugins requis et les programmes que VERA peut installer lui-même.
4. Si une confirmation s’ouvre, vérifiez la source, les dépendances et les risques, puis confirmez.

Une carte vous avertit lorsque le plugin n’est pas disponible pour votre plateforme ou qu’il peut écrire sur un appareil ou le modifier de façon permanente. Les versions inférieures à 1.0.0 sont marquées **Préversion**. Chaque carte affiche aussi les prérequis du plugin avec les mêmes libellés.

## Installer un pack

**Installer un pack** installe les plugins d’un écosystème, comme ESP32, STM32 ou Electronics design. Cochez les groupes dont vous avez besoin, sélectionnez **Examiner le pack**, puis **Installer avec les dépendances**. Les plugins déjà installés ou non disponibles pour votre plateforme sont ignorés.

## Examen et confiance

Un paquet officiel du catalogue vérifié s’installe directement s’il contient seulement des compétences et de la documentation Markdown, sans dépendance ni réglage déclaré. Si un examen est requis, la confirmation s’ouvre au-dessus de la bibliothèque. **Détails** donne le contenu complet et le SHA-256. Lors d’une mise à jour, les changements des programmes et des règles affichent les valeurs avant et après. VERA vérifie le paquet dans les deux cas. Si les fichiers installés changent, VERA cesse d’utiliser le plugin jusqu’à sa réinstallation.

Les plugins ont un niveau de confiance :

| Niveau | Origine |
|---|---|
| **Officiel** | Issu du catalogue, où il est marqué comme officiel |
| **Communauté** | Tout autre plugin du catalogue |
| **Local** | Installé par vous avec **Installer depuis un dossier…** ou **Installer depuis un zip…** |
| **Essai** | Rédigé par l’agent dans une session ; chaque commande demande une approbation, y compris en mode Contournement. **Promouvoir en local** lui accorde la confiance |

Un banc de travail peut aussi contenir des paquets de plugins dans `.vera/plugins/`. Ils ne sont utilisés qu’après que vous avez sélectionné **Examiner le plugin du banc de travail** et **Faire confiance à ce paquet** ; la confiance n’est stockée que sur cet ordinateur, et toute modification du paquet nécessite un nouvel examen.

## Activer un plugin pour un banc de travail

L’installation n’active pas un plugin. Ouvrez **Modifier le banc** → **Plugins**, cochez le plugin et sélectionnez **Enregistrer**. Seuls les plugins activés sont proposés à l’agent dans ce banc de travail.

La mise à jour d’un plugin d’essai conserve sa sélection dans chaque banc de travail.

## Outils et capacités des plugins

**Outils** contient les capacités VERA générales, dont `run_program`, `run_command`, `program_output`, `program_stop` et l’accès au terminal. Les programmes des plugins, y compris l’intégration dédiée Git, figurent avec leur plugin sous **Plugins**. Leur exécution nécessite toujours l’autorisation de l’outil général, les règles de risque des commandes et les autorisations de session.

Ouvrez **Détails** sur la ligne du plugin pour lire sa description et régler les **Outils de l’agent**. Ces cases contrôlent chaque outil indépendamment de la case du plugin. `apply_candidate` nécessite le plugin officiel `kicad-layout`. `parts_search` nécessite le plugin officiel `parts-search`, l’accès web et un fournisseur activé dans la **Configuration** du plugin sur la page Plugins. **Programmes et dépendances** liste les programmes et permet de vérifier leurs dépendances.

**Outils partagés électricité / automatisation** apparaît dès qu’un paquet de l’un de ces écosystèmes est installé. Activez un plugin chargeable pour utiliser ces outils. Les commandes spécifiques figurent sur les cartes des plugins installés. Les autorisations du banc sont conservées après désinstallation. Quand aucun plugin n’est installé, choisissez **Parcourir les plugins disponibles** pour ouvrir le catalogue général.

Autoriser un outil n’installe ni n’active un plugin. Activer un plugin ne retire aucune restriction explicite. Les deux listes restent des brouillons jusqu’à **Enregistrer** ; **Annuler** abandonne les deux. Les restrictions persistent à la réouverture, et les sessions en lecture seule masquent toujours les outils d’écriture et d’exécution. Utilisez Tab pour atteindre les cases et Espace pour les basculer ; Entrée ou Espace ouvre les groupes.

## Dépendances

Le bloc **État** d’un plugin installé affiche les vérifications qui s’appliquent. Il affiche **Prêt** lorsque toutes ces vérifications sont terminées.

- **Vérifier les dépendances** apparaît pour les plugins qui déclarent des programmes. **Vérifier toutes les dépendances** vérifie tous les plugins installés.
- **Installer les dépendances** installe ce que VERA peut installer lui-même (paquets Python, scripts et téléchargements à version figée) dans son propre dossier de programmes. Chaque téléchargement est vérifié par rapport à son SHA-256.
- Les programmes des fabricants, comme KiCad, LTspice ou STM32CubeProgrammer, sont marqués **Géré en externe** : installez-les en suivant le **Guide d’installation**, puis vérifiez à nouveau.
- **Plus d’actions → Réinstaller** télécharge à nouveau les copies de programmes de VERA et les remplace.
- **Installer depuis une archive de dépendances…** installe un programme à partir d’une archive que vous avez téléchargée vous-même ; VERA la vérifie par rapport au SHA-256 du plugin.

## Paramètres

Certains plugins ont besoin de réglages, signalés par **Configuration requise** et saisis dans leur section **Configuration** : par exemple des identifiants de broker MQTT, des jetons Wokwi, des clés de distributeurs pour la recherche de composants, ou un fichier du banc de travail comme une liste des ressources du poste de test. Un programme du plugin reçoit ces secrets sur son entrée quand une exécution approuvée les désigne. VERA n’enregistre pas d’autres identifiants : pour SSH, l’interface web d’un équipement ou un serveur, donnez le nom d’utilisateur et le mot de passe dans la discussion ou indiquez un fichier qui les contient.

## Exécutions de programmes

Chaque commande que l’agent exécute passe par votre mode d’autorisation (consultez [Autorisations](permissions.md)). L’onglet **Exécutions** du panneau droit liste les exécutions du banc de travail ; **Ouvrir le journal** affiche la sortie et **Arrêter** termine un programme en cours. Les journaux sont conservés dans `.vera/runs/`.

## Mises à jour et catalogue

**Rechercher des mises à jour** recherche de nouvelles versions des plugins ; une mise à jour affiche **Mettre à jour vers …**. Avec une **URL du catalogue**, VERA la vérifie aussi une fois par jour, ou selon l’**Intervalle de vérification du catalogue de plugins** des [paramètres avancés](advanced-settings.md), sauf si les mises à jour sont désactivées dans les [Paramètres](settings.md). Sous **Paramètres du catalogue**, vous choisissez le **Canal** (**Stable** ou **Préversion**) et, si vous le souhaitez, une **URL du catalogue**, par exemple le catalogue de votre entreprise. Sans elle, VERA propose les plugins fournis ; les plus récents arrivent avec une version plus récente de VERA ou sous forme de zip. VERA n’utilise un catalogue que si sa signature correspond ; sinon, il affiche les plugins fournis avec VERA.

**Désinstaller** et **Exporter le zip** se trouvent sous **Plus d’actions** sur la carte d’un plugin installé. Sans réseau, consultez [Installation hors ligne](offline-install.md).

Pendant l’installation des dépendances, la carte affiche l’étape en cours et propose **Annuler l’installation**. Les programmes déjà installés restent disponibles.

À la fermeture, VERA nettoie les environnements et les dépendances téléchargées laissés par les plugins désinstallés. Les dépendances partagées restent disponibles pour les autres plugins et bancs de travail.
