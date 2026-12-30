# Discussion et sessions

## Mémoire de l’atelier

Dans **Paramètres de l’application → Données et confidentialité → Mémoire**, choisissez le réglage par défaut de la mémoire de l’agent. Elle est désactivée au départ. Dans **Modifier le banc → Agent et conversation → Mémoire**, choisissez **Utiliser le réglage de l’application**, **Activée** ou **Désactivée**. Ce choix s’applique à l’agent dans cet atelier. Vous pouvez gérer les notes enregistrées même lorsque la mémoire de l’agent est désactivée.

Quand l’agent propose une note, la conversation affiche son texte exact. Pour une modification, la note actuelle apparaît à côté du texte proposé. **Enregistrer la note** confirme cette proposition une seule fois. **Rejeter** l’écarte. Dans une autre conversation du même atelier, vous pouvez demander à l’agent de rechercher des notes pertinentes.

Dans **Notes enregistrées**, vous pouvez rechercher dans le titre, le texte et les étiquettes des notes de l’atelier courant. Depuis les résultats, ouvrez la conversation source, modifiez la note ou supprimez-la. La suppression de la conversation source préserve la note. Une note supprimée disparaît des résultats de recherche en mémoire. Le texte déjà enregistré dans les conversations suit les règles habituelles de conservation des sessions.

Dans **Notes enregistrées**, choisissez **Supprimer toutes les notes de mémoire** pour vider la mémoire de cet atelier. Vérifiez le nombre de notes et confirmez la suppression définitive. Les propositions de mémoire en attente dans cet atelier expirent.

Le schéma de mémoire de cette préversion exige une base de données d’atelier à jour. Recréer un ancien fichier `.vera/vera.db` efface les conversations, les plans, les modifications enregistrées et l’index des documents.

## Ouvrir une trame citée dans Wireshark

Dans la réponse de l’agent, sélectionnez **Ouvrir la trame … dans Wireshark**, puis **Ouvrir dans Wireshark**. Installez Wireshark Desktop et TShark localement. VERA vérifie le fichier PCAP ou PCAPNG cité et ouvre une copie vérifiée au numéro de trame propre à ce fichier, y compris pour une capture dérivée.

Laissez **Filtre d’affichage** vide pour reprendre le filtre de la citation, s’il existe. Vous pouvez saisir un autre filtre d’affichage hors ligne. Si le filtre masque la trame citée, VERA l’ajoute au filtre et vous en informe. Si la capture a changé ou est inaccessible, inspectez-la de nouveau pour obtenir une nouvelle citation.

Une session est une conversation avec l’agent au sein d’un banc de travail. VERA enregistre chaque session dans le banc de travail : vous pouvez donc fermer l’application et reprendre plus tard. Plusieurs sessions peuvent s’exécuter en même temps. Par défaut, au plus quatre tours s’exécutent en même temps dans tous les bancs de travail ouverts, ou le nombre défini par **Tours simultanés** dans [Paramètres avancés](advanced-settings.md) ; un message envoyé à la limite reste non envoyé dans la zone de saisie jusqu’à la fin d’un tour.

## Démarrer et gérer des sessions

- **Nouvelle session** démarre une conversation dans le banc de travail ouvert. S’il existe une session vide inutilisée, VERA l’ouvre au lieu d’en créer une autre.
- Le premier message devient le titre. Utilisez **Renommer** à tout moment, y compris pendant un tour.
- Sélectionnez la loupe **Rechercher des sessions** à côté de **Nouvelle session** pour chercher par titre et par texte des messages. Appuyez sur **Échap** dans le champ de recherche ou sélectionnez de nouveau la loupe pour retrouver la liste complète. Utilisez les commandes de pagination sous les listes longues pour voir les autres sessions.
- Chaque ligne de session possède un menu avec **Exporter en Markdown**, **Exporter en JSON**, **Renommer**, **Monter**, **Descendre**, **Archiver** et **Supprimer**.
- Pour essayer autre chose à partir d’un point antérieur, survolez l’un de vos messages ou atteignez-le avec Tab, puis sélectionnez **Créer une branche à partir d’ici**. Une nouvelle session s’ouvre avec la conversation qui précède ce message ; le message et ses images attendent dans la zone de message, et rien n’est envoyé tant que vous n’avez pas sélectionné **Envoyer**. **Créer une branche après cette réponse**, sur une réponse, garde la conversation jusqu’à cette réponse incluse et ouvre une zone de message vide. La session d’origine ne change pas, et son tour en cours continue.
- Une ligne dans la nouvelle session indique où commence la branche et nomme l’original ; sélectionnez le titre pour y revenir. Seule la conversation est copiée : les fichiers du banc de travail gardent leur contenu actuel et ne sont pas restaurés. Un artefact enregistré de nouveau après le point de branche n’est pas dans la branche.
- Une session affiche son état : **Inactive**, **En cours**, **En attente d’approbation** ou **Erreur**. Une session en cours porte une marque qui tourne près de l’heure, et une session en attente d’approbation un bouclier.

