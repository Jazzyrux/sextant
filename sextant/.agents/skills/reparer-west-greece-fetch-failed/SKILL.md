---
name: reparer-west-greece-fetch-failed
description: reseau : West Greece: fetch failed
---
# Réparer reseau — recensement de GR

Écrit par le quart de nuit le 2026-11-28 05:21.

## Ce qui a été observé

- rôle : `recensement` de la faction `GR`
- message écrit par le rôle : « West Greece: fetch failed »
- signature : `west-greece-fetch-failed`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `GR` et relire `recensement`. Tant que le message contient « West Greece: fetch failed », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-28 05:21 — capacité chargée, rôle remis au travail

- 2026-11-28 11:37 — tentative 2 : capacité chargée (3 export(s))

- 2026-11-29 05:04 — tentative 3 : capacité chargée (3 export(s))
