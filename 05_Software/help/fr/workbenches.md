# Bancs de travail

Un banc de travail est un dossier de projet dans lequel VERA travaille : sources, fiches techniques, schémas, journaux et notes. VERA conserve ses propres données pour ce dossier dans un sous-dossier `.vera/` et ne déplace ni ne convertit vos autres fichiers. Chaque banc de travail a ses propres sessions, son propre index de documents, ses propres instructions et ses propres plugins activés.

## Créer un banc de travail

1. Sélectionnez **Nouveau banc** dans la barre latérale.
2. Sous **Général**, sélectionnez **Choisir un dossier** et choisissez le dossier. **Nom du banc de travail** est repris du nom du dossier ; modifiez-le si vous le souhaitez.
3. Sous **Documents et RAG**, vérifiez les dossiers de documentation trouvés par VERA, ou sélectionnez **Ajouter un dossier…**. La ligne d’aperçu indique combien de documents seront indexés. **Avancé : motifs d’inclusion et d’exclusion** permet de modifier directement les motifs.
4. Ajustez éventuellement les autres sections (voir le tableau ci-dessous).
5. Sélectionnez **Créer un banc de travail** en haut à droite.

Si le dossier est déjà un banc de travail, VERA propose **Ouvrir ce banc de travail** à la place. Un fichier `.vera/WORKBENCH.md` existant est conservé tel quel. Sinon, si la racine du dossier contient `AGENTS.md`, `CLAUDE.md`, `QWEN.md`, `GEMINI.md` ou `.github/copilot-instructions.md`, le premier d’entre eux, dans cet ordre, remplit **Instructions** ; modifiez le texte avant **Créer un banc de travail**. Les modifications ultérieures de ce fichier ne sont pas copiées.

Utilisez un dossier sur un disque local. Les partages réseau ne sont pas pris en charge.

## Bancs de travail ouverts, récents et épinglés

- **Ouvrir un banc** ouvre un dossier qui contient déjà `.vera/workbench.yaml`. Pour tout autre dossier, il continue dans **Nouveau banc** avec ce dossier choisi.
- La barre latérale liste vos bancs de travail récents. Les bancs de travail épinglés restent en haut.
- Chaque ligne a un menu **Actions du banc de travail** : **Épingler** ou **Désépingler**, **Monter**, **Descendre**, **Modifier le banc**, **Ouvrir dans l’Explorateur**, **Fermer le banc de travail** et **Retirer de la liste**.
- **Retirer de la liste** retire uniquement l’entrée ; aucun fichier n’est supprimé.
- Si un dossier a été déplacé ou supprimé, son entrée affiche **Dossier introuvable**. Retirez-le de la liste ou ouvrez le dossier à son nouvel emplacement.
- **Afficher les sessions** et **Masquer les sessions** développent ou réduisent les sessions d’un banc de travail dans la barre latérale.
- Au démarrage, VERA rouvre le banc de travail ouvert lors de sa dernière fermeture, sur sa dernière session. Après **Fermer le banc de travail**, VERA démarre sans banc de travail.

Sélectionnez le nom d’un banc de travail pour afficher sa **Vue d’ensemble du banc de travail** : le modèle de conversation, le mode d’autorisation, les sources indexées et exclues, et les sessions.

## Modifier un banc de travail

Sélectionnez **Modifier le banc** dans la vue d’ensemble ou dans le menu de la ligne. Modifiez les sections, puis sélectionnez **Enregistrer** en haut à droite ; **Annuler** abandonne vos modifications. Si vous quittez la page avec des modifications non enregistrées, VERA vous le demande d’abord.

| Section | Ce qu’elle définit |
|---|---|
| **Général** | Nom et description |
| **Interface** | Visibilité des **Onglets du panneau droit** |
| **Documents et RAG** | Les dossiers et fichiers indexés |
| **Agent et conversation** | Modèle par défaut, mode d’autorisation par défaut, **Niveau de détail**, **Mémoire** |
| **Instructions** | Le texte de `.vera/WORKBENCH.md`, que l’agent lit dans chaque session |
| **Outils** | Outils VERA généraux : fichiers, recherche, documents, planification, compétences/aide, terminal et exécution générale |
| **Compétences** | Compétences du banc de travail et de l’utilisateur : les activer, les créer et les modifier |
| **Indexation** | Paramètres d’embedding et valeurs par défaut de la recherche de documents de l’agent |
| **Plugins** | Plugins activés, autorisations de leurs outils spécialisés et programmes, outils partagés électricité / automatisation |

