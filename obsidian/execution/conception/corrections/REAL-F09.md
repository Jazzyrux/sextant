---
id: "REAL-F09"
title: "Un point cartographique peut représenter un polygone estimé"
type: "correction"
statut: "constat_ou_interpretation_documente"
date_creation: "2026-12-09"
domaine: "fondations"
---

# Un point cartographique peut représenter un polygone estimé

## Interprétation à corriger

Chaque point rendu sur le globe serait la position exacte d’une observation ou d’une activité réelle.

## Formulation étayée

La couche atlas explique qu’un polygone peut être réduit à son centroïde et signalé comme estimé ; ses statistiques comptent les points positionEstimated. Le niveau géographique visible varie avec le zoom. Une décision de proximité ou de desserte ne peut donc pas traiter uniformément ces représentations comme des positions ponctuelles mesurées.

## Niveau et périmètre de preuve

observé

## Conséquence sur la construction

Porter positionBasis, géométrie source et précision dans la LayerSpec et dans les résultats d’outils. Distinguer affichage de localisation et calcul métier ; refuser ou qualifier une distance lorsque les données ne justifient pas cette précision.

## Moment de travail

W1 — sens géospatial des couches. Le code de vague d’origine décrit un jalon local à cette analyse ; le plan transversal fait foi pour le séquencement proposé.

## Tâches concernées

- [V02-E02-T01-S02](../../volumes/02-conception/taches/V02-E02-T01-S02.md)
- [V02-E02-T03-S01](../../volumes/02-conception/taches/V02-E02-T03-S01.md)
- [V02-E02-T03-S02](../../volumes/02-conception/taches/V02-E02-T03-S02.md)

## Preuves et sources

- [src/layers/atlas/index.js](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/src/layers/atlas/index.js#L14-L20) — Contrat de représentation et réduction d’un polygone à son centroïde.
- [src/layers/atlas/index.js](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/src/layers/atlas/index.js#L44-L66) — Choix du niveau géographique selon la hauteur de caméra.
- [src/layers/atlas/index.js](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/src/layers/atlas/index.js#L247-L255) — Comptage des positions estimées.
- [PDF p. 27](../../sources/pdf/p027.md), [PDF p. 28](../../sources/pdf/p028.md) — Unités, géométrie, précision et compatibilité des croisements font partie du contrat de couche.

[Registre des corrections](../registre-verite.md)
