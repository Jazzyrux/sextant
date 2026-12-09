---
id: "REAL-F07"
title: "La migration de lignes ne garantit pas la parité de rapprochement"
type: "correction"
statut: "constat_ou_interpretation_documente"
date_creation: "2026-12-09"
domaine: "fondations"
---

# La migration de lignes ne garantit pas la parité de rapprochement

## Interprétation à corriger

Un upsert PostgreSQL et des comptes de lignes identiques préserveraient automatiquement les règles de consolidation du store SQLite.

## Formulation étayée

Le module PostgreSQL documente que le classement des sources par champ, les alias et le nom normalisé restent dans le store SQLite. Dans upsertMany, la liste de colonnes est l’union des colonnes du lot ; une colonne manquante dans une ligne reçoit null, puis toutes les colonnes du lot sont remplacées en cas de conflit. On en déduit un risque de perte de valeur pour des lots hétérogènes, à confirmer par un cas reproductible ; aucune perte réelle n’est constatée ici.

## Niveau et périmètre de preuve

inféré

## Conséquence sur la construction

Construire une recette de migration avec deux sources contradictoires, un champ absent, un null explicite, un homonyme et un alias. Vérifier conservation des valeurs et provenance, puis définir une politique identique ou une divergence assumée avant le basculement des imports.

## Moment de travail

W1 — parité et qualité de consolidation. Le code de vague d’origine décrit un jalon local à cette analyse ; le plan transversal fait foi pour le séquencement proposé.

## Tâches concernées

- [V02-E04-T02-S02](../../volumes/02-conception/taches/V02-E04-T02-S02.md)
- [V02-E04-T02-S03](../../volumes/02-conception/taches/V02-E04-T02-S03.md)
- [V02-E05-T02-S02](../../volumes/02-conception/taches/V02-E05-T02-S02.md)

## Preuves et sources

- [services/starnet/agents/pgStore.mjs](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/agents/pgStore.mjs#L10-L13) — Limites de parité explicitement documentées.
- [services/starnet/agents/pgStore.mjs](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/agents/pgStore.mjs#L139-L181) — Union des clés, remplissage par null et mise à jour des colonnes en conflit.
- [services/starnet/agents/store.js](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/agents/store.js#L753-L796) — Arbitrage SQLite des champs selon leur présence et le rang de la source.
- [PDF p. 33](../../sources/pdf/p033.md) — Fusion réversible, provenance et contrôles de qualité requis.

[Registre des corrections](../registre-verite.md)
