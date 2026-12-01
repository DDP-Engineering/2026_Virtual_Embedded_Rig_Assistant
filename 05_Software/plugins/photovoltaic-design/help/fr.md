# Production photovoltaïque (pvlib)

Ce plugin permet à l’agent d’estimer l’énergie qu’un système PV produit sur un site : il contrôle les données météo, simule heure par heure avec pvlib la puissance de chaque champ de modules et de chaque onduleur, montre l’énergie perdue par écrêtage de l’onduleur, vérifie les tensions et courants des chaînes par rapport aux limites de la fiche technique de l’onduleur et compare la production aux charges de votre modèle électrique. Les résultats vont dans `electrical-automation-results/`, à côté des autres résultats électriques, et deviennent obsolètes lorsque les charges, le projet ou le fichier météo changent.

## Ce qu’il lui faut

- **pv-design**, un script Python avec pvlib que VERA installe lui-même avec **Installer les dépendances**.
- **Un fichier météo** dans le workbench : un fichier EPW, un fichier PVGIS TMY JSON ou un CSV avec `time,ghi,dni,dhi,temp_air[,wind_speed]` dont les instants portent un décalage UTC. Le plugin ne télécharge rien ; téléchargez-le vous-même (par exemple depuis PVGIS) ou laissez l’agent le télécharger avec votre accord.
- **Un fichier de projet PV** (`vera-pv-project`) : le site, le fichier météo, les valeurs des modules et onduleurs tirées de leurs fiches techniques avec leur source, les champs de modules, les pertes et, pour le rapprochement des charges, les charges du modèle électrique avec un profil journalier.

## Comment l’utiliser

L’agent utilise la compétence `pv-yield`.

- « Contrôle le fichier météo de pv/roof.json. »
- « Simule la production du toit et dis-moi combien est écrêté. »
- « Compare 2 chaînes de 9 modules avec 1 chaîne de 18. »
- « Quelle part de la charge du bureau le toit peut-il couvrir ? »

## Risque et approbations

- **Sûr** (s’exécute sans demander) : toutes les opérations. Le plugin lit des fichiers du workbench et écrit un nouveau dossier de résultats ; il ne modifie jamais le projet, le fichier météo ni le modèle électrique et ne commande aucun onduleur.

## Limites

Les chiffres sont des estimations préliminaires pour un scénario météo, pas une garantie de production. L’ombrage n’entre que comme pourcentage de pertes ; une valeur de fiche technique manquante laisse son contrôle « non évalué ». L’autorisation de raccordement au réseau reste hors du plugin.
