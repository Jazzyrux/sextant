---
id: "REAL-F12"
title: "Un plafond de réponse ne borne pas toujours le travail de requête"
type: "correction"
statut: "constat_ou_interpretation_documente"
date_creation: "2026-12-09"
domaine: "fondations"
---

# Un plafond de réponse ne borne pas toujours le travail de requête

## Interprétation à corriger

MAX_ROWS ou maxRows suffirait à garantir qu’une requête SQL reste petite en mémoire et peu coûteuse.

## Formulation étayée

Le chemin SQLite du hub appelle statement.all avant de tronquer le tableau ; l’adaptateur postgresRows attend pool.query puis applique slice. Sans limite adaptée dans la requête, ces fonctions peuvent recevoir plus de lignes que leur réponse n’en expose. Il s’agit d’un risque déduit de l’ordre des opérations, pas d’une mesure d’épuisement mémoire. Le module possède aussi un parcours PostgreSQL paginé par clé, qui offre une base de réemploi pour les exports.

## Niveau et périmètre de preuve

inféré

## Conséquence sur la construction

Ajouter une recette de gros résultat, un budget de durée et de lignes examinées, puis privilégier requêtes bornées, curseurs ou exports asynchrones selon l’usage. Mesurer mémoire, latence et coût avant de promettre l’accès simultané à des milliers de sources.

## Moment de travail

W1 — budgets de requête ; W3 — charge mesurée. Le code de vague d’origine décrit un jalon local à cette analyse ; le plan transversal fait foi pour le séquencement proposé.

## Tâches concernées

- [V02-E03-T03-S02](../../volumes/02-conception/taches/V02-E03-T03-S02.md)
- [V02-E06-T02-S01](../../volumes/02-conception/taches/V02-E06-T02-S01.md)
- [V02-E06-T02-S03](../../volumes/02-conception/taches/V02-E06-T02-S03.md)

## Preuves et sources

- [services/hub/server.mjs](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/hub/server.mjs#L120-L129) — Chargement par all puis troncature en JavaScript.
- [services/hub/postgres.mjs](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/hub/postgres.mjs#L96-L106) — Résultat PostgreSQL chargé avant slice.
- [services/hub/postgres.mjs](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/hub/postgres.mjs#L114-L140) — Parcours par clé et lots disponible pour les exports.
- [PDF p. 35](../../sources/pdf/p035.md), [PDF p. 37](../../sources/pdf/p037.md) — Charges de lecture, concurrence, files et coût marginal doivent être bornés et mesurés.

[Registre des corrections](../registre-verite.md)
