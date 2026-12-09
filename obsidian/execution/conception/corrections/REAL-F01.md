---
id: "REAL-F01"
title: "Le statut du dossier ne décrit pas à lui seul le logiciel actuel"
type: "correction"
statut: "constat_ou_interpretation_documente"
date_creation: "2026-12-09"
domaine: "fondations"
---

# Le statut du dossier ne décrit pas à lui seul le logiciel actuel

## Interprétation à corriger

Puisque les volumes sont des propositions sans déploiement constaté, Sextant serait entièrement à construire.

## Formulation étayée

Le code audité compose déjà une application avec vues, scène, catalogue, recherche, contrôles, données et outils. Le statut de proposition qualifie les engagements du dossier et ses objets prévus. Cette lecture statique ne vérifie ni l’instance qui tourne chez Jules ni sa disponibilité publique.

## Niveau et périmètre de preuve

observé

## Conséquence sur la construction

Commencer par une matrice exigence → composant existant → preuve → écart. Marquer chaque tâche réutilisable, à compléter, à vérifier ou réellement nouvelle avant de développer ; ne pas recréer les vues, la recherche ou le catalogue déjà présents.

## Moment de travail

W0 — rapprochement de l’existant. Le code de vague d’origine décrit un jalon local à cette analyse ; le plan transversal fait foi pour le séquencement proposé.

## Tâches concernées

- [V01-E01-T03-S02](../../volumes/01-vision/taches/V01-E01-T03-S02.md)
- [V02-E01-T01-S01](../../volumes/02-conception/taches/V02-E01-T01-S01.md)
- [V02-E01-T01-S03](../../volumes/02-conception/taches/V02-E01-T01-S03.md)

## Preuves et sources

- [src/standalone/application.js](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/src/standalone/application.js#L23-L45) — Constructeur de l’application et montage des vues.
- [src/standalone/application.js](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/src/standalone/application.js#L50-L105) — Composition explicite de la scène, du catalogue et des quatre ensembles de composants.
- [PDF p. 22](../../sources/pdf/p022.md), [PDF p. 35](../../sources/pdf/p035.md), [PDF p. 40](../../sources/pdf/p040.md) — Le dossier demande un audit de l’existant et propose une architecture ; il ne constitue pas un inventaire actuel du dépôt.

[Registre des corrections](../registre-verite.md)
