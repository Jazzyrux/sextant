---
id: "REAL-F05"
title: "Le stockage doit être cartographié avant d’être remplacé"
type: "correction"
statut: "constat_ou_interpretation_documente"
date_creation: "2026-12-09"
domaine: "fondations"
---

# Le stockage doit être cartographié avant d’être remplacé

## Interprétation à corriger

PostgreSQL et une chaîne d’ingestion devraient être introduits depuis zéro pour disposer d’une base exploitable.

## Formulation étayée

Le dépôt contient un store SQLite d’entreprises, un chemin d’écriture PostgreSQL sélectionné par configuration, un adaptateur PostgreSQL pour le hub et une matérialisation SQLite des couches CKAN. Leur existence est observée ; la configuration réellement active, la cohérence entre chemins et les performances en charge ne sont pas vérifiées ici.

## Niveau et périmètre de preuve

observé

## Conséquence sur la construction

Produire la carte des écrivains, lecteurs, bases de référence, caches et exports. Choisir la cible par flux et vérifier la parité avant migration. Introduire un éventuel stockage objet ou format analytique sur un besoin de versionnement et de volume mesuré, avec une décision distincte.

## Moment de travail

W0 — inventaire ; W1 — cohérence du stockage. Le code de vague d’origine décrit un jalon local à cette analyse ; le plan transversal fait foi pour le séquencement proposé.

## Tâches concernées

- [V02-E01-T01-S03](../../volumes/02-conception/taches/V02-E01-T01-S03.md)
- [V02-E04-T01](../../volumes/02-conception/taches/V02-E04-T01.md)
- [V02-E05-T02-S02](../../volumes/02-conception/taches/V02-E05-T02-S02.md)

## Preuves et sources

- [services/starnet/agents/store.js](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/agents/store.js#L16-L24) — Schéma de la table companies et provenance par champ.
- [services/starnet/agents/store.js](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/agents/store.js#L470-L492) — Ouverture du store SQLite.
- [services/starnet/agents/pgStore.mjs](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/agents/pgStore.mjs#L18-L32) — Choix du backend d’écriture à partir de la configuration.
- [services/starnet/agents/pgStore.mjs](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/agents/pgStore.mjs#L495-L499) — Fabrique du store PostgreSQL ou SQLite.
- [services/hub/postgres.mjs](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/hub/postgres.mjs#L16-L57) — Résolution de connexion et pool PostgreSQL.
- [services/pipeline/atlasSql.mjs](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/pipeline/atlasSql.mjs#L1-L19) — Matérialisation CKAN distincte en SQLite.
- [PDF p. 33](../../sources/pdf/p033.md), [PDF p. 35](../../sources/pdf/p035.md), [PDF p. 36](../../sources/pdf/p036.md) — Chaîne de données, plans techniques et migration réversible proposés.

[Registre des corrections](../registre-verite.md)