## Sessions des autres bancs de travail

Les tours continuent lorsque vous ouvrez un autre banc de travail. Dans la barre latérale, la ligne d’un banc de travail affiche une marque avec le nombre de ses sessions en cours et en attente, même lorsque la ligne est repliée ; un bouclier signale une session qui attend votre approbation. Sélectionnez la marque (ou donnez-lui le focus et appuyez sur Entrée) pour lister ces sessions. Choisissez une session pour l’ouvrir dans son banc de travail, où vous pouvez examiner l’approbation, ou **Arrêter** pour ne terminer que ce tour. Pendant les tours, **Bancs de travail** indique combien s’exécutent et la limite **Tours simultanés**. À la limite, un nouveau message reste dans la zone de saisie : attendez la fin d’un tour ou arrêtez-en un dans la barre latérale, puis envoyez-le de nouveau.

## Activité

Ouvrez **Activité** dans la barre de titre pour voir les sessions en cours, les approbations et questions en attente et les réponses non lues de tous les bancs de travail. Utilisez Tab pour vous déplacer dans la vue, Entrée pour ouvrir un élément et Échap pour fermer la vue. VERA demande confirmation avant d’abandonner les modifications non enregistrées. Une question encore en attente s’ouvre sur sa carte.

Les réponses non lues restent accessibles lorsque les alertes du bureau sont désactivées. VERA conserve jusqu’à 100 réponses terminées avec succès depuis le lancement de l’application. L’ouverture d’une réponse non lue la marque comme lue. **Tout marquer comme lu** vide cette liste et laisse visibles les sessions en cours et les demandes en attente.

## Écrire un message

Saisissez votre texte dans la zone de message (**Interrogez VERA sur votre projet…**). Enter envoie, Shift+Enter ajoute une ligne, et @ complète les chemins des fichiers du banc de travail. Pour donner un fichier à l’agent, choisissez **Joindre comme contexte** sur ce fichier dans l’onglet **Fichiers** ; il apparaît sous forme de puce au-dessus de la zone de message.

À côté de la zone de message, vous choisissez le **Rôle**, le **Modèle**, le **Niveau de raisonnement** et le **Mode d’autorisation** de cette session. Les nouvelles sessions reprennent le rôle, le modèle et le mode d’autorisation des paramètres du banc de travail. Survolez **Rôle** pour lire ce qu’ajoute le rôle choisi ; la zone de message vide nomme aussi le rôle. Dans une fenêtre étroite, **Rôle** n’affiche que son icône. Un autre rôle, ou **Aucun rôle**, s’applique dès la requête suivante et reste attaché à cette session, même après un redémarrage ; le rôle par défaut du banc de travail ne change pas. Vos propres rôles, définis dans Paramètres → Rôles, suivent les rôles intégrés ; si le rôle d’une session est supprimé, la session utilise le rôle de son workbench.

Collez ou déposez une image dans le champ de message, ou choisissez **Joindre une image** pour sélectionner un fichier. Dans Fichiers, faites glisser l’image vers le champ de message ou choisissez **Joindre une image** dans son menu. Retirez une image avec le bouton de sa vignette. VERA conserve les originaux importés dans le banc de travail. Les images jointes depuis Fichiers gardent leurs chemins.

Sélectionnez la vignette d’un message envoyé pour ouvrir l’image dans la visionneuse de fichiers. Si l’image est introuvable, le message affiche son chemin enregistré dans le banc de travail.

Par défaut, un message peut inclure jusqu’à huit images PNG, JPEG, GIF ou WebP, dans la limite de 20 Mio par fichier. Modifiez ces limites dans **Paramètres** → **Avancé** → **Images**. Le fournisseur peut refuser une requête qui dépasse ses propres limites. VERA réduit la copie envoyée au modèle à 2048 pixels au maximum sur le côté le plus long et conserve le fichier original. Un modèle qui accepte uniquement du texte reçoit les chemins. La synthèse des anciens messages conserve les chemins des images sous forme de notes textuelles. Les exports de session incluent ces chemins.

Consultez [Fournisseurs et modèles](providers.md) pour savoir comment VERA détermine si le modèle choisi accepte les images.

