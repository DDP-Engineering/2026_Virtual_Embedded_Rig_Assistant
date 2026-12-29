# Tâches planifiées

Une tâche planifiée est un prompt que VERA envoie d’elle-même, aux heures que vous choisissez, dans le banc de travail que vous choisissez. Servez-vous-en par exemple pour compiler chaque nuit ou résumer les derniers journaux chaque vendredi. Ouvrez la page avec **Tâches planifiées** dans la barre latérale.

## Créer une tâche

Sélectionnez **Nouvelle tâche**, remplissez les champs, puis sélectionnez **Enregistrer**. Rien ne change avant l’enregistrement.

| Champ | Rôle |
|---|---|
| **Nom** | Nomme la tâche et les sessions de ses exécutions |
| **Banc de travail** | L’endroit où la tâche s’exécute. Il n’a pas besoin d’être ouvert |
| **Prompt** | Ce que l’agent reçoit, comme si vous l’aviez saisi dans une nouvelle session |
| **Quand** | Les heures de la tâche, voir plus bas |
| **Rôle**, **Modèle**, **Niveau de raisonnement** | Gardez la valeur du banc, ou choisissez-en une autre pour cette tâche |
| **Mode d’autorisation** | Ce que la tâche peut faire sans demander, voir plus bas |
| **Rattraper une heure manquée au retour de VERA** | Ce qui arrive à une heure où VERA ne fonctionnait pas |

L’interrupteur de la liste active ou désactive une tâche. **Exécuter maintenant** la lance tout de suite, même désactivée. **Supprimer** retire la tâche et son historique ; les sessions de ses exécutions sont conservées. Vous pouvez avoir jusqu’à 50 tâches.

## Choisir les heures

| Type | Exemple | Remarques |
|---|---|---|
| **Une fois** | 24 décembre, 09:00 | La tâche se désactive d’elle-même au démarrage |
| **Toutes les** | Toutes les 2 heures | De 15 minutes à 24 heures, à partir du moment où vous enregistrez l’intervalle |
| **Certains jours** | Du lundi au vendredi à 02:00 | Au moins un jour de la semaine |

Les heures sont les heures locales de votre ordinateur. Lors du changement d’heure, une heure qui n’existe pas ce jour-là est avancée de la durée du changement, et une heure qui se répète ne compte qu’une fois.

## VERA doit fonctionner

VERA ne lance les tâches que lorsqu’elle fonctionne et que l’ordinateur est actif. Sa fenêtre peut être réduite ou cachée dans la zone de notification.

- Activez **Réduire dans la zone de notification à la fermeture** dans **Paramètres** → **Données et confidentialité**. Sans cette option, fermer la fenêtre arrête VERA, et la page l’indique.
- Activez **Garder cet ordinateur actif** sur la même page si des tâches s’exécutent la nuit.
- Activez **Démarrer VERA à l’ouverture de session** sur la même page si des tâches doivent aussi s’exécuter après un redémarrage de l’ordinateur. VERA démarre alors dans la zone de notification, sans sa fenêtre, quand vous ouvrez une session.

Une heure est manquée lorsque VERA n’a pas pu lancer la tâche dans les 10 minutes. Avec **Rattraper une heure manquée au retour de VERA**, la tâche s’exécute alors une seule fois, quel que soit le nombre d’heures manquées. Sans cette option, elle attend l’heure suivante et l’historique affiche **Ignorée**.

Si une heure arrive alors que l’exécution précédente de la même tâche est encore en cours, cette heure est ignorée. Si la limite de tours simultanés est atteinte, la tâche attend la fin d’un tour.

## Approbations

Une tâche travaille dans le mode d’autorisation que vous avez choisi pour elle, et il se peut que personne ne soit là pour répondre. Une exécution qui a besoin d’une approbation l’attend, avec la même notification que toute autre session. Son résultat indique alors **Approbation requise** au lieu de **En cours**, ou **Réponse requise** si elle a posé une question. Pendant cette attente, la tâche ne s’exécute pas de nouveau.

Pour qu’une tâche se termine seule :

- Choisissez **Modification auto** et autorisez les commandes dont elle a besoin. Quand l’agent demande une commande dans ce banc, sélectionnez **Toujours autoriser**. La liste se trouve dans **Modifier le banc** → **Agent et conversation** → **Commandes autorisées**. Certaines commandes demandent toujours une approbation, par exemple les suppressions récursives et les push forcés.
- Choisissez **Lecture seule** pour une tâche qui se limite à lire et à rendre compte.
- Choisissez **Contournement** seulement si vous acceptez que toute commande s’exécute sans demander. VERA vous demande de confirmer ce choix.

Voir [Autorisations](permissions.md) pour ce que permet chaque mode.

## Résultats

La liste affiche la prochaine exécution et le résultat de la dernière. **Modifier** affiche aussi les 20 dernières exécutions. Sélectionnez un résultat pour ouvrir sa session, où vous pouvez lire la réponse et poursuivre la conversation.

| Résultat | Signification |
|---|---|
| **Terminée** | L’agent a terminé sa réponse |
| **Limite atteinte** | L’exécution s’est arrêtée à l’une des limites d’un tour, voir [Paramètres avancés](advanced-settings.md) |
| **Échouée** | L’exécution s’est terminée avec l’erreur affichée, par exemple parce que le dossier du banc a été déplacé. VERA vous avertit aussi, selon le réglage **Fin d’un tour** des [Paramètres](settings.md) |
| **Arrêtée** | Vous avez arrêté l’exécution ou fermé VERA pendant celle-ci |
| **Interrompue** | VERA s’est fermée de façon inattendue pendant l’exécution |
| **Ignorée** | L’heure est passée sans exécution |

Chaque exécution a sa propre session. Après une exécution terminée, VERA archive les sessions des exécutions terminées plus anciennes et garde les dix plus récentes. Une session dans laquelle vous avez écrit un message n’est jamais archivée.