Gardez des instructions courtes et factuelles : la carte, le microcontrôleur, la chaîne de compilation, les conventions. Par défaut, l’agent reçoit les 16 premiers Kio du fichier. Modifiez la **Limite des instructions du banc (Kio)** dans la section **Avancé** de l’éditeur du banc. VERA conserve le texte intégral et vous avertit lorsque seul le début est transmis.

Au-dessus du texte, la ligne **Prompt** fixe ce que VERA ajoute à votre demande. **Core** est toujours actif : les règles nécessaires aux outils, aux autorisations et à la sécurité, sans rôle ni fonction. Viennent ensuite **Contexte d’environnement** (voir plus bas), puis **Rôle**, une liste déroulante où vous choisissez un seul rôle ou **Aucun rôle** : **Architecte système**, **Assistant électronique**, **Achat de composants**, **Simulation et analyse**, **Concepteur PCB**, **Développeur embarqué**, **Développeur logiciel**, **Débogage**, **Concepteur d’automatismes**, **Testeur**, **Ingénieur conformité**, **Ingénieur production**, **Relecteur de conception** et **Rédacteur technique**. Survolez un rôle pour lire ce qu’il ajoute. Le rôle fixe la fonction de VERA et ajoute ses propres règles ; avec un rôle, l’agent inspecte aussi les fichiers avant de les modifier, vérifie ses modifications et répond dans votre langue. Avec **Aucun rôle**, l’agent suit votre demande telle quelle ; les citations qu’il donne fonctionnent toujours. Un nouveau banc démarre avec Assistant électronique. Le choix est le rôle par défaut des nouvelles sessions ; chaque session peut changer son rôle avec **Rôle** à côté de la zone de message. Une session garde son rôle, même après un redémarrage, et les sessions qui ont tourné avant les rôles gardent les règles qu’elles avaient. Ouvrez **Aperçu du prompt** pour lire et copier le prompt système produit par vos choix actuels. Vos propres rôles, définis dans Paramètres → Rôles, suivent les rôles intégrés. Un workbench dont le rôle n’est pas défini sur cet ordinateur, par exemple créé sur un autre ordinateur, affiche **Rôle manquant** et utilise Assistant électronique jusqu’à ce que vous choisissiez un autre rôle ou définissiez ce rôle.

**Contexte d’environnement**, entre Core et Rôle, indique aux nouvelles sessions la machine sur laquelle elles travaillent. À sa première requête, une session enregistre le nom, la version et la build du système, le modèle et le nombre de cœurs du processeur, la RAM totale, le dossier du banc et les dossiers supplémentaires, la branche et le commit Git et si des fichiers suivis ont des modifications non validées, ainsi que les ports série avec leur description, leur fabricant et leurs identifiants USB. L’agent reçoit ce bloc à chaque requête de la session, inchangé, même après un redémarrage ; une nouvelle session l’enregistre à nouveau. Une partie illisible en 5 secondes apparaît comme indisponible. Chaque message envoyé porte aussi pour l’agent votre date, votre heure et votre fuseau horaire locaux ; la discussion n’affiche que votre texte. Tout cela part chez le fournisseur de modèle choisi. Il est actif par défaut ; désactivez-le pour un banc dont les détails de la machine ne doivent pas parvenir au fournisseur de modèle. Le réglage s’applique aux nouvelles sessions ; avec **Aperçu du prompt** ouvert, l’activer ajoute le bloc avec les valeurs actuelles de cette machine.

## Compétences

Les compétences sont des instructions réutilisables pour l’agent. Ouvrez **Modifier le banc > Compétences** ou **Compétences** dans l’onglet **Instructions et compétences** de la session. Choisissez les compétences disponibles et cliquez sur **Enregistrer**. **Annuler** abandonne les changements d’activation.

Choisissez **Créer une compétence**, saisissez un nom composé de minuscules (a–z), chiffres et tirets (1–64 caractères), puis **Ce banc de travail** ou **Tous mes bancs de travail**. Ce dernier choix utilise le profil VERA actuel, sans partage automatique avec d’autres utilisateurs ou installations. **Créer et modifier** ouvre un modèle : complétez la description et la procédure, puis enregistrez. **Annuler** abandonne les modifications inachevées, pas la compétence déjà créée.

Les compétences du banc et de l’utilisateur proposent **Modifier les instructions**. Les compétences officielles et des plugins proposent **Voir les instructions** en lecture seule. **Actualiser la liste** relit la liste ; **Réessayer** n’apparaît qu’après un échec et répète l’opération concernée. Un banc en lecture seule permet d’actualiser et de consulter, mais pas de modifier. **Fermer** ou Échap ferme le dialogue ; Échap abandonne d’abord le formulaire de création ou d’édition ouvert.

