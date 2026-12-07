---
name: reparer-bath-and-north-east-somerset-the-operation-was-abort
description: reseau : Bath and North East Somerset: The operation was aborted due to timeout
---
# Réparer reseau — recensement de GB

Écrit par le quart de nuit le 2026-11-22 05:58.

## Ce qui a été observé

- rôle : `recensement` de la faction `GB`
- message écrit par le rôle : « Bath and North East Somerset: The operation was aborted due to timeout »
- signature : `bath-and-north-east-somerset-the-operation-was-abort`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `GB` et relire `recensement`. Tant que le message contient « Bath and North East Somerset: The operation was aborted due to timeout », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-22 05:58 — capacité chargée, rôle remis au travail

- 2026-11-22 18:27 — tentative 2 : capacité chargée (3 export(s))

- 2026-11-23 02:20 — tentative 3 : capacité chargée (3 export(s))
