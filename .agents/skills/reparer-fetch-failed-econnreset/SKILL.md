---
name: reparer-fetch-failed-econnreset
description: reseau : fetch failed (ECONNRESET)
---
# Réparer reseau — recensement de NO

Écrit par le quart de nuit le 2026-11-22 19:16.

## Ce qui a été observé

- rôle : `recensement` de la faction `NO`
- message écrit par le rôle : « fetch failed (ECONNRESET) »
- signature : `fetch-failed-econnreset`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `NO` et relire `recensement`. Tant que le message contient « fetch failed (ECONNRESET) », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-22 19:16 — capacité chargée, rôle remis au travail
