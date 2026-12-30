# Dépannage

## L’agent ne répond pas

- Ouvrez **Paramètres** → **Fournisseurs** et sélectionnez **Tester** sur la connexion utilisée par la session. L’étape en échec vous indique où chercher ; consultez [Fournisseurs et modèles](providers.md).
- **Impossible de joindre …** : le serveur local n’est pas démarré, ou l’adresse ou le réseau est incorrect.
- **Échec de l’authentification** : saisissez à nouveau la clé ou reconnectez-vous avec ChatGPT.
- **La limite de contexte a été atteinte** : raccourcissez l’entrée, démarrez une nouvelle session ou corrigez la fenêtre de contexte d’une connexion personnalisée.
- Un tour bloqué peut toujours être terminé avec **Arrêter**.

## VERA derrière un proxy

VERA n’a pas de paramètre de proxy propre.

- L’application de bureau utilise les paramètres de proxy et le magasin de certificats du système d’exploitation pour les connexions aux modèles, la recherche et la lecture web, et les téléchargements en HTTPS. Un proxy qui demande un nom d’utilisateur et un mot de passe n’est pas pris en charge. Les téléchargements en HTTP simple et le navigateur interactif se connectent directement.
- `vera-cli` utilise les variables d’environnement `HTTP_PROXY`, `HTTPS_PROXY` et `NO_PROXY` et fait aussi confiance au magasin de certificats du système d’exploitation. Indiquez les serveurs de modèles locaux dans `NO_PROXY`, par exemple `localhost,127.0.0.1`.
- Les paquets Python des plugins font aussi confiance au magasin de certificats du système d’exploitation, mais n’utilisent pas ses paramètres de proxy. Ils utilisent l’adresse `plugins.proxy` de `settings.json` ou, à défaut, les variables d’environnement de proxy. Pour les installer depuis l’index de paquets de votre entreprise, indiquez son adresse dans `plugins.index`.

## Le banc de travail est en lecture seule

Le message **Ce banc de travail est ouvert en lecture seule, car un autre processus ou un verrou le détient.** signifie qu’un autre processus VERA a ouvert le banc de travail. Fermez-le, puis rouvrez le banc de travail. Un banc de travail situé sur un partage réseau n’est pas pris en charge ; déplacez-le sur un disque local.

## L’agent ne trouve pas une information dans les documents

1. Ouvrez l’onglet **Fichiers** et regardez l’état du document.
2. **OCR requis** : le PDF est une numérisation sans texte. Utilisez un PDF avec une couche de texte.
3. **Échec** ou **Non pris en charge** : la raison est affichée sur le document et dans **Propriétés**. Les anciens fichiers `.doc`, `.ppt` et `.xls` ne sont pas indexés.
4. Le document n’a aucun état : il se trouve en dehors des dossiers indexés. Ajoutez son dossier dans **Modifier le banc** → **Documents et RAG**, et vérifiez que ni `.vera/.veraignore` ni, si **Utiliser .gitignore** est coché, un fichier `.gitignore` ne l’exclut.
5. Sélectionnez **Réindexer**. Si l’indexation s’est arrêtée, sélectionnez **Relancer l’indexation**.

Consultez [Documents et recherche](documents-and-search.md).

## Une citation n’a pas pu être vérifiée

Le fichier cité a été modifié ou supprimé après la réponse, ou l’agent a cité quelque chose qu’il n’a pas lu. Demandez à l’agent de vérifier à nouveau.

## L’agent n’utilise pas un plugin

- Le plugin est-il activé pour ce banc de travail ? Vérifiez **Modifier le banc** → **Plugins**.
- Son **État** affiche-t-il **Prêt** ? Sinon, sélectionnez **Vérifier les dépendances**, installez ce qui manque et complétez sa **Configuration**.
- En mode **Lecture seule**, seules les commandes sûres s’exécutent ; les commandes classées **Bloqué** ne s’exécutent jamais. Consultez [Autorisations](permissions.md).
- **Non approuvé sur cette machine** ou **Les fichiers du plugin ont changé depuis son examen ; réinstallez-le.** : examinez et réinstallez le plugin.
- Un programme ne se comporte pas comme prévu : ouvrez l’onglet **Exécutions** et sélectionnez **Ouvrir le journal**.

Consultez [Plugins](plugins.md).

## Le catalogue de plugins ne s’affiche pas

Lorsque le catalogue est injoignable ou que sa signature ne correspond pas, la page **Plugins** affiche à la place les plugins fournis avec VERA. Vérifiez le réseau et l’**URL du catalogue** sous **Paramètres du catalogue**, ou utilisez **Catalogue par défaut**.

## Mises à jour

- **Mise à jour reportée jusqu’à la fin de tous les tours et approbations.** : terminez ou arrêtez les sessions en cours.
- **Le flux de mises à jour est injoignable.** : vérifiez le réseau, puis sélectionnez **Vérifier maintenant**.
- Les installations portables et Linux `.deb` n’installent pas les mises à jour elles-mêmes ; consultez [Paramètres](settings.md).

## VERA se ferme juste après le démarrage