Indiquez à l’agent le chemin relatif d’une image du banc de travail pour qu’il l’examine. Avec un modèle compatible, il peut utiliser `view_image` pour lire des fichiers PNG, JPEG, GIF, WebP, TIFF ou BMP dans la limite de taille configurée. Le côté le plus long de la copie envoyée au modèle mesure au plus 2048 pixels. L’outil ouvre les fichiers que `read` ouvre : dans le banc, dans les dossiers qui lui sont ajoutés et, en mode Contournement, partout sur l’ordinateur. Le résultat dans l’historique de la session conserve le chemin. **Modifier le banc** → **Outils** affiche l’option si le modèle par défaut du banc accepte les images.

L’agent peut rouvrir une image envoyée dans cette session en utilisant son chemin enregistré. Il peut examiner jusqu’à huit images par étape et conserve pendant le tour les huit dernières images ouvertes par l’outil.

Cliquez sur un chemin local ou un lien Markdown vers un fichier dans la discussion. VERA vérifie le banc de travail et ses dossiers supplémentaires autorisés. Placez les chemins contenant des espaces dans du code en ligne. Pour les rapports HTML, **Ouvrir dans le navigateur** affiche le chemin complet et demande confirmation avant l’ouverture dans l’application associée.

## Prochaines étapes suggérées

Activez **Suggérer les prochaines étapes** dans **Paramètres > Apparence et langue**. Chaque banc peut reprendre le réglage de l’application ou choisir son propre réglage dans **Modifier le banc > Agent et chat**. Le réglage est désactivé par défaut et s’applique à la création de la session.

Dans une session où l’option est active, une réponse terminée peut proposer jusqu’à trois étapes, comme un test que l’agent pourrait lancer ensuite. La première suggestion de la dernière réponse apparaît en italique dans le champ de message vide. Appuyez sur **Tab** dans ce champ ou cliquez sur l’indicateur **Tab** pour l’insérer. Cliquez sur une suggestion sous une réponse pour l’insérer au curseur. Vous pouvez modifier le brouillon avant de l’envoyer. Les suggestions enregistrées restent disponibles à la réouverture de la session.

## Dicter un message

Sélectionnez un modèle dans [Paramètres > Dictée](settings.md). En mode maintien, maintenez le bouton du microphone ou son raccourci. Lorsque le bouton a le focus, maintenez Espace ou Entrée. Relâchez pour transcrire. En mode démarrage et arrêt, appuyez une fois pour enregistrer et une seconde fois pour transcrire. Échap ou Annuler la dictée abandonne l’enregistrement ou la transcription et laisse l’agent poursuivre son travail. La dictée est annulée si vous quittez le chat ou si la fenêtre perd le focus.

Le résultat apparaît à la position initiale du curseur ou après le texte sélectionné. Si vous avez modifié le brouillon pendant la dictée, le résultat s’ajoute à la fin. Le texte et les pièces jointes restent dans le brouillon. Relisez le texte et envoyez-le avec Entrée ou Envoyer.

## Orienter ou arrêter un tour en cours

Pendant que l’agent travaille, vous pouvez continuer à écrire et envoyer d’autres messages, par exemple « vérifie aussi l’errata ». Ils affichent **En attente d’envoi** jusqu’à ce que l’agent les prenne en compte à son étape suivante. Vous pouvez modifier le brouillon pendant l’envoi d’un message ou l’attente d’une approbation. L’envoi redevient disponible après l’acceptation du message ou la décision. Le brouillon reste dans sa session quand vous changez de vue.

Pendant une réponse, vous pouvez préparer un brouillon avec un autre modèle, un autre niveau de raisonnement ou un autre rôle et l’envoyer aussitôt. VERA le met en attente et le lance comme tour suivant, avec ces réglages, à la fin du tour en cours ; vous pouvez le modifier jusque-là. **Annuler l’envoi** garde le brouillon sans l’envoyer. Il reste aussi non envoyé si vous arrêtez le tour, si vous changez le mode d’autorisation, en cas d’erreur ou si vous passez à une autre session avant la fin du tour. Avec les mêmes réglages, vous pouvez encore envoyer une instruction au tour actif.

**Arrêter** termine le tour en cours. Échap ouvre **Arrêter le tour en cours ?** et place le focus sur **Arrêter**. Appuyez sur Entrée pour arrêter le tour. Le travail déjà terminé, comme les modifications de fichiers appliquées, est conservé.

## Répondre à une question

Lorsque VERA pose une question, choisissez une réponse ou saisissez la vôtre, puis sélectionnez **Envoyer la réponse**. Appuyez sur Entrée pour envoyer une réponse saisie. Vous pouvez également écrire votre réponse dans la zone de message principale et l’envoyer de là. Les réponses acceptent jusqu’à 2 000 caractères et aucune image. Si votre brouillon dépasse la limite ou contient des images, il reste modifiable dans la zone de message. La carte indique la réponse recommandée. Sélectionnez **Annuler la question** pour poursuivre le tour avec une annulation, ou arrêtez le tour. Une question en attente s’ouvre depuis le menu d’activité du banc de travail.

