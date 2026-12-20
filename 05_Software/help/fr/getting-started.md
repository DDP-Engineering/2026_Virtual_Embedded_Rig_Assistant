# Prise en main

Cette page vous guide du premier démarrage jusqu’à une première réponse avec citations. Comptez quelques minutes, plus le temps dont VERA a besoin pour indexer vos documents.

## Ce dont vous avez besoin

- VERA installé sous Windows x64 ou Linux x64. Sans réseau, consultez [Installation hors ligne](offline-install.md).
- Un accès à un modèle d’IA : une clé API OpenAI, un abonnement ChatGPT ou un serveur de modèles local comme LM Studio ou Ollama.
- Un dossier de projet sur un disque local, idéalement avec sa documentation (fiches techniques, manuels de référence, schémas au format PDF, notes en Markdown).

## Premier démarrage

VERA s’ouvre sur **Accueil**, qui affiche vos **Bancs de travail** et propose **Créer un banc de travail**. La barre latérale contient **Nouveau banc**, **Ouvrir un banc** et **Plugins** ; **Paramètres** se trouve en bas de la barre latérale.

Pour changer d’abord la langue de l’interface, ouvrez **Paramètres** → **Apparence et langue** et choisissez une **Langue de l’interface**.

## Étape 1 : connecter un fournisseur

1. Ouvrez **Paramètres** → **Fournisseurs**.
2. Choisissez l’une de ces options :
   - Abonnement ChatGPT : sélectionnez **Ajouter un fournisseur**, choisissez **Abonnement ChatGPT** comme **Fournisseur**, sélectionnez **Se connecter avec ChatGPT** et terminez la connexion dans votre navigateur.
   - Clé API ou serveur local : sélectionnez **Ajouter un fournisseur**, choisissez le **Fournisseur** (**API OpenAI**, LM Studio, Ollama ou **Autre fournisseur compatible**), remplissez les champs et sélectionnez **Enregistrer**.
3. Sélectionnez **Tester** à côté de la connexion. Les quatre étapes (**Accessibilité**, **Authentification et modèle**, **Appel d’outils**, **Streaming**) doivent afficher **Réussi**.

Les détails figurent dans [Fournisseurs et modèles](providers.md).

## Étape 2 : créer un banc de travail

1. Sélectionnez **Nouveau banc**.
2. Sélectionnez **Choisir un dossier** et choisissez votre dossier de projet. Le nom est repris du nom du dossier.
3. Sous **Documents et RAG**, vérifiez les dossiers de documentation trouvés par VERA, ou utilisez **Ajouter un dossier…**.
4. Sélectionnez **Créer un banc de travail**.

VERA ouvre une session, place le focus dans la zone de message et lance l’indexation en arrière-plan. Vous pouvez déjà discuter ; la barre d’outils de **Fichiers** indique l’activité et la vue d’ensemble du banc affiche la progression détaillée. Consultez [Bancs de travail](workbenches.md) et [Documents et recherche](documents-and-search.md).

## Étape 3 : poser une première question

1. Utilisez la session ouverte avec le banc de travail. Pour une autre conversation, sélectionnez **Nouvelle session**.
2. Dans les commandes de la zone de message, choisissez un **Modèle**. Laissez pour l’instant le mode d’autorisation sur **Demander**.
3. Saisissez une question sur votre projet, par exemple « Quelle est la fréquence d’horloge SPI maximale du capteur, et quelles broches utilise-t-il ? », puis appuyez sur Enter.

L’agent fait une recherche dans vos documents, lit les pages pertinentes et répond. Les puces de citation de la réponse indiquent la source ; sélectionnez-en une pour ouvrir le document à la page, au titre ou à la ligne cités.

Si l’agent veut modifier un fichier ou exécuter un programme, il vous le demande d’abord avec une carte d’approbation. Consultez [Autorisations](permissions.md).

## Étapes suivantes

- Utilisez l’outil en ligne de commande VERA dans un terminal. Sous Windows, ouvrez le dossier d’installation ou le dossier extrait du ZIP et lancez `./vera-cli.cmd --help`. Avec le paquet deb Linux, lancez `vera-cli --help`. Pour l’AppImage, extrayez-le avec `--appimage-extract` et lancez `./squashfs-root/vera-cli --help`.
- Laissez l’agent travailler avec les outils de votre poste de test : [Plugins](plugins.md).
- Découvrez le fonctionnement des sessions, de l’orientation d’un tour en cours et de l’export : [Discussion et sessions](chat-and-sessions.md).
- Réglez la taille du texte, le thème et les mises à jour : [Paramètres](settings.md).

## Essayer l’aperçu du terminal hors ligne

