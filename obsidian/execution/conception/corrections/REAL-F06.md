---
id: "REAL-F06"
title: "L’adaptateur PostgreSQL ne prouve pas son branchement dans la route du hub"
type: "correction"
statut: "constat_ou_interpretation_documente"
date_creation: "2026-12-09"
domaine: "fondations"
---

# L’adaptateur PostgreSQL ne prouve pas son branchement dans la route du hub

## Interprétation à corriger

Le compte rendu de migration suffirait à confirmer que la route actuelle POST /api/v1/query interroge PostgreSQL.

## Formulation étayée

La documentation relate un résultat PostgreSQL pour cette route. Au commit audité, services/hub/server.mjs fait passer /query par runSql, qui refuse explicitement une connexion dont kind diffère de sqlite. Un adaptateur PostgreSQL séparé existe. Ce désaccord entre récit documentaire et chemin de code appelle une reproduction sur la version réellement déployée ; il ne prouve pas que le compte rendu historique était faux.

## Niveau et périmètre de preuve

observé

## Conséquence sur la construction

Écrire un contrôle d’intégration de la route avec une connexion PostgreSQL isolée et rapprocher commit du serveur, configuration et résultat. Selon la preuve, brancher l’adaptateur ou corriger la documentation. Garder le connecteur non qualifié pour cette route tant que la recette ne passe pas.

## Moment de travail

W0 — réconcilier la preuve ; W1 — qualifier la route. Le code de vague d’origine décrit un jalon local à cette analyse ; le plan transversal fait foi pour le séquencement proposé.

## Tâches concernées

- [V02-E01-T01-S01](../../volumes/02-conception/taches/V02-E01-T01-S01.md)
- [V02-E03-T03-S02](../../volumes/02-conception/taches/V02-E03-T03-S02.md)
- [V02-E05-T02-S02](../../volumes/02-conception/taches/V02-E05-T02-S02.md)

## Preuves et sources

- [docs/DB-MIGRATION.md](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/docs/DB-MIGRATION.md#L157-L187) — Le document décrit business-pg et un résultat de la route /api/v1/query.
- [services/hub/server.mjs](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/hub/server.mjs#L120-L129) — runSql limite explicitement les connexions à SQLite.
- [services/hub/server.mjs](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/hub/server.mjs#L699-L709) — La route /query appelle runSql.
- [services/hub/postgres.mjs](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/hub/postgres.mjs#L96-L106) — Fonction PostgreSQL de lecture disponible dans un module séparé.

[Registre des corrections](../registre-verite.md)