Dans les réglages **Agent et chat** du banc de travail, l’option **Utiliser les réponses recommandées après un délai** est désactivée par défaut. Activez-la et choisissez un nombre entier de 1 à 1440 minutes. Lorsqu’une recommandation est valide, la carte affiche l’échéance et la conversation indique les réponses automatiques. Le délai continue en arrière-plan et pendant le rechargement de l’interface. Les opérations soumises à approbation la demandent séparément.

## Suivre les sessions déléguées

Lorsque VERA délègue une tâche, la session enfant apparaît en retrait sous sa session parente dans la liste des sessions, avec le résultat de son dernier tour délégué. Utilisez la flèche devant la session parente pour afficher ou masquer ses sessions enfants ; VERA mémorise ce choix pour le banc de travail. Tant qu’elles sont masquées, la ligne parente indique si l’une d’elles vous attend, a échoué ou s’exécute. Sélectionnez une session enfant pour ouvrir son onglet Chat et suivre la conversation ; si vous l’ouvrez depuis l’activité ou une notification, elle apparaît dans la liste. Pour revenir à la session parente, sélectionnez sa ligne au-dessus des sessions enfants. **Monter** et **Descendre** déplacent une session enfant parmi ses sœurs et une session parente avec ses enfants. Une session enfant dont la session parente est archivée ou absente des résultats est listée seule.

Pour arrêter une session enfant en cours, ouvrez-la et choisissez **Arrêter** près de la zone de saisie. La session parente peut continuer son travail. Si une approbation est demandée, utilisez la carte d’approbation de la session concernée. Quand vous rouvrez une session après avoir redémarré VERA, le lien et le résultat du tour délégué restent disponibles.

Quand il lance une session enfant, l’agent parent peut choisir son rôle selon la tâche, par exemple **Rédacteur technique** pour la documentation ; sinon la session enfant reprend le rôle du parent. **Rôle** dans la session enfant montre ce choix. L’agent parent peut envoyer d’autres instructions dans la même conversation enfant et choisir son modèle et son niveau de raisonnement pour les tours suivants. Le fil identifie ces messages comme **Instruction de l’agent parent**. Si la session enfant travaille déjà, une instruction admissible attend la prochaine requête au modèle. Utilisez la carte d’approbation de la session enfant lorsqu’une décision de l’utilisateur est requise. L’agent peut aussi choisir l’un de vos propres rôles, d’après sa description.

L’agent parent peut vérifier si une instruction est encore en attente et quel tour l’a reçue. Si vous arrêtez la session enfant avant la livraison, l’instruction peut être reçue au tour suivant. VERA demande aussi l’arrêt des programmes en arrière-plan de la session enfant, y compris ceux lancés lors de tours précédents.

Une nouvelle session enfant démarre avec le mode d’autorisation actuel de la session parente. L’enfant d’une session parente en mode Bypass démarre en Modification auto, sauf si vous activez **Autoriser l’accès complet pour les tâches déléguées** dans **Paramètres > Données et confidentialité** et confirmez. L’option est désactivée par défaut et concerne les prochains lancements dans tous les bancs de travail ; si vous la désactivez, les sessions existantes gardent leur mode. Après le lancement, choisissez séparément le mode de chaque session dans sa zone de saisie. Réduisez l’accès d’une session enfant dans son propre chat.

Dans une copie de travail partagée, attendez qu’une session enfant termine son travail et vérifiez sa livraison avant de lancer la suivante.

Une session déléguée en mode Bypass suit les mêmes règles qu’une session Bypass directe : les commandes shell, les programmes de plugins et les modifications de fichiers s’exécutent sans demander, y compris la publication à distance comme `git push`. Les programmes bloqués, la vérification de l’installation des plugins et les plugins d’essai gardent leurs propres approbations. En modes Demander et Modification auto, les commandes shell s’exécutent automatiquement seulement si elles correspondent à un préfixe enregistré par l’utilisateur dans le banc de travail ; les autres demandent votre approbation dans le chat de la session enfant.

## Niveaux de détail

**Niveau de détail** se règle par banc de travail dans **Modifier le banc** → **Agent et conversation** :

| Niveau | Ce que la conversation affiche |
|---|---|
| **Détaillé** | Chaque appel d’outil avec ses arguments et sa sortie, le raisonnement du modèle et, sous chacun de vos messages, sa date et son heure d’envoi et ses statistiques de jetons |
| **Normal** | Les appels d’outils de routine, regroupés dans une ligne dépliable **Opérations** |
| **Minimal** | Masque les appels de routine et affiche un indicateur pendant le travail de l’agent. Les appels en échec affichent uniquement **Erreur** ; sélectionnez cet indicateur pour voir la commande et les détails de l’erreur. |

