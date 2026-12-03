---
name: reparer-bilasuvar-fetch-failed
description: reseau : Bilasuvar: fetch failed
---
# Réparer reseau — recensement de AZ

Écrit par le quart de nuit le 2026-11-24 14:40.

## Ce qui a été observé

- rôle : `recensement` de la faction `AZ`
- message écrit par le rôle : « Bilasuvar: fetch failed »
- signature : `bilasuvar-fetch-failed`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `AZ` et relire `recensement`. Tant que le message contient « Bilasuvar: fetch failed », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-24 14:40 — capacité chargée, rôle remis au travail

- 2026-11-24 21:06 — tentative 2 : capacité chargée (3 export(s))

- 2026-11-25 03:17 — tentative 3 : capacité chargée (3 export(s))
