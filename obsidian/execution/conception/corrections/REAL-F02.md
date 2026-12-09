---
id: "REAL-F02"
title: "Le cockpit de mission existe comme vue de lecture"
type: "correction"
statut: "constat_ou_interpretation_documente"
date_creation: "2026-12-09"
domaine: "fondations"
---

# Le cockpit de mission existe comme vue de lecture

## Interprétation à corriger

La présence d’un cockpit ATLAS prouverait que compiler, réserver et exécuter une mission est déjà opérationnel.

## Formulation étayée

atlasCockpitSnapshot lit des fichiers de couverture, de roster, de missions et d’engagements. La fiche de mission livrée porte le statut proposal et a-decider ; ses engagements et preuves sont vides. Le fichier de registre des engagements livré est vide. Ces fichiers ne démontrent pas une chaîne de réservation ni une mission vendue ; ils ne permettent pas de conclure sur d’éventuels enregistrements privés hors du dépôt.

## Niveau et périmètre de preuve

observé

## Conséquence sur la construction

Réutiliser le cockpit pour une première tranche verticale : une demande, un plan versionné, une capacité vérifiée, une confirmation enregistrée et une preuve finale. Ajouter des transitions métier et des reprises avant de considérer l’affichage comme une exécution.

## Moment de travail

W2 — première mission prouvée. Le code de vague d’origine décrit un jalon local à cette analyse ; le plan transversal fait foi pour le séquencement proposé.

## Tâches concernées

- [V01-E03-T01](../../volumes/01-vision/taches/V01-E03-T01.md)
- [V01-E04-T01](../../volumes/01-vision/taches/V01-E04-T01.md)
- [V01-E04-T02](../../volumes/01-vision/taches/V01-E04-T02.md)
- [V01-E05-T01-S01](../../volumes/01-vision/taches/V01-E05-T01-S01.md)

## Preuves et sources

- [services/starnet/core/atlasCockpit.js](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/core/atlasCockpit.js#L1-L11) — Le module décrit explicitement un modèle de lecture.
- [services/starnet/core/atlasCockpit.js](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/core/atlasCockpit.js#L107-L129) — Lecture des fichiers et normalisation des missions et engagements.
- [data/atlas/missions.json](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/data/atlas/missions.json#L3-L16) — Mission de conception, pays et budget à décider.
- [data/atlas/missions.json](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/data/atlas/missions.json#L44-L55) — Capacités déclarées, tableaux engagements et evidence vides.
- [data/atlas/engagements.json](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/data/atlas/engagements.json#L1-L6) — Registre versionné livré sans engagement.
- [PDF p. 3](../../sources/pdf/p003.md), [PDF p. 4](../../sources/pdf/p004.md), [PDF p. 5](../../sources/pdf/p005.md), [PDF p. 12](../../sources/pdf/p012.md) — Le compilateur et les engagements conditionnels supposent vérifications, confirmations, idempotence et compensation.

[Registre des corrections](../registre-verite.md)
