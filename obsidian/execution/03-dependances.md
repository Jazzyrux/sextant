---
id: "EXEC-DEPENDANCES"
title: "Dépendances et contrats entre volumes"
type: "architecture"
statut: "proposition"
date_creation: "2026-12-09"
---

# Dépendances et contrats entre volumes

Ces dépendances décrivent des échanges de livrables. Elles ne signifient pas qu’il faut terminer un volume entier avant de commencer le suivant. Construire une tranche utile en traversant plusieurs volumes.

| Produit par | Utilisé par | Contrat transmis |
| --- | --- | --- |
| [V01](volumes/01-vision/README.md) | [V02](volumes/02-conception/README.md) | Décision utilisateur, territoire, contraintes et contrat de mission |
| [V02](volumes/02-conception/README.md) | [V03](volumes/03-laboratoire/README.md) | Sources qualifiées, versions temporelles, coût et provenance |
| [V03](volumes/03-laboratoire/README.md) | [V04](volumes/04-intelligence/README.md) | Protocoles, baselines, jeux d’évaluation et résultats |
| [V04](volumes/04-intelligence/README.md) | [V01](volumes/01-vision/README.md) | Capacités évaluées et limites rendues dans l’interface |
| [V01](volumes/01-vision/README.md) | [V05](volumes/05-commercialisation/README.md) | Service réellement livrable et preuves de valeur |
| [V02](volumes/02-conception/README.md) | [V05](volumes/05-commercialisation/README.md) | Coûts unitaires, droits et capacité opérationnelle |
| [V05](volumes/05-commercialisation/README.md) | [V06](volumes/06-exploitation/README.md) | Économie unitaire, modèle de service et mandat de cellule |
| [V06](volumes/06-exploitation/README.md) | [V03](volumes/03-laboratoire/README.md) | Résultats réels, incidents et nouvelles questions |

## Noyau de traçabilité

SourceCard décrit l’origine et les droits. DatasetVersion identifie les données effectivement utilisées. ExperimentRun garde le protocole et le résultat. ModelCandidate désigne une version évaluée. ReleaseBundle lie la capacité publiée à ses preuves. Une mission et une décision utilisent ces objets sans confondre leur cycle de vie.

Le chemin source → données → étude → modèle → livraison est un parcours fréquent, pas une obligation d’entraîner un modèle pour chaque couche. Une correction de donnée peut provoquer une réévaluation ciblée sans réentraînement.

## Réconciliation avant exécution

Comparer les 503 tâches historiques, les 52 actions consolidées et la nouvelle tâche. Classer : déjà satisfait et prouvé, partiellement satisfait, absent après vérification, ou non inspecté. Relier le constat au commit. Créer une tâche de complément uniquement sur l’écart réel. Les dépendances détaillées au sein des volumes sont exprimées par IDs ; les liens transverses sont exprimés ici et dans les vagues.

Sources : [PDF p. 11](sources/pdf/p011.md), [PDF p. 14](sources/pdf/p014.md), [PDF p. 33](sources/pdf/p033.md), [PDF p. 38](sources/pdf/p038.md), [PDF p. 49](sources/pdf/p049.md), [PDF p. 72](sources/pdf/p072.md), [PDF p. 84](sources/pdf/p084.md), [PDF p. 111](sources/pdf/p111.md).
