# Recherche et sélection de composants

Ce plugin aide l’agent à choisir des composants électroniques sur des preuves. L’agent cherche dans les catalogues des distributeurs que vous activez (Mouser, DigiKey, TME, Farnell, Rutronik), avec les prix à votre quantité, le stock, le cycle de vie et les alternatives DigiKey, confirme les valeurs critiques dans la datasheet du fabricant avec la page et les conditions de test, et compare les candidats d’abord aux contraintes impératives, ensuite aux préférences. Il écrit une comparaison, un plan d’achat et une proposition de nomenclature (BOM) avec alternatives dans un nouveau dossier sous `electronics-results/`. Rien n’est commandé, et aucun schéma ni aucune BOM de projet n’est modifié.

## Prérequis

- **parts-compare**, un script Python du plugin, que VERA installe lui-même avec **Installer les dépendances**. Il compare hors ligne.
- Les **identifiants des distributeurs** (`supplier-keys`) : l’identifiant d’API de chaque distributeur dans lequel vous voulez chercher, avec la région qu’utilisent les recherches. Définissez-les dans la section **Configuration** de la page du plugin : Mouser (clé d’API), DigiKey (ID client et secret client), TME (jeton d’API et secret d’application), Farnell (clé d’API et boutique) et Rutronik (clé d’API fournie par votre contact Rutronik). Les identifiants restent dans le magasin d’identifiants de VERA sur votre ordinateur et ne sont envoyés qu’à leur distributeur ; les réponses des distributeurs parviennent à l’agent telles qu’elles ont été envoyées.
- L’**Accès web** activé dans **Paramètres**, et le plugin activé pour le banc de travail. La recherche n’est proposée que si les deux sont actifs et qu’au moins un distributeur est activé.
- Aucun matériel et aucun autre plugin.

## Utilisation

L’agent utilise la compétence `component-selection` pour la démarche et `component-families` pour les contrôles propres à chaque famille de composants (MOSFET, régulateurs, amplificateurs opérationnels, résistances, condensateurs, diodes, inductances). Il convient avec vous des contraintes impératives et des préférences avant de chercher. Les informations manquantes prennent une valeur par défaut que la comparaison liste sous **Hypothèses**, pour que le travail ne s’arrête pas.

- « Trouvez un MOSFET canal N en SOT-23 qui commute 5 A sous 24 V avec une commande de grille en 3,3 V, en stock pour 500 pièces. »
- « Recherchez BSS806NE chez les distributeurs activés et montrez les offres pour 1000 pièces. »
- « Comparez ces trois LDO pour 3,3 V à 300 mA à partir de 5 V, du moins cher au plus cher, pour 500 pièces en EUR. »
- « Ce MLCC fait-il toujours 10 µF sous une polarisation DC de 12 V ? Vérifiez la datasheet. »
- « Proposez un remplaçant direct pour le régulateur de la carte, et listez les alternatives DigiKey. »
- « Lisez ma BOM KiCad pour 20 cartes avec 5 % de pertes et approvisionnez chaque ligne. »

La comparaison classe les pièces non recommandées pour les nouvelles conceptions, en fin de vie ou obsolètes après les pièces actives et nomme les risques : cycle de vie, stock inférieur à la quantité, un seul distributeur, délai de livraison. Le plan d’achat commande un palier de prix supérieur quand il coûte moins au total, et répartit une commande entre distributeurs quand aucun n’a seul le stock. `bom.csv` est en UTF-8 et utilise le séparateur de liste que vos paramètres régionaux Windows donnent à Excel (un point-virgule avec une virgule décimale dans de nombreux paramètres européens).

## Risques et approbations

La comparaison des candidats, l’ébauche d’une requête et la lecture ou la fusion de fichiers BOM sont classées **Sûr** : elles s’exécutent hors ligne sur votre ordinateur, n’ouvrent aucune connexion réseau, n’écrasent jamais rien et s’exécutent sans demander. Une recherche chez les distributeurs n’envoie que le texte recherché ou la référence, le fabricant et le souhait de stock aux distributeurs que vous avez activés.

## Limites

- Windows x64 et Linux x64.
- Chaque recherche se fait en direct et VERA n’enregistre aucun résultat de distributeur. Les offres sont un instantané, hors taxes et frais de port.
- Les paramètres des distributeurs restent non confirmés tant qu’ils n’ont pas été vérifiés dans la datasheet. Les valeurs lues sur des courbes ou des pages numérisées doivent être confirmées par vous.
- Les alternatives et le filtre de stock de DigiKey, ainsi que les devises des boutiques Farnell, suivent la documentation publiée par les distributeurs et n’ont pas été vérifiés sur les services en direct.
- Données TME : powered by TME.eu Data ; aucune garantie quant à l’exactitude des données.
