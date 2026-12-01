# Modbus (RTU et TCP)

Modbus permet à l’agent de lire et d’écrire un automate, un variateur, un compteur d’énergie ou un capteur en Modbus TCP ou Modbus RTU. Il identifie l’équipement, lit les points qu’un profil déclare, les enregistre dans le temps dans un CSV avec statistiques, compare deux exécutions dans des tolérances, et écrit un point inscriptible dans ses limites, avec relecture. Les résultats vont dans `electrical-automation-results/<run-id>/` dans le workbench.

## Ce qu’il faut

- **modbus-tool** : un script installé par **Installer les dépendances** sur la page du plugin.
- `lab/resources.json` dans le workbench (paramètre `lab-resources`) : une entrée `modbus-device` avec l’alias, le transport (`tcp` avec hôte et port, ou `rtu` avec port série, débit, parité et bits d’arrêt) et l’unité ; une identité attendue (fabricant, produit, révision) est facultative et recommandée. La section **Configuration** de la page du plugin indique si le fichier est valide.
- Un profil dans le workbench qui nomme les points de l’équipement : table, adresse avec la base d’adressage de la documentation, type, ordre des octets et des mots, échelle, unité et, pour les points inscriptibles, leurs limites et leur effet physique. Un exemple est livré avec le plugin.

## Utilisation

- « Identifie l’équipement vfd. » (skill `modbus-devices`)
- « Écris un profil Modbus pour ce variateur à partir de la table des registres de docs/vfd-manual.pdf. » (skill `modbus-profiles`)
- « Lis la fréquence et le courant de sortie de vfd. »
- « Enregistre la puissance de sortie toutes les 500 ms pendant une minute. »
- « Compare cet enregistrement avec celui d’hier. »
- « Règle la consigne de vitesse à 25 Hz et confirme-la. »

## Risques et approbations

- Sûr, s’exécute sans demander : décrire le moteur et un profil, comparer deux exécutions, et le nettoyage de VERA.
- Lecture de l’équipement : identifier l’équipement, lire et enregistrer des points (requêtes de lecture uniquement).
- Écriture sur l’équipement : écrire un point, et lire des registres qui s’effacent à la lecture. Un point ayant un effet physique déclaré (il démarre un moteur, ouvre une vanne) n’est écrit qu’après que l’agent vous a indiqué cet effet.

Dans les modes Demander et Édition automatique, VERA demande avant chaque commande de lecture ou d’écriture sur l’équipement.

## Limites

- Windows x64 et Linux x64. Vérifié uniquement avec un équipement simulé ; pas encore avec un équipement réel.
- Codes de fonction 1, 2, 3, 4, 5, 6, 16 et 43/14 uniquement ; pas de diffusion, pas de balayage d’adresses ou d’unités, pas de trames brutes. Modbus ASCII, UDP et TLS ne sont pas pris en charge.
- Une écriture est envoyée une seule fois : si sa réponse est perdue, elle a peut-être été appliquée et n’est pas répétée. Un enregistrement dure au plus 3500 s et 10000 cycles.
- Référence : https://pymodbus.readthedocs.io/en/v3.16.2/
