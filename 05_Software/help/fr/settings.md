# Paramètres

**Paramètres**, en bas de la barre latérale, ouvre les paramètres de l’application. Ils s’appliquent à tous les bancs de travail ; les paramètres d’un seul banc de travail se trouvent dans **Modifier le banc** (consultez [Bancs de travail](workbenches.md)). Les modifications d’une page restent un brouillon jusqu’à ce que vous appuyiez sur **Enregistrer**, en haut à droite ; **Annuler** les abandonne. Les modifications de l’apparence s’affichent tout de suite à l’écran, avant l’enregistrement. Si vous quittez une page avec des modifications non enregistrées, VERA vous demande si vous voulez les abandonner ou rester. **Retour aux bancs de travail** vous ramène à votre travail.

| Page | Ce qu’elle définit |
|---|---|
| **Fournisseurs** | Accès aux modèles d’IA ; consultez [Fournisseurs et modèles](providers.md) |
| **Accès web** | Recherche et lecture sur le web pour l’agent |
| **Apparence et langue** | Langue, thème et tailles de texte |
| **Commandes** | Le shell des commandes de l’agent et des nouveaux terminaux |
| **Rôles** | Vos propres rôles pour l’agent, à côté des rôles intégrés verrouillés |
| **Raccourcis clavier** | Vos propres combinaisons de touches |
| **Mises à jour** | La façon dont VERA se met à jour |
| **Données et confidentialité** | Accès complet pour les tâches déléguées, mémoire, notifications du bureau et fonctionnement en arrière-plan |
| **À propos** | Version, environnement d’exécution, licence et composants tiers |
| **Dictée** | Modèles Whisper locaux et langue parlée |

## Importer des discussions

Ouvrez **Importer des discussions** pour afficher les conversations locales des projets Claude Code et des dossiers de sessions Codex. Vous pouvez choisir un autre dossier pour chaque source. Sélectionnez les discussions et le banc de destination, puis choisissez **Importer la sélection**. VERA ouvre les fichiers sources en lecture seule.

VERA importe les messages visibles de l’utilisateur et de l’assistant dans des sessions distinctes. Si vous importez à nouveau une discussion dans le même banc, elle est signalée comme déjà importée. Lorsque vous envoyez un nouveau message dans une session importée, son historique visible peut servir de contexte au fournisseur choisi.

Pour choisir la source manuellement, sélectionnez le dossier `projects` de Claude Code ou le dossier de profil Codex. VERA lit les transcriptions JSONL non compressées. Pour une discussion Claude rembobinée, VERA importe la branche que Claude Code reprend ; si cette branche est incomplète, la ligne l’indique. Une discussion encore en cours d’écriture échoue avec ce motif : importez-la de nouveau quand elle sera terminée.

## Données et confidentialité

### Notifications

Le **Son de notification** est désactivé par défaut. **Classiques** comprend 16 sons, dont Cloche et Ping. Utilisez **Importer des sons** pour ajouter des extraits WAV PCM locaux à **Cinéma**. Chaque extrait doit durer de 0,3 à 5 secondes et peser au plus 4 Mio. VERA copie les fichiers dans le profil courant.

Choisissez un son dans **Classiques** ou **Cinéma** et utilisez **Écouter le son** avant d’enregistrer. VERA joue le son enregistré lors d’une notification de bureau, y compris lorsque la fenêtre est dans la zone de notification.

**Fin d’un tour** propose **Jamais**, **En arrière-plan** (par défaut) et **Toujours**. VERA est en arrière-plan lorsque sa fenêtre est réduite, masquée ou inactive.

L’option **Demandes d’approbation en arrière-plan** est activée par défaut. Consultez les demandes et répondez dans VERA. Les demandes en attente apparaissent dans la barre latérale et le fil de discussion.

L’option **Notifications de questions** est activée par défaut. Vous recevez une alerte lorsqu’une session attend une réponse et que VERA est en arrière-plan. Le délai d’application de la réponse recommandée se règle séparément dans le banc de travail. Cliquez sur une alerte encore active pour ouvrir la session et placer le focus sur la question. Vous pouvez aussi répondre depuis Activité ou la discussion.

Cliquez sur la bannière d’une alerte pendant que VERA fonctionne pour ouvrir sa session. VERA vous demande confirmation avant d’abandonner les modifications non enregistrées.

Sous Windows, les alertes du bureau nécessitent une version installée de VERA. La version ZIP portable utilise les indicateurs de session, les cartes d’approbation et les cartes de questions dans VERA ; les paramètres de notifications et les sons y sont indisponibles, et la page l’indique. Sous Linux, les alertes du bureau nécessitent un service de notifications du bureau. Dans les environnements compatibles, le système décide si les alertes s’affichent pendant que VERA fonctionne. Si elles n’apparaissent pas, vérifiez les notifications système pour VERA et le mode Ne pas déranger. Les indicateurs de session, les cartes d’approbation et les cartes de questions restent disponibles dans VERA.