## Onglets du panneau droit

Ouvrez **Modifier le banc > Interface > Onglets du panneau droit**. Les onglets s’affichent dans cet ordre. Une coche indique les onglets activés dans un nouveau banc.

1. **Fichiers** ✓
2. **Modifications et artefacts** ✓
3. **Plan** ✓
4. **Signets**
5. **Exécutions**
6. **Terminal** ✓
7. **Instructions et compétences**

**Rétablir les valeurs par défaut** rétablit la sélection initiale dans le brouillon. **Enregistrer** applique le choix et **Annuler** l’abandonne.

Lorsque vous changez de banc, **Fichiers** est sélectionné si l’onglet est visible, ou le premier onglet disponible.

L’enregistrement actualise immédiatement toutes les sessions de ce banc, même après réouverture ou redémarrage de VERA. Les autres bancs conservent leur propre sélection. Masquer l’onglet actif sélectionne le premier onglet restant dans l’ordre habituel. Tous les masquer ferme le panneau et supprime son bouton d’ouverture habituel. **Onglets du panneau droit** reste accessible sur la page principale ; l’éditeur reste disponible depuis la vue d’ensemble et le menu latéral.

Les flèches, Début et Fin ne parcourent que les onglets visibles. Le raccourci du terminal ne révèle jamais un onglet masqué et propose un lien vers ces paramètres. Le masquage ne change que l’affichage : instructions, fichiers, modifications, artefacts, plans et historique sont conservés, les outils de l’agent fonctionnent toujours et les terminaux et programmes actifs continuent. Fermer reste disponible lorsque le panneau est affiché et n’est pas un onglet configurable.

## Bancs de travail en lecture seule

Un banc de travail s’ouvre en lecture seule lorsqu’un autre processus VERA l’a déjà ouvert, par exemple une seconde installation de VERA. Vous pouvez lire les sessions, parcourir et ouvrir des fichiers et exporter des sessions, mais vous ne pouvez ni envoyer de messages ni enregistrer de paramètres. Fermez l’autre instance et rouvrez le banc de travail pour y travailler.

## Le dossier .vera

| Élément | Contenu |
|---|---|
| `workbench.yaml` | La configuration du banc de travail ; modifiez-la avec **Modifier le banc** |
| `WORKBENCH.md` | Les instructions destinées à l’agent |
| `.veraignore` | Règles facultatives pour les fichiers que l’agent et l’index ne doivent pas voir |
| `skills/` | Compétences de ce banc de travail |
| `plugins/` | Paquets de plugins partagés avec le projet |
| `vera.db` | Sessions, approbations, modifications et index des documents |
| `artifacts/`, `downloads/`, `runs/` | Artefacts des sessions, fichiers téléchargés, journaux d’exécution des programmes |

`.vera/` contient un `.gitignore` qui ne garde sous contrôle de version que la configuration, les instructions, `.veraignore` et les compétences. L’agent ne peut pas modifier `workbench.yaml` ni `.vera/plugins`, quel que soit le mode d’autorisation.

`.veraignore` utilise la même syntaxe de motifs que `.gitignore`. Les dossiers `.vera`, `.git` et `node_modules` sont toujours ignorés.

## Dossiers supplémentaires

Dans **Modifier le banc > Général > Dossiers supplémentaires**, choisissez **Ajouter un dossier**, puis un dossier absolu, par exemple un dépôt voisin. **Enregistrer** accorde l’accès ; **Annuler** abandonne la sélection. La vue d’ensemble liste les dossiers enregistrés. Supprimez un dossier et enregistrez pour révoquer immédiatement l’accès, y compris pour les opérations en attente. Un banc en lecture seule ne peut pas modifier ces autorisations.

Les outils ordinaires read, list, glob, grep, write et edit ainsi que les dossiers de travail shell utilisent ces dossiers avec les mêmes accords Demander ou Modification auto que le banc. Les chemins externes doivent être absolus ; les chemins relatifs partent toujours du banc principal. Les sources externes ont une identité absolue, sans citation locale de document. Les règles d’exclusion restent actives ; les données VERA sont refusées même via des liens. L’ajout n’indexe pas ces dossiers : index, journaux, artefacts et données générées restent dans le banc principal. Les commandes gardent les droits du compte système, sans bac à sable.

## Mémoire

À la fin de **Modifier le banc > Agent et conversation**, sous **Mémoire**, choisissez si l’agent utilise la mémoire dans ce banc, puis Enregistrer ou Annuler en haut à droite. Consultez [Discussion et sessions](chat-and-sessions.md) pour la mémoire de l’agent.
