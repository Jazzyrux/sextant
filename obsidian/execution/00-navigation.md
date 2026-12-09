---
id: "EXEC-NAV"
title: "Choisir un parcours de lecture"
type: "navigation"
statut: "documente"
date_creation: "2026-12-09"
---

# Choisir un parcours de lecture

Le point d’entrée historique reste obligatoire. Ensuite, le parcours ci-dessous évite de charger 114 pages dans chaque session.

| Besoin | Lire ensuite | Sortie attendue |
| --- | --- | --- |
| Décider quoi construire | [Expérience cible](conception/experience-cible.md) → [Vagues](02-feuille-de-route.md) | Une vague et son résultat observable |
| Corriger une affirmation | [Registre de vérité](conception/registre-verite.md) → source précise | Une correction datée et son effet sur les tâches |
| Développer une capacité | Volume → lot → tâche → sous-tâche → procédure | Un livrable et une preuve, avec les dépendances |
| Chercher une couche | [Catalogue](catalogue/README.md) → famille → entrée | Une fiche de qualification, pas une intégration présumée |
| Ajouter une source ou un MCP | [V02](volumes/02-conception/README.md) et [SourceCard](templates/TPL-SOURCE.md) | Droits, contrat, coût, qualité et test |
| Évaluer une étude | [V03](volumes/03-laboratoire/README.md) et [ResearchBrief](templates/TPL-ETUDE.md) | Méthode, baseline, limites et résultat reproductible |
| Entraîner un modèle | [V04](volumes/04-intelligence/README.md) et [ModelCandidate](templates/TPL-MODELE.md) | Gain mesuré sur un test indépendant |
| Évaluer un revenu ou une cellule | [V05](volumes/05-commercialisation/README.md) → [V06](volumes/06-exploitation/README.md) | Économie unitaire et capacité de livraison prouvées |

## Budget de contexte proposé

Charger une synthèse, la fiche de tâche, ses trois sous-tâches et la procédure utile ; ouvrir ensuite une page source à la fois. Ce budget est un guide de navigation, pas une limite empêchant de lire une preuve nécessaire. Les actions élémentaires portent des IDs stables et se trouvent dans la sous-tâche correspondante.

## Recherche sans service supplémentaire

Depuis la racine du dépôt : python3 obsidian/execution/outils/chercher.py SourceCard --type sous_tache. Depuis le vault exporté : python3 execution/outils/chercher.py SourceCard. L’option --volume V02 réduit le périmètre de l’index nouveau. Le texte original reste disponible par la recherche d’Obsidian et par le MCP du dépôt.