### Tâches déléguées

Modifiez **Autoriser l’accès complet pour les tâches déléguées**, puis cliquez sur **Enregistrer**. VERA demande de confirmer l’activation. Consultez [Autorisations](permissions.md) pour les modes disponibles.

### Fonctionnement en arrière-plan

**Garder cet ordinateur actif** empêche la mise en veille automatique tant que VERA tourne. L’écran peut toujours s’éteindre. La fermeture du capot d’un ordinateur portable suit les paramètres d’alimentation du système.

**Réduire dans la zone de notification à la fermeture** laisse VERA et les sessions en cours tourner en arrière-plan quand vous fermez la fenêtre sous Windows ou Linux. Sélectionnez **Ouvrir VERA** dans le menu de l’icône ou lancez de nouveau VERA pour retrouver la même fenêtre. Sélectionnez **Quitter VERA** pour fermer l’application. Si la fermeture de la fenêtre ou de VERA devait arrêter un tour ou un programme en cours, ou une approbation en attente, VERA le demande d’abord. Un bureau Linux qui n’affiche pas d’icônes de notification, par exemple GNOME sans extension dédiée, ne peut pas garder VERA en arrière-plan ; fermer la fenêtre arrête alors VERA.

**Démarrer VERA à l’ouverture de session** ouvre VERA dans la zone de notification, sans sa fenêtre, quand vous ouvrez une session sur l’ordinateur. Les [tâches planifiées](scheduled-tasks.md) s’exécutent ainsi aussi après un redémarrage. L’activer active aussi **Réduire dans la zone de notification à la fermeture** ; désactiver cette dernière désactive aussi ce démarrage. Si le bureau n’a pas de zone de notification, VERA ouvre sa fenêtre. Si vous désactivez le démarrage dans les paramètres de Windows, l’option apparaît désactivée. Elle est disponible dans la version installée de VERA et dans l’AppImage, pas dans la version ZIP portable. La désinstallation de VERA y met fin.

Ces options sont désactivées par défaut et s’appliquent après avoir sélectionné **Enregistrer**.

## Apparence et langue

- **Langue de l’interface** : **Système**, **English**, **Română**, **Deutsch** ou **Français**. **Système** utilise la langue de votre système d’exploitation lorsqu’il s’agit de l’une de ces quatre langues, et l’anglais sinon. Les dates et les nombres suivent la langue de l’interface, et l’aide s’affiche aussi dans cette langue.
- **Thème**: **Clair**, **Sombre**, **Soft CRT**, **Ivory Terminal**, **Sage Terminal**, **DOS Classic**, **Cobalt ’89**, **Program Desk ’92**, **Field Console**, **Silverline Light**, **Silverline Dark**, **Glacier**, **Night Orbit** ou **Système**. Soft CRT applique une palette verte douce à l’application et au terminal.
- Trois tailles de texte distinctes, chacune de **Très petite** à **Maximale**, avec un aperçu :
  - **Taille du texte de l’interface** : menus, libellés, boutons et la mise en page qui les entoure.
  - **Taille du texte de la conversation** : les messages d’une session.
  - **Taille du texte du code et des sorties** : blocs de code, sorties des outils et contenu des fichiers.
- **Rétablir les tailles de texte par défaut** rétablit les trois tailles à leurs valeurs par défaut.

## Raccourcis clavier

La page liste chaque commande avec sa combinaison de touches. Vous pouvez ajouter, modifier ou supprimer des combinaisons ; **Rétablir la valeur par défaut** et **Tout rétablir par défaut** annulent vos modifications. Les combinaisons utilisent Ctrl, éventuellement avec Alt ou Shift, et une lettre, un chiffre, une virgule ou une barre oblique ; VERA refuse les combinaisons réservées ou déjà attribuées. La liste par défaut figure dans [Raccourcis clavier](shortcuts.md).

## Mises à jour

- **Mode de mise à jour** : **Désactivé**, **Notifier** ou **Télécharger automatiquement**. Avec **Notifier**, VERA vous signale une nouvelle version et ne la télécharge que lorsque vous sélectionnez **Télécharger la mise à jour**.
- **Canal** : **Stable** ou **Bêta (inclut stable)**.
- **Vérifier maintenant** vérifie immédiatement, même lorsque le mode est **Désactivé**. Sinon, VERA vérifie au démarrage et toutes les six heures, ou selon l’**Intervalle de vérification des mises à jour** des [paramètres avancés](advanced-settings.md).