Si le fichier `settings.json` est invalide, VERA affiche son chemin et les paramètres concernés au démarrage. Corrigez ou déplacez le fichier pour recréer les valeurs par défaut, puis configurez à nouveau vos fournisseurs et préférences.

## Journaux

VERA écrit un fichier journal par jour, `vera-YYYY-MM-DD.log`, dans le dossier `logs` de son dossier de données, et conserve les sept plus récents, ou le nombre fixé par **Conservation des journaux** dans les [paramètres avancés](advanced-settings.md). La sortie des programmes des plugins ne figure pas dans ces journaux, mais dans `.vera/runs/` du banc de travail.

Le journal quotidien contient toujours une ligne quand un tour de l’agent ou une exécution de programme ou de commande commence et se termine, avec ses identifiants, son résultat, sa durée et son code de sortie, et **Journalisation étendue** dans les [paramètres avancés](advanced-settings.md) ajoute des lignes `diag.` détaillées. Aucune ne contient de messages ni de sortie de programme. Une ligne d’erreur cite la première ligne de l’erreur telle qu’elle s’est produite, avec toute adresse, tout jeton ou mot de passe qu’elle contient ; pour montrer à quelqu’un d’autre ce qui s’est passé, exportez une capture de diagnostic (ci-dessous), qui remplace les secrets et identifiants.

## Capture de diagnostic

Une capture de diagnostic rassemble, pendant peu de temps, les éléments nécessaires pour comprendre ce qui s’est passé dans un banc de travail : quelles requêtes au modèle, quels appels d’outils, approbations et exécutions ont eu lieu dans ses sessions directes et déléguées, et comment chacun s’est terminé.

1. Activez **Afficher les paramètres avancés** dans **Paramètres** → **Avancé**.
2. Ouvrez **Modifier le banc** → **Avancé**, choisissez une **Durée** de 15 minutes à 4 heures et sélectionnez **Démarrer la capture**. L’éditeur et un point à côté du banc dans la barre latérale montrent qu’elle est active et jusqu’à quand.
3. Reproduisez le problème.
4. Sélectionnez **Arrêter la capture**, puis **Exporter…**. Cochez les exécutions dont vous voulez inclure la fin de sortie : chacune est d’abord affichée exactement telle que l’export la contiendra, avec les secrets remplacés. Utilisez **Tout sélectionner** ou **Tout désélectionner** pour modifier toute la sélection en une fois. Sélectionnez **Exporter le ZIP** et choisissez où l’enregistrer.

Une capture ne modifie aucun paramètre, aucun mode d’autorisation ni aucun niveau de **Niveau de détail**. Elle n’enregistre que le banc choisi ; les défaillances de toute l’application, par exemple une fenêtre qui ne répond plus, sont ajoutées et marquées comme globales. Elle s’arrête d’elle-même à la fin de sa durée, quand sa limite de 32 Mio est atteinte ou quand VERA se ferme ; une capture coupée par un plantage apparaît comme interrompue. L’éditeur marque une capture comme incomplète quand quelque chose a été perdu.

Le ZIP contient `manifest.json` (intervalle, version de VERA, les sources et ce qui a été omis, tronqué, masqué ou perdu), `summary.md` et `timeline.jsonl`. `summary.md` distingue les erreurs d’outil, les codes de sortie non nuls, les délais dépassés, les erreurs globales et les décisions d’approbation. Pour chaque appel d’outil, il montre séparément ce que le programme a fait, ce que VERA a enregistré et ce que le modèle a reçu ; ce que VERA n’a pas pu observer est écrit `unknown`. Il contient des identifiants, des heures et des résultats, jamais de prompts, de messages, de documents, de clés ni de sortie de programme, sauf les fins de sortie cochées. Les secrets enregistrés, jetons, clés et mots de passe sont remplacés, et les dossiers du banc, des données de VERA et personnel deviennent `<workbench>`, `<userData>` et `~`. L’export reste sur votre ordinateur ; VERA n’envoie rien. Les fichiers journaux que les plugins écrivent eux-mêmes ne sont pas collectés.

## Où VERA conserve ses données

Les données de l’application se trouvent dans un seul dossier :

| Installation | Dossier |
|---|---|
| Windows | `%APPDATA%\VERA\` |
| Linux | `~/.config/VERA/` |
| Portable | `data` à côté de `vera.exe` |

| Élément | Contenu |
|---|---|
| `settings.json` | Préférences, connexions aux fournisseurs sans les clés, bancs de travail récents |
| `credentials.json` | Clés et jetons de connexion, chiffrés lorsque le système le permet |
| `scheduled-tasks.json` | [Tâches planifiées](scheduled-tasks.md) et historique de leurs exécutions |
| `logs/` | Fichiers journaux quotidiens |
| `plugins/` | Plugins installés et programmes que VERA a installés pour eux |
| `window-state.json` | Taille et position de la fenêtre |

Tout ce qui appartient à un projet, comme les sessions, l’index des documents, les artefacts, les téléchargements et les journaux d’exécution, se trouve dans le dossier `.vera/` propre au banc de travail ; consultez [Bancs de travail](workbenches.md).
