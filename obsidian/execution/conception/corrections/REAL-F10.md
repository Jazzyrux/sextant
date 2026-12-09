---
id: "REAL-F10"
title: "Le dernier essai de chargement n’est pas la fraîcheur du fait"
type: "correction"
statut: "constat_ou_interpretation_documente"
date_creation: "2026-12-09"
domaine: "fondations"
---

# Le dernier essai de chargement n’est pas la fraîcheur du fait

## Interprétation à corriger

Le lastUpdate affiché par la couche indiquerait nécessairement l’âge de la publication ou le dernier succès de collecte.

## Formulation étayée

Dans createAtlasLayer, lastUpdate reçoit Date.now() dans finally, y compris après une erreur de chargement. Cette valeur décrit donc la fin de la dernière tentative locale. Le stockage de couche possède par ailleurs fetched_at et ingested_at. Ces horodatages doivent rester distincts de la période du phénomène observé et de la date de publication de la source.

## Niveau et périmètre de preuve

observé

## Conséquence sur la construction

Nommer et propager last_attempt_at, last_success_at, published_at, observed_period et ingested_at selon ce qui existe. Définir l’affichage après échec, le seuil de péremption et l’abstention sur une donnée trop ancienne ; ne pas remplacer une date inconnue par l’heure du navigateur.

## Moment de travail

W1 — fraîcheur et incidents de source. Le code de vague d’origine décrit un jalon local à cette analyse ; le plan transversal fait foi pour le séquencement proposé.

## Tâches concernées

- [V01-E02-T03-S01](../../volumes/01-vision/taches/V01-E02-T03-S01.md)
- [V02-E02-T01-S02](../../volumes/02-conception/taches/V02-E02-T01-S02.md)
- [V02-E05-T03-S01](../../volumes/02-conception/taches/V02-E05-T03-S01.md)

## Preuves et sources

- [src/layers/atlas/index.js](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/src/layers/atlas/index.js#L149-L163) — Affectation inconditionnelle de lastUpdate après succès ou échec.
- [src/layers/atlas/index.js](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/src/layers/atlas/index.js#L259-L271) — Exposition de lastUpdate et de l’erreur dans les statistiques.
- [services/pipeline/atlasSql.mjs](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/pipeline/atlasSql.mjs#L57-L67) — Dates de collecte et d’ingestion disponibles dans le schéma.
- [PDF p. 27](../../sources/pdf/p027.md), [PDF p. 33](../../sources/pdf/p033.md), [PDF p. 36](../../sources/pdf/p036.md) — Contrat de fraîcheur et traitement d’une source périmée ou indisponible.

[Registre des corrections](../registre-verite.md)