Lorsqu’une mise à jour est téléchargée, sélectionnez **Redémarrer pour mettre à jour**. VERA attend que tous les tours en cours et toutes les approbations en attente soient terminés. Chaque mise à jour est vérifiée avant son installation, et VERA n’installe jamais une version plus ancienne.

La version portable se contente d’annoncer les mises à jour : ouvrez le lien de téléchargement, puis remplacez le dossier de l’application. Une installation Linux `.deb` se met à jour avec apt. Ajoutez une fois le dépôt VERA :

1. Installez sa clé de signature : `wget -qO- https://github.com/DDP-Engineering/2026_Virtual_Embedded_Rig_Assistant/releases/latest/download/vera-archive-keyring.gpg | sudo tee /usr/share/keyrings/vera-archive-keyring.gpg > /dev/null`
2. Ajoutez le dépôt : `echo "deb [signed-by=/usr/share/keyrings/vera-archive-keyring.gpg] https://github.com/DDP-Engineering/2026_Virtual_Embedded_Rig_Assistant/releases/latest/download/ /" | sudo tee /etc/apt/sources.list.d/vera.list`
3. Mettez à jour VERA avec le système : `sudo apt update && sudo apt upgrade`

Sans le dépôt, sélectionnez **Ouvrir le lien de téléchargement** sur la page **Mises à jour** et installez le fichier téléchargé avec `sudo apt install ./VERA-<v>-linux-amd64.deb`.

**Désactivé** arrête aussi la vérification quotidienne du catalogue de plugins ; **Rechercher des mises à jour** sur la page **Plugins** fonctionne toujours.

## Accès web

L’accès web permet à l’agent de faire des recherches sur le web public, de lire des pages publiques et de télécharger des fichiers depuis Internet ou votre réseau local, par exemple depuis le serveur web d’un appareil. La lecture d’une page passe par le fournisseur de recherche et n’atteint donc que des pages publiques ; les téléchargements et le navigateur interactif se connectent depuis votre ordinateur et atteignent aussi les appareils de votre réseau. Il est activé par défaut, avec Exa en mode anonyme.

1. Cochez ou décochez **Activer l’accès web**.
2. Choisissez le **Fournisseur de recherche** : Exa, Tavily ou Brave.
3. Choisissez le **Mode d’accès** : **Anonyme — aucun compte requis**, ou **Utiliser ma clé API** et saisissez la clé. Brave exige toujours une clé et ne fait que rechercher ; il ne peut pas lire de pages.
4. Sélectionnez **Enregistrer**, puis **Tester la connexion**.

Seuls le texte de la recherche et les adresses demandées par l’agent quittent votre ordinateur ; VERA n’envoie aucun fichier du projet pour une recherche. L’utilisation anonyme est soumise aux limites du fournisseur. Les résultats web sont traités comme du contenu non fiable, et l’agent les cite avec leurs liens publics. Sélectionnez une citation pour ouvrir son lien public dans votre navigateur.

La désactivation de l’accès web arrête aussi les recherches et téléchargements en cours. Chaque banc de travail peut désactiver les outils web dans **Modifier le banc** → **Outils**.

### Navigateur interactif

Dans **Paramètres → Accès web**, sélectionnez **Installer le navigateur** pour télécharger et vérifier Chromium. Un téléchargement interrompu reprend où il s’est arrêté. Vous pouvez annuler l’installation ou supprimer le navigateur. Cochez **Activer le navigateur interactif dans VERA** et **Autoriser le navigateur interactif dans ce banc de travail**. Les deux réglages sont désactivés par défaut. Sans réseau, sélectionnez **Installer depuis un fichier…** et choisissez l’archive du navigateur dans une livraison VERA (voir [Installation hors ligne](offline-install.md)).

Dans le chat, saisissez l’origine exacte, par exemple `https://example.com` ou un appareil de votre réseau comme `http://192.168.1.20:8080`, sous **Origine**, puis sélectionnez **Accorder l’accès**. Indiquez le protocole et tout port non standard. Chaque chat a ses autorisations et sa fenêtre. Autorisez séparément les origines supplémentaires utilisées pour les redirections ou les ressources.

Demandez à l’agent de lire une page ou de suivre un lien. Le chat affiche l’activité et la page autorisée. **Afficher le navigateur** place l’onglet au premier plan. **Arrêter la navigation** arrête le tour et annule l’opération en cours. **Révoquer l’accès** et **Fermer le navigateur** mettent fin à la session temporaire et effacent les autorisations. Fermer la fenêtre, désactiver l’un des réglages ou supprimer le navigateur révoque aussi l’accès. Pour les fichiers pris en charge, utilisez le téléchargement géré.

Si le navigateur se ferme après un échec de navigation, accordez de nouveau l’accès avant de réessayer.