Les approbations qui vous attendent, les erreurs et les cartes de téléchargement s’affichent à tous les niveaux ; les approbations automatiques ordinaires sont masquées en **Minimal** et regroupées en **Normal**. Les écritures sur un appareil et les opérations irréversibles des plugins restent visibles. Le niveau ne change que l’affichage ; la session enregistrée et ses exports sont toujours complets.

Les activités affichent une action courte, le fichier, la page ou la commande concernés et leur état. Dépliez-les pour lire le résultat ou la commande exacte et le dossier de travail. **Détails techniques** contient le nom de l’outil, la durée, les arguments d’origine et le résultat brut ; les grands extraits enregistrés restent chargeables en entier. Un code de sortie non nul apparaît comme une erreur et les exécutions en arrière-plan sont distinguées. Les niveaux de détail et les demandes d’approbation gardent leur comportement. Les mises à jour du plan affichent les étapes réelles et leur état au dépliage ; les détails techniques restent facultatifs et séparés.

## Raisonnement

Pour les modèles qui le prennent en charge, **Niveau de raisonnement** propose **Par défaut** et les niveaux déclarés par le modèle, par exemple **Minimal**, **Faible**, **Moyen**, **Élevé** ou **Maximal**. Avec un niveau plus élevé, le modèle réfléchit plus longtemps avant de répondre. Pour les modèles sans niveaux de raisonnement, la commande est masquée. Le nouveau niveau s’applique à l’envoi du prochain tour. Le texte du raisonnement lui-même ne s’affiche qu’au niveau **Détaillé**.

## Sessions longues et contexte

L’indicateur de contexte affiche la part du budget d’entrée utilisée, après déduction de la réserve de réponse et de la marge de sécurité. Lorsqu’une session devient trop longue pour le modèle, VERA résume l’historique ancien (**Résumé de l’historique…**). Pendant ce temps, l’indicateur tourne et garde le dernier pourcentage, mis à jour dès que la requête suivante est prête. La transcription complète reste enregistrée et visible. Une ligne dans la discussion marque chaque endroit où cela s’est produit.

Sélectionnez l’indicateur de contexte pour ouvrir **Utilisation et limites**. **Contexte du modèle** distingue le budget d’entrée de la fenêtre de contexte totale et signale les estimations. **Utilisation dans cette session** indique les jetons d’entrée et de sortie enregistrés pour cette conversation, même après un redémarrage. Une partie de l’utilisation peut ne pas avoir été signalée. Les statistiques du dernier tour sont affichées séparément. **Limites du fournisseur** indique la connexion active. Avec un abonnement ChatGPT, **Voir l’utilisation dans ChatGPT** ouvre la page de réglages dans le navigateur système.

Dans **Contexte du modèle**, **Résumé** affiche ces valeurs et **Répartition** découpe la dernière requête par catégorie : règles système, WORKBENCH.md, environnement, compétences, programmes, définitions des outils, messages de l’utilisateur et de l’assistant, réflexion, résultats d’outils (fichiers, recherche, web, shell et autres), résumé de l’historique et images. Les nombres de jetons sont des estimations dont la somme donne la taille de la requête. Sélectionnez **Règles système**, **WORKBENCH.md**, **Environnement**, **Compétences**, **Programmes** ou **Définitions des outils** pour lire le texte exact de cette requête et le copier, même quand VERA l’a refusée faute de place dans le contexte. VERA ne conserve ce texte que pendant son exécution ; après un redémarrage, il est de nouveau disponible à partir de la prochaine requête de la session.

Pour l’API OpenAI, VERA affiche les dernières limites de requêtes et de jetons observées pour le modèle actif, avec l’heure de l’observation. Pour une connexion MiniMax M Plan, il affiche la consommation et les heures de réinitialisation pour les périodes de cinq heures et d’une semaine.

Pour une connexion internationale MiniMax M Plan enregistrée, VERA interroge le fournisseur à l’ouverture de la boîte de dialogue. Le pourcentage utilisé et l’heure locale de réinitialisation des fenêtres de 5 heures et hebdomadaire s’affichent lorsque MiniMax les fournit. Une fenêtre sans limite est indiquée séparément. Si la consultation échoue, sélectionnez **Réessayer**. Ces quotas sont distincts des jetons enregistrés pour la session et ne s’appliquent pas à MiniMax API avec paiement à l’usage.