Dans un terminal Windows, lancez `.\vera-cli.cmd chat --lang fr` depuis le dossier VERA. Sous Linux, utilisez `vera-cli chat --lang fr` après installation (`./vera-cli` dans le paquet extrait). Entrée envoie votre texte et lance une réponse prédéfinie. Pendant la lecture, essayez de rédiger un second message ou de redimensionner la fenêtre. Maj+Entrée ou Ctrl+J insère une ligne, Échap arrête la lecture et Ctrl+C ferme l’aperçu. Les textes restent en mémoire uniquement pendant l’aperçu.

## Dialoguer avec un modèle dans le terminal

Ouvrez un workbench VERA existant avec le lanceur installé. Remplacez le dossier, l’adresse du serveur et l’identifiant du modèle dans cet exemple.

```text
vera-cli chat --workbench "./board" --provider custom --base-url http://localhost:1234/v1 --model MODEL_ID --lang fr
```

Entrée envoie chaque message dans la même session. Échap annule le tour en cours, y compris pendant l’attente d’une décision. Ctrl+C ferme la conversation. Pour la reprendre, utilisez l’identifiant affiché avec `--session` et le même workbench.

Lancez `vera-cli chat --workbench "./board"` pour utiliser le profil, le modèle, les outils, les plugins et les compétences de VERA Desktop. Ajoutez `--model <provider/model>` pour choisir un modèle pour cette session. Pour votre abonnement ChatGPT, ajoutez `--provider chatgpt`. VERA utilise la connexion enregistrée ou ouvre le navigateur si nécessaire. Si la redirection échoue, collez son URL finale dans le terminal et appuyez sur Entrée. La saisie est masquée. Échap ou Ctrl+C annule la connexion.

Saisissez `/` pour afficher les commandes et leurs premières lettres pour filtrer la liste. Sélectionnez avec ↑/↓, complétez le nom avec Tab, exécutez avec Entrée ou poursuivez la saisie avec Échap.

Depuis un workbench ou l’un de ses sous-dossiers, lancez `vera-cli` pour ouvrir une session. `/help` présente les commandes et `/status` affiche le workbench, la session et le modèle. Choisissez avec `/model` ou `/reasoning`, les flèches et Entrée.

Avec `/providers`, connectez ChatGPT, OpenAI, un fournisseur hébergé, LM Studio ou un serveur compatible OpenAI. Sélectionnez une connexion pour la modifier, la tester, choisir ses modèles ou la déconnecter. Le test envoie des requêtes au fournisseur. Espace sélectionne un modèle et Entrée enregistre le choix dans le profil. Pour une première connexion locale, utilisez `/providers add lmstudio`, saisissez un nom et l’URL du serveur, puis choisissez un modèle et vérifiez ses limites de jetons. Ctrl+U efface le champ. Saisissez les clés API et les URL de redirection uniquement dans le champ masqué. Sans stockage protégé, le champ affiche Non chiffré et la clé est enregistrée sans chiffrement.

Avec `/workbench`, ouvrez un workbench récent ou saisissez son dossier. `/new` démarre une session et `/resume` affiche les conversations actives du workbench. Vous pouvez aussi saisir `/resume <id>`. Utilisez `/rename` pour le titre et confirmez `/archive` avec Entrée. Échap annule. Terminez le tour et répondez aux demandes en attente avant de changer de session.

Gérez les plugins, outils et compétences du workbench ouvert avec `/plugins`, `/tools` et `/skills`. Tapez pour filtrer, choisissez avec ↑/↓ et appuyez sur Entrée pour les détails et les actions. Entrée applique l’action, F5 actualise la liste et Échap revient en arrière. Les changements s’appliquent aux tours suivants. Chaque commande accepte aussi `list`, `info <id>`, `enable <id>` et `disable <id>`. `/skills show <name>` affiche le texte de la compétence localement.

Dans `/tools`, appuyez sur Espace pour cocher ou décocher l’outil sélectionné. VERA enregistre immédiatement le changement dans le workbench.

Dans `/plugins`, F3 ouvre le catalogue et F4 permet de saisir le chemin d’un dossier ou d’une archive ZIP. Utilisez `/plugins review <chemin absolu>` pour examiner le paquet et `/plugins install <chemin absolu>` pour l’installer dans le profil. `/plugins install catalog <id>` choisit un paquet du catalogue. `/plugins trust <id>` approuve la copie vérifiée du workbench sur cet ordinateur. Vérifiez le SHA-256, la source, les programmes et les règles avec ↑/↓. Tapez `oui` et appuyez sur Entrée pour confirmer ou sur Échap pour annuler. Activez les plugins séparément. `/plugins provision <id>` installe les programmes. `/plugins configure <id>` affiche les paramètres. Sélectionnez un secret et appuyez sur Entrée pour enregistrer ou remplacer les identifiants du profil. Saisissez les secrets uniquement dans le champ masqué. Sans stockage protégé, ils sont enregistrés sans chiffrement.