## À propos

**À propos** affiche la version de l’application, la plateforme, l’architecture, si VERA s’exécute en version portable, les paramètres régionaux du système, les versions des environnements d’exécution, la licence et la liste des composants tiers avec leurs licences.

## Rôles

Paramètres → Rôles fonctionne comme le choix d’un thème. Choisissez un rôle dans **Rôle** pour voir son contenu :

- **Nom**
- **Description**, affichée en info-bulle et montrée à l’agent lorsqu’il choisit un rôle pour un travail délégué
- **Identité**, qui complète « You are VERA, … », par exemple « a firmware auditor »
- **Instructions**, une par ligne, au plus 30

Les rôles intégrés portent un cadenas : ils ne peuvent être ni modifiés ni supprimés, donc **Modifier** et **Supprimer** restent inactifs pour eux.

- **Cloner** copie le rôle choisi, instructions comprises, dans un nouveau rôle que vous pouvez changer ; vous pouvez définir jusqu’à 50 rôles. Une copie non modifiée d’un rôle intégré fonctionne exactement comme l’original.
- **Basé sur** donne à votre rôle les règles qu’un rôle intégré ajoute en dehors de ses instructions ; Assistant électronique ajoute ses règles sur la citation des sources et l’interdiction de deviner des valeurs.
- Ouvrez **Aperçu du prompt** pour lire le prompt système du rôle choisi ou, pendant la modification, du rôle non enregistré, avec le workbench actif.
- **Enregistrer**, en haut à droite, le garde dans les paramètres de VERA sur cet ordinateur, pour tous les workbenches. Vos rôles apparaissent après les rôles intégrés dans **Rôle**, à côté de la zone de message, et dans les paramètres du workbench.
- **Modifier** change l’un de vos rôles, son nom compris, dès la requête suivante de chaque session qui l’utilise.
- **Supprimer** demande d’abord confirmation ; les workbenches qui utilisaient le rôle passent à Assistant électronique et les sessions qui l’utilisaient passent au rôle de leur workbench.

## Commandes shell

Dans Paramètres → Commandes, choisissez Automatique, PowerShell 7, Windows PowerShell, Cmd, Bash ou Personnalisé, puis Enregistrer. Les variantes installées sont détectées dans les chemins de recherche et dossiers standards ; les variantes absentes sont désactivées. Personnalisé accepte un nom d’exécutable ou un chemin absolu. Automatique préfère PowerShell 7, Windows PowerShell puis Cmd sous Windows ; Linux préfère Bash puis sh. PowerShell exécute les commandes UTF-8 sans profil et sans interaction. Bash utilise `-lc` ; les profils peuvent modifier l’environnement. Sous Windows, Bash désigne une version native comme Git Bash ; l’ancien lanceur WSL n’est pas choisi. Cmd utilise `/d /s /c` et une ligne avec `&` ou `&&` entre commandes ; les commandes internes emploient la page de codes Windows. Pour une sortie UTF-8, utilisez PowerShell ou Bash. Le choix s’applique aux prochaines commandes de l’agent et aux nouveaux terminaux ; les terminaux existants conservent leur shell. Un shell choisi explicitement mais absent produit une erreur.

## Dictée

Choisissez **Whisper Small** (recommandé) ou **Whisper Base** (compact). La page indique la taille du téléchargement et l’état d’installation de chaque modèle. Cliquez sur **Télécharger** et suivez la progression. **Annuler** efface le téléchargement partiel ; un téléchargement interrompu par le réseau reprend où il s’est arrêté. Si VERA signale un échec ou des fichiers endommagés, cliquez sur **Réessayer**. Libérez de l’espace sur le disque si nécessaire. Sans réseau, sélectionnez **Installer depuis un fichier…** sur le modèle et choisissez son archive dans une livraison VERA.

Après l’installation, cliquez sur **Utiliser le modèle**. VERA mémorise votre choix après redémarrage. **Supprimer** efface les fichiers du modèle et annule sa sélection s’il était actif. Si la suppression échoue, fermez les applications qui utilisent les fichiers du modèle, puis cliquez sur **Réessayer**. Les modèles sont stockés dans les données de l’application VERA et partagés entre les bancs de travail.

Sous **Langue parlée**, choisissez **Détection automatique** ou la langue que vous allez parler.

Choisissez **Maintenir pour parler** (par défaut) pour maintenir le bouton du microphone ou son raccourci en parlant. Choisissez **Appuyer pour démarrer ou arrêter** pour utiliser deux pressions séparées. Sélectionnez **Ajouter un raccourci** dans l’onglet Dictée pour définir une combinaison active dans VERA. Les combinaisons réservées ou déjà utilisées sont refusées. Le microphone reste utilisable sans raccourci.
