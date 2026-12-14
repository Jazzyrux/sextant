---
name: reparer-fetch-failed-etimedout
description: reseau : fetch failed (ETIMEDOUT)
---
# Réparer reseau — recensement de FI

Écrit par le quart de nuit le 2026-11-28 02:19.

## Ce qui a été observé

- rôle : `recensement` de la faction `FI`
- message écrit par le rôle : « fetch failed (ETIMEDOUT) »
- signature : `fetch-failed-etimedout`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `FI` et relire `recensement`. Tant que le message contient « fetch failed (ETIMEDOUT) », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-28 02:19 — capacité chargée, rôle remis au travail

- 2026-11-28 08:37 — tentative 2 : capacité chargée (3 export(s))

- 2026-11-29 03:25 — tentative 3 : capacité chargée (3 export(s))
