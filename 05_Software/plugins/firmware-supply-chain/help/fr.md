# SBOM et vulnérabilités du firmware

Ce plugin permet à l’agent de lister les logiciels tiers utilisés par votre projet firmware, sous forme de nomenclature
logicielle (SBOM) aux formats CycloneDX et SPDX, et de la vérifier hors ligne contre une base de vulnérabilités
connues. Il lit les fichiers lock et les manifestes (Conan, vcpkg, Python, Rust, Go, npm et d’autres) avec Syft et
ajoute les composants ESP-IDF figés dans `dependencies.lock`. Grype compare le SBOM à une base de vulnérabilités dont
la date de construction et l’empreinte sont enregistrées à chaque analyse. Il compare aussi deux SBOM, par exemple
entre deux versions.

## Ce dont il a besoin

- **Syft et Grype**, que **Installer les dépendances** télécharge aux versions épinglées. Aucun autre programme.
- **Une base de vulnérabilités** : l’agent demande avant de la télécharger (environ 3,5 Go décompressée), ou vous
  importez une archive copiée d’un autre ordinateur. Elle est conservée dans votre dossier utilisateur, pas dans le
  workbench.

## Comment l’utiliser

L’agent utilise le skill `sbom-vulnerability-triage`.

- « Génère un SBOM de ce projet pour la version 1.2.0. »
- « Quelles vulnérabilités connues touchent nos dépendances ? »
- « La base de vulnérabilités est-elle à jour ? »
- « Qu’est-ce qui a changé dans les dépendances depuis la dernière version ? »
- « Quelles parties du firmware n’ont pas pu être inventoriées ? »

## Risque et approbations

L’inspection, la génération, la validation, l’analyse, la comparaison et le rapport sont classés **Sûr** : ils
fonctionnent hors ligne et écrivent un nouveau dossier d’exécution ; les sources et les binaires ne sont jamais
envoyés et rien n’est mis à niveau. Le téléchargement de la base (`db-update`, réseau) et l’import d’une archive de la
base sont classés **Écriture appareil** et demandent votre accord. Exécuter Syft ou Grype directement est **Bloqué**.

## Limites

- Windows x64 et Linux x64.
- Les binaires firmware sans métadonnées de paquet, les `lib_deps` PlatformIO et le `west.yml` de Zephyr ne sont pas
  inventoriés ; ils sont listés comme tels.
- Une correspondance par nom de produit (CPE) doit être vérifiée par vous, une correspondance ne prouve pas que le
  firmware est exploitable, et l’absence de correspondance ne prouve pas l’absence de vulnérabilité. Une base de plus de
  7 jours ne donne jamais de succès.