Pour les connexions par clé API OpenAI, **Dernière limite de débit API observée** affiche les valeurs signalées pour le modèle sélectionné dans une réponse à une requête existante. Sont affichés le moment de l’observation, les nombres et les heures de réinitialisation disponibles pour les requêtes, les jetons et, séparément, les jetons du projet. À l’heure de réinitialisation, le groupe est marqué comme expiré. VERA n’estime pas un nouveau nombre restant. Sans en-tête exploitable, les limites sont indisponibles. Il ne s’agit ni de l’utilisation mensuelle, ni des dépenses, ni du solde de crédit, ni du quota de l’abonnement ChatGPT. Pour les autres connexions, les limites du fournisseur sont indisponibles.

Si le dernier tour échoue à cause d’une erreur temporaire du fournisseur, sélectionnez **Réessayer** pour renvoyer son message. En cas de dépassement du contexte, utilisez **Compacter maintenant** si le bouton est proposé. Si le premier message d’une session est refusé, le chat indique combien de jetons VERA demande et combien le modèle laisse pour l’entrée ; définissez une fenêtre de contexte plus grande pour le modèle dans **Fournisseurs**. Quand une réponse s’arrête à la limite de sortie du modèle, le chat indique qu’elle est incomplète ; augmentez la **Sortie maximale** du modèle dans **Fournisseurs** ou sélectionnez **Continuer** pour lancer un nouveau tour. **Continuer** apparaît aussi après la limite d’appels d’outils. Si le modèle termine un tour sans aucune réponse, le chat le signale ; sélectionnez **Réessayer** ou vérifiez les réglages du modèle.

Si le fournisseur refuse la requête à cause de sa taille, choisissez **Modifier les images et réessayer**. Décochez les pièces jointes à retirer et choisissez **Renvoyer le message**. Les pièces jointes initiales restent visibles dans la conversation.

**Rechercher dans la conversation** effectue une recherche dans la session en cours. Appuyez sur Entrée pour le résultat suivant et Maj+Entrée pour le précédent. Envoyez un message ou sélectionnez **Aller au dernier message** pour revenir à la fin. La bande de repères au bord gauche de la conversation comporte un repère par message que vous avez envoyé ; survolez un repère pour avoir un aperçu du message et sélectionnez-le pour y accéder.

## Archiver, supprimer et exporter

- **Archiver** déplace une session terminée dans **Sessions archivées** ; **Restaurer** la fait revenir. Rien n’est perdu.
- **Supprimer** supprime la session et ses artefacts après confirmation. Les fichiers téléchargés par l’agent restent dans le banc de travail.
- **Exporter en Markdown** écrit une transcription lisible avec les résumés des outils, les citations et les modifications appliquées ; **Exporter en JSON** écrit l’enregistrement complet des événements. Les deux ouvrent une boîte de dialogue d’enregistrement et fonctionnent aussi dans les bancs de travail en lecture seule.

Les signets enregistrés restent dans les exports JSON ; Markdown indique les messages utilisateur marqués. Les signets appartiennent à la session et ne sont pas envoyés à l’agent.

## Le panneau droit

Utilisez **Afficher/masquer le panneau droit** pour voir les onglets de la session ouverte. **Modifications et artefacts** présente les changements de fichiers de la session et les résultats texte enregistrés. Pour les artefacts, utilisez **Exporter** ou **Afficher dans le dossier**. Les **Fichiers téléchargés** du banc de travail apparaissent sous les artefacts. **Plan** affiche la liste des tâches de l’agent. Consultez [Onglets du panneau droit](workbenches.md) pour connaître les onglets activés par défaut et savoir comment activer les autres.

Sélectionnez une modification dans **Modifications** pour ouvrir son diff dans un onglet à côté du Chat.

Demandez à l’agent de trouver et de réutiliser un artefact texte enregistré dans la même session,
même après l’avoir rouverte. Pour choisir un artefact précis, donnez sa référence exacte `artifact:...`.

**Modifications** regroupe les opérations enregistrées par tour lorsque l’appel d’outil peut être relié à un tour enregistré. Les autres figurent sous **Non attribuées**. Chaque opération conserve son patch, même si une opération ultérieure l’annule. Il s’agit d’un historique des opérations, pas d’un diff net ni d’un instantané du tour.

## Onglets ouverts

Dans **Paramètres > Apparence et langue**, choisissez **Onglets séparés** ou **Onglet d’aperçu** sous **Ouverture des onglets**. Chaque banc peut utiliser le réglage de l’application ou choisir son mode dans **Modifier le banc > Interface**. Dans **Fichiers**, **Ouvrir** suit le mode actif du banc. Dans le menu contextuel d’un fichier, choisissez **Ouvrir en aperçu** en mode Onglets séparés ou **Ouvrir dans un onglet séparé** en mode Onglet d’aperçu. Le prochain aperçu remplace celui à côté du Chat. Épinglez l’onglet d’aperçu pour garder le fichier ouvert. L’aperçu reste disponible tant que VERA est ouvert. Les onglets séparés et épinglés peuvent être restaurés au redémarrage.

