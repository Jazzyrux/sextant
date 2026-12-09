---
id: "EXEC-OUTILS"
title: "Outils de navigation et de vérification"
type: "outils"
statut: "documente"
date_creation: "2026-12-09"
---

# Outils de navigation et de vérification

Trois outils Python utilisant uniquement la bibliothèque standard sont fournis. Ils ne contactent aucun service, n’exécutent aucune tâche métier et n’accordent aucune permission. Ils fonctionnent depuis le dépôt ou le vault exporté ; Python 3.9 ou plus récent est requis.

## Rechercher

Depuis la racine du dépôt : python3 obsidian/execution/outils/chercher.py SourceCard --volume V02 --texte. Pour un ID exact : python3 obsidian/execution/outils/chercher.py V02-E03-T01 --json. Les filtres --type et --limite évitent de charger des milliers de notes.

## Actualiser les index

Après modification autorisée des Markdown : python3 obsidian/execution/outils/indexer.py. L’outil régénère uniquement execution/index/*.jsonl à partir des notes et des cases d’actions ; il n’écrase jamais les notes. L’option --check vérifie sans écrire. Les index sont répartis en petits fichiers pour éviter un index monolithique.

## Vérifier

python3 obsidian/execution/outils/verifier.py contrôle IDs, parents, dépendances et cycles, liens locaux, pages sources, nombre d’entrées du catalogue, Canvas et fraîcheur des index. L’option --rapport /chemin/rapport.json exporte le résultat. Les preuves du comportement produit et la justesse des sources demandent des contrôles distincts.

Les tests obligatoires du dépôt restent node --test mcp/sextant-3d/*.test.mjs et node mcp/sextant-3d/apprentissages-index.mjs --check. Le script de profondeur ne concerne que la création d’une note de profondeur au format prévu par le dépôt. Cette livraison ajoute des fiches d’exécution, pas des notes de profondeur.
