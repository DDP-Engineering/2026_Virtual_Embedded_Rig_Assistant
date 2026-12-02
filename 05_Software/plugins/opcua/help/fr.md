# Client OPC UA

Le client OPC UA permet à l’agent de travailler avec un automate, un serveur SCADA ou un softPLC via OPC UA. Il liste les points d’accès et les certificats du serveur, parcourt les nœuds sous les racines qu’un profil déclare, lit des variables avec leur type, leur statut et leurs horodatages, enregistre leurs changements dans le temps dans un CSV avec statistiques, écrit une variable inscriptible dans ses limites avec une relecture, et appelle une méthode déclarée. Les résultats vont dans `electrical-automation-results/<run-id>/` du banc de travail.

## Ce qu’il faut

- **opcua-tool** : un script installé par **Installer les dépendances** sur la page du plugin.
- `lab/resources.json` dans le banc de travail (paramètre `lab-resources`) : une entrée `opcua-server` avec l’alias et le point d’accès `opc.tcp://`. La section **Configuration** de la page du plugin indique si le fichier est valide.
- Un profil dans le banc de travail qui déclare l’URI d’application du serveur, la politique et le mode de sécurité, le certificat de serveur épinglé et les fichiers du certificat et de la clé du client, ainsi que les variables et les méthodes par URI d’espace de noms, avec types, unités, limites et effets physiques. Un exemple est fourni avec le plugin.

## Utilisation

- « Liste les points d’accès de skid et montre-moi les empreintes des certificats. » (skill `opcua-servers`)
- « Écris un profil OPC UA pour le skid de pompes à partir de la liste de variables dans docs/skid-tags.xlsx. » (skill `opcua-profiles`)
- « Parcours l’objet pompe sur skid. »
- « Lis la vitesse et l’état de marche de la pompe 1. »
- « Enregistre le niveau du réservoir chaque seconde pendant deux minutes. »
- « Règle la vitesse de la pompe à 25 Hz et confirme-la. »

## Risque et approbations

- Sûr, s’exécute sans demander : décrire le backend et un profil, et le nettoyage par VERA.
- Lecture d’équipement : lister les points d’accès, parcourir, lire et surveiller (rien n’est écrit).
- Écriture d’équipement : écrire une variable et appeler une méthode. Une variable ou une méthode ayant un effet physique déclaré (elle démarre un moteur, ouvre une vanne) n’est utilisée qu’après que l’agent vous a indiqué cet effet.

Dans les modes Demander et Édition automatique, VERA demande avant chaque commande de lecture ou d’écriture d’équipement.

## Limites

- Windows x64 et Linux x64. Vérifié uniquement avec un serveur de test local ; pas encore avec un serveur réel.
- Identité anonyme uniquement ; la connexion par nom d’utilisateur ou certificat d’utilisateur n’est pas encore prise en charge. La clé du client est un fichier du banc de travail : gardez-la hors du contrôle de version.
- Un nouveau certificat de serveur n’est jamais accepté de lui-même, et un point d’accès sécurisé absent n’est jamais remplacé par un plus faible.
- Une écriture ou un appel de méthode est envoyé une seule fois : si sa réponse est perdue, il a peut-être été appliqué et n’est pas répété. Une surveillance dure au plus 3500 s.
- Référence : https://reference.opcfoundation.org/