`/settings` ouvre les préférences du profil partagé. Sélectionnez Langue, appuyez sur Entrée, choisissez la langue et confirmez avec Entrée. Relancez le terminal. L’option `--lang` est prioritaire.

`/logins` ouvre les identifiants que l’agent peut lire, comme **Paramètres → Identifiants**. Sélectionnez un identifiant pour le modifier, ou **Ajouter un identifiant**. Le champ du mot de passe est masqué ; laissez-le vide pour conserver le mot de passe enregistré. **Supprimer l’identifiant** demande confirmation avant d’effacer. `/settings` l’affiche sous **Identifiants**.

Ouvrez Accès web pour choisir le moteur et l’authentification. Saisissez la clé dans le champ masqué. Le test respecte le réglage d’accès web enregistré. Échap interrompt le test ou revient en arrière. Réglez le navigateur interactif séparément pour le profil et le workbench. Installez le navigateur dans Desktop. Enregistrez ou annulez les modifications ; l’enregistrement remplace une clé enregistrée. La suppression d’une clé prend effet dès sa confirmation. Sans stockage sécurisé, la clé est enregistrée sans chiffrement.

`/advanced` ouvre les limites et les options avancées du workbench. Les deux commandes acceptent `profile`, `workbench` ou `session`. Utilisez ←/→ ou commencez par `/settings profile`, `/settings workbench` ou `/settings session`. Tapez pour filtrer, choisissez avec ↑/↓ et appuyez sur Entrée pour modifier, puis à nouveau pour enregistrer. Suppr retire la valeur locale, F5 actualise et Échap revient en arrière. Le modèle et les autorisations par défaut concernent les nouvelles sessions. Utilisez `/permissions` pour la session en cours. Lisez l’avertissement avant d’activer Bypass.

Sous le brouillon figurent le modèle, le raisonnement disponible, le contexte utilisé et les autorisations. `/status` affiche les détails. `~` marque une estimation et `—` une valeur inconnue. Les pourcentages rapportent la taille de la requête à la fenêtre complète ou au budget d’entrée.

Ouvrez `/statusline` ou choisissez `statusline` dans `/settings`. Utilisez ←/→ pour la portée, 1/2/3 pour la disposition et ↑/↓ pour le champ. Espace coche ou décoche, +/− déplace le champ. Entrée enregistre, Échap annule et Suppr prévisualise la réinitialisation. VERA vérifie les préférences locales de session, du workbench et du profil dans cet ordre, puis utilise le mode compact.

Utilisez `/context` pour consulter la part utilisée de la fenêtre de contexte et du budget d’entrée. `~` indique une estimation. Confirmez `/compact` pour résumer l’historique sans modifier la conversation. Si le résumé est indisponible, VERA en indique la raison lorsqu’elle est connue.

Avec `/export`, choisissez Markdown ou JSON et saisissez le chemin absolu d’un nouveau fichier `.md` ou `.json` hors de `.vera` et du profil VERA. Vérifiez la destination ; l’export contient la session telle qu’elle est enregistrée. Entrée confirme l’export ou le résumé et Échap annule l’opération avant son démarrage.

L’en-tête affiche la version installée et ses nouveautés. Consultez les notes fournies avec `/changelog` et les raccourcis avec `/hotkeys`. Si la vérification est activée, les mises à jour disponibles apparaissent aussi. Page haut et Page bas font défiler la conversation, y compris les derniers messages d’une session reprise. Ctrl+Fin revient aux nouveaux messages. `/reload` actualise les paramètres, extensions et compétences de l’atelier. `/login` et `/logout` ouvrent la confirmation ChatGPT dans le profil partagé. `/quit` permet aussi de quitter.

Indiquez à `/import` le chemin absolu d’un export JSON VERA local hors du profil et de `.vera` (8 Mio et 20 000 événements maximum). Vérifiez le fichier, son empreinte, le nombre de messages et l’atelier de destination. Échap annule. Entrée crée une session distincte avec le texte de l’utilisateur et de l’assistant. VERA ignore les pièces jointes, les opérations et les autorisations. Vos prochains messages pourront envoyer cet historique au fournisseur choisi. Importez uniquement des conversations fiables.

Appuyez sur F2 pour examiner une demande. Saisissez `approve` ou `deny`. Si un mot de confirmation apparaît, saisissez `approve` suivi de ce mot. Pour répondre à une question, entrez le numéro du choix, une réponse libre ou `/cancel`. Échap revient au brouillon. Quittez le terminal avec `/exit` ou Ctrl+C. Avec `/text 2`, vous envoyez le texte littéral `2`.
