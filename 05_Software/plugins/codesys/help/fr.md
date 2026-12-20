# Ingénierie CODESYS et runtime de laboratoire

Le plugin CODESYS travaille avec votre propre CODESYS Development System 3.5 (SP19 ou plus récent) sous Windows. Il inspecte, importe, exporte et compile un projet, et peut télécharger, démarrer et arrêter l’application sur un automate logiciel CODESYS Control de votre laboratoire. CODESYS s’exécute sans fenêtre et uniquement avec le script d’adaptation fixe du plugin ; l’agent n’écrit jamais de script pour lui. Les résultats sont placés dans `electrical-automation-results/<run-id>/` dans le workbench.

## Prérequis

- **codesys-tool** : un script installé par **Install dependencies** sur la page du plugin.
- CODESYS Development System 3.5 SP19 ou plus récent, installé depuis la distribution standard sous Program Files. Démarrez-le une fois vous-même après l’installation pour qu’il termine sa propre installation.
- Si plusieurs versions ou profils CODESYS sont installés : `codesys/environment.json` dans le workbench, indiquant la version et le profil à utiliser.
- Pour download, start et stop : un automate logiciel CODESYS Control déclaré dans `lab/resources.json` (type `codesys-runtime`) avec sa passerelle, son hôte, son port et le nom de l’équipement, et son utilisateur d’équipement enregistré sous Utilisateurs d’équipement CODESYS dans la Configuration de ce plugin.

## Utilisation

- « Quel CODESYS ai-je, et quel profil vas-tu utiliser ? »
- « Inspecte pump-station.project et dis-moi quelles descriptions d’équipement manquent. »
- « Importe le fichier PLCopen de la dernière conception d’automate dans une copie du projet et compile-la. »
- « Montre-moi les avertissements de compilation avec leurs objets et lignes. »
- « Télécharge cette compilation sur l’automate logiciel du laboratoire. » Puis, séparément : « Démarre-le. » et plus tard « Arrête-le. »

## Risque et approbations

- Discover, inspect, import, export et build sont sûrs : CODESYS ouvre une copie de votre projet dans un nouveau dossier d’exécution, votre fichier de projet n’est donc jamais modifié, et aucun automate n’est contacté. Une compilation ne télécharge jamais.
- Login lit l’automate logiciel. Download, start et stop le modifient ; chacun demande sa propre approbation, et l’automate logiciel est réservé pour l’appel.
- Download n’accepte qu’une compilation réussie dont les fichiers sont inchangés, vers un runtime qui rapporte le nom d’équipement déclaré. Start exige que le runtime contienne exactement cette application.
- Test exécute un plan plc-testing sur un automate logiciel que vous avez déclaré pour les tests (sans E/S terrain) : il réinitialise et démarre l’application à chaque scénario et n’écrit que des entrées et des commandes logicielles, jamais forcées. Il demande sa propre approbation.
- L’arrêt termine CODESYS et tout ce qu’il a démarré. Rien n’est relancé ; après un download, start ou stop interrompu, l’état du runtime est inconnu jusqu’au prochain login.

## Limites

- Windows uniquement, distribution standard de CODESYS uniquement ; les éditions OEM ne sont pas recherchées.
- Uniquement des automates logiciels de laboratoire (CODESYS Control Win ou Control for Linux SL).
- Les objets importés sont ajoutés à l’application ; un objet dont le nom existe déjà est refusé sauf si vous demandez le remplacement. Adopter la copie importée comme projet est votre étape.
- Une compilation n’est ni un test ni une validation de sécurité.
- Avant le premier appel au runtime, connectez-vous une fois vous-même au runtime dans CODESYS (ajoutez la passerelle, faites confiance au certificat, créez l’utilisateur d’équipement), puis enregistrez cet utilisateur dans la Configuration de ce plugin. Un appel au runtime le reçoit sur son entrée, et l’agent peut le lire avec `credential_get` quand une tâche en a besoin. VERA ne crée jamais de passerelle ni d’utilisateur.