Choisissez **Rouvrir le dernier onglet fermé** à côté du chat pour retrouver un document ou une comparaison de la session en cours. Faites un clic droit et choisissez **Épingler l’onglet** pour le garder près du chat lors d’une fermeture groupée. Choisissez **Rechercher dans les onglets ouverts** pour filtrer par titre ou chemin, puis sélectionnez un résultat avec la souris ou avec les flèches et Entrée.

Choisissez **Afficher à côté du chat** dans le menu d’un onglet ouvert. Le chat reste visible à gauche, avec l’onglet à droite. Sélectionnez un autre onglet pour changer le volet droit. Faites glisser le séparateur ou utilisez les flèches. **Quitter la vue côte à côte** rétablit un seul volet et conserve les onglets. Dans une fenêtre étroite, utilisez la barre d’onglets.

## Commenter et réviser le plan

Choisissez **Ouvrir le plan** dans le chat pour voir ses étapes. Répondez à une demande de décision dans la carte de question. Si vous êtes dans une autre session, la notification ou l’entrée dans **Activité** ouvre la session et l’onglet **Plan**.

Dans **Plan**, choisissez **Ajouter un commentaire** pour une étape entière ou sélectionnez d’abord du texte dans une seule étape pour citer ce fragment. Au clavier, sélectionnez avec Shift et les flèches dans **Texte de l’étape**, puis choisissez **Utiliser le texte sélectionné** ; **Étape entière** efface le fragment. Une étape vide accepte uniquement un commentaire sur l’étape entière. Saisissez plusieurs lignes, par exemple « Vérifier la tension avant la programmation », puis **Enregistrer le brouillon**. L’enregistrement n’envoie aucun message et ne démarre pas l’agent. Annuler ou Échap abandonne les modifications non enregistrées et ramène le focus sur Plan.

Le nombre de brouillons et de commentaires envoyés ouvre les commentaires de cette étape précise. **Modifier le commentaire** change seulement le texte ; **Supprimer le commentaire** retire un brouillon. Tout remplacement du plan invalide les associations précédentes, même si le texte reste identique. **À réassocier** conserve ces brouillons lisibles : choisissez **Réassocier**, une étape actuelle numérotée, explicitement son texte entier ou un fragment, puis **Enregistrer l’association**. Les brouillons enregistrés survivent à la fermeture et au changement de session.

**Réviser le plan** envoie tout le plan actuel et tous les brouillons valides en une demande dans la même discussion. L’agent peut modifier le plan structuré ou demander des précisions, mais pas exécuter les étapes, modifier les fichiers du projet, lancer des programmes ou commandes, ni accorder des autorisations pendant cette révision. L’envoi de messages ordinaires est désactivé jusqu’à la fin ; **Arrêter** termine seulement la révision, pas les programmes indépendants en arrière-plan. Le mode d’autorisation en lecture seule permet de réviser le plan ; les sessions archivées et les bancs en lecture seule permettent uniquement la consultation.

**Révisions précédentes** conserve les commentaires envoyés, les citations et les résultats, même après effacement du plan. En cas d’échec d’envoi, les brouillons restent disponibles. **Réessayer la révision** confirme un accusé de réception inconnu avec la demande originale, sans créer une seconde révision. Après une révision acceptée mais échouée, arrêtée ou limitée par le contexte, **Restaurer les commentaires** prépare les brouillons manquants sans écraser les brouillons modifiés ni l’historique. Réessayer depuis la discussion fait de même. Réassociez les brouillons obsolètes et choisissez explicitement **Réviser le plan** ; la restauration n’envoie jamais de demande automatiquement. Les limites de contexte existantes s’appliquent toujours.

Un changement de modèle actualise l’affichage. L’éditeur ouvert conserve le commentaire non enregistré, mais masque l’ancienne citation ; sélectionnez explicitement une cible actuelle avant d’enregistrer un nouveau commentaire ou une nouvelle association.

## Signets

Survolez un de vos messages ou utilisez Tab pour atteindre son icône de signet. **Ajouter un signet** le marque ; l’icône remplie propose **Retirer le signet**. L’aperçu dans la barre affiche la première ligne du message et le début de la réponse de l’agent, avec la même action de signet. La modification apparaît immédiatement ; un échec d’enregistrement rétablit l’état précédent et affiche une erreur. Les sessions archivées et les bancs en lecture seule permettent seulement la consultation.

