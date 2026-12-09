---
id: "REAL-F04"
title: "Les compteurs de couverture sont datés et hétérogènes"
type: "correction"
statut: "constat_ou_interpretation_documente"
date_creation: "2026-12-09"
domaine: "fondations"
---

# Les compteurs de couverture sont datés et hétérogènes

## Interprétation à corriger

Le total du carnet ou le nombre de sources dans le cockpit mesurerait une connaissance complète et actuelle de toutes les entreprises.

## Formulation étayée

Le modèle de lecture choisit le compteur du carnet entre mesure optionnelle, cache et rapport déclaré. Il présente séparément lignes recensées, promues, localisées et statuts de source. Le code qualifie la couverture de rapport daté. Ni un total de lignes ni une ligne de catalogue ne constituent un taux de couverture sans population de référence et définition de l’unité.

## Niveau et périmètre de preuve

observé

## Conséquence sur la construction

Définir pour chaque mesure l’entité comptée, la date, le périmètre, la méthode de déduplication et le dénominateur disponible. Faire apparaître inconnu ou non mesuré lorsque la couverture ne peut pas être calculée ; conserver les rapports historiques comme tels.

## Moment de travail

W1 — qualité mesurable des données. Le code de vague d’origine décrit un jalon local à cette analyse ; le plan transversal fait foi pour le séquencement proposé.

## Tâches concernées

- [V02-E02-T01-S02](../../volumes/02-conception/taches/V02-E02-T01-S02.md)
- [V02-E04-T03-S01](../../volumes/02-conception/taches/V02-E04-T03-S01.md)
- [V02-E06-T01-S03](../../volumes/02-conception/taches/V02-E06-T01-S03.md)

## Preuves et sources

- [services/starnet/core/atlasCockpit.js](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/core/atlasCockpit.js#L41-L58) — Compteurs différents par source.
- [services/starnet/core/atlasCockpit.js](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/core/atlasCockpit.js#L140-L153) — Choix entre mesure, cache et rapport de couverture.
- [services/starnet/core/atlasCockpit.js](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/core/atlasCockpit.js#L184-L209) — Dates et compteurs exposés séparément.
- [services/starnet/core/atlasCockpit.js](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/core/atlasCockpit.js#L213-L231) — Note explicite sur couverture datée et sources absentes ou bloquées.
- [PDF p. 27](../../sources/pdf/p027.md), [PDF p. 30](../../sources/pdf/p030.md), [PDF p. 33](../../sources/pdf/p033.md) — Couverture, fraîcheur, qualité et preuves de passage sont des dimensions distinctes.

[Registre des corrections](../registre-verite.md)
