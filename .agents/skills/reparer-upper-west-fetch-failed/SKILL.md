---
name: reparer-upper-west-fetch-failed
description: reseau : Upper West: fetch failed
---
# Réparer reseau — recensement de GH

Écrit par le quart de nuit le 2026-11-28 04:21.

## Ce qui a été observé

- rôle : `recensement` de la faction `GH`
- message écrit par le rôle : « Upper West: fetch failed »
- signature : `upper-west-fetch-failed`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `GH` et relire `recensement`. Tant que le message contient « Upper West: fetch failed », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-28 04:21 — capacité chargée, rôle remis au travail

- 2026-11-28 10:37 — tentative 2 : capacité chargée (3 export(s))

- 2026-11-29 04:12 — tentative 3 : capacité chargée (3 export(s))