Les repères avec signet sont pleins, dans la couleur principale et un peu plus longs. Un groupe est marqué dès qu’un de ses messages a un signet. Utilisez **Signet suivant** (**Ctrl+Alt+N**) ou **Signet précédent** (**Ctrl+Alt+P**) pour passer entre les messages marqués ; la navigation s’arrête au premier ou au dernier signet. Modifiez les touches dans **Paramètres → Raccourcis clavier**.

L’onglet **Signets** du panneau droit liste dans l’ordre les signets de cette conversation, chacun avec le début de votre message et de la réponse. Activez-le dans **Modifier le banc > Interface > Onglets du panneau droit**. Saisissez du texte dans **Filtrer les signets** pour chercher dans le message ou la réponse ; le compteur affiche alors les résultats sur le total. Sélectionnez une ligne ou appuyez sur Entrée pour aller au message dans Chat ; les flèches passent d’une ligne à l’autre. Cochez des lignes (ou **Tout sélectionner** pour les lignes filtrées) et choisissez **Retirer la sélection**, ou retirez une ligne avec son icône de corbeille. **Tout effacer** retire, après confirmation, tous les signets de la conversation, quel que soit le filtre. Retirer un signet ne supprime jamais de message ; en cas d’échec, rien ne change et une erreur s’affiche. Les sessions archivées et les bancs en lecture seule permettent seulement de filtrer et de naviguer.

## Commandes shell

Utilisez des options non interactives : l’entrée standard de l’agent est fermée. Les commandes au premier plan renvoient le code de sortie, au plus 12 000 caractères (le début et la fin d’une sortie plus longue) et le journal complet dans `.vera/runs`. Les commandes en arrière-plan renvoient un identifiant ; l’agent lit `program_output`, utilise `until` pour un message de disponibilité et les arrête avec `program_stop`. Elles continuent après l’appel et s’arrêtent avec la session, l’application ou le mode Contournement qui les a lancées. Le processus hérite de l’environnement utilisateur sans les clés des fournisseurs VERA ni les valeurs des identifiants stockés. Les commandes sont limitées à 4 096 caractères.

Les accords de commande et les préfixes enregistrés sont décrits dans [Autorisations](permissions.md) ; les dossiers hors du banc dans [Bancs de travail](workbenches.md).

## Commandes dans Exécutions

Ouvrez **Exécutions** dans le panneau droit pour voir la commande exacte, le dossier, la sortie en direct, le code de sortie et la durée. **Arrêter** termine tout l’arbre des processus ; l’agent voit cet arrêt à sa prochaine lecture de sortie. Pour les exécutions terminées, **Ouvrir le journal** affiche le journal conservé dans le lecteur de texte, y compris la sortie antérieure à la fin affichée ; pour un journal de plus de 8 MiB, les 8 derniers MiB sont affichés. La session courante est sélectionnée par défaut ; **Toutes les sessions** affiche les autres exécutions. Les programmes des plugins gardent leurs noms déclarés.

## Terminal utilisateur

Ouvrez **Terminal** à droite ou appuyez sur **Ctrl+Shift+T**. Le shell interactif démarre dans le dossier du banc selon Paramètres → Commandes. **Nouveau terminal** crée des onglets ; **Fermer le terminal** les termine. Redimensionnez le panneau pour réorganiser la sortie. Les programmes interactifs acceptent votre saisie. L’arrêt d’une session d’agent laisse les terminaux ouverts ; fermer ou remplacer le banc, ou quitter VERA, les ferme. Le support natif est inclus.

Les réponses et blocs de code ont des actions de copie séparées. L’exécution est disponible pour les blocs complets explicitement marqués PowerShell ou Bash, de 1 à 16 384 caractères et sans caractères de contrôle du terminal. Exécuter utilise le terminal sélectionné si son shell correspond au bloc et que son invite est vide. Sinon, vous pouvez choisir un autre terminal prêt. Si aucun ne l’est, VERA ouvre un terminal vierge sans profil shell. La saisie en cours et les programmes interactifs restent intacts. **Nouveau terminal** conserve le démarrage habituel du shell configuré. Annuler ou Échap ramène le focus clavier sur Exécuter.

Chaque terminal démarre en privé. Pour autoriser l’agent à en lire un, voir [Autorisations](permissions.md).

## Agent, artefacts et exports

Les résultats d’outils envoyés au fournisseur, les réponses en direct, la recherche dans les sessions, les artefacts enregistrés et les exports JSON/Markdown des sessions contiennent le texte tel qu’il a été lu ou enregistré. Les erreurs du fournisseur, les tests de connexion et le journal local montrent les identifiants stockés tels quels ; seul un export de diagnostic les remplace. La lecture d’un terminal exige toujours l’accord propre à ce terminal.
