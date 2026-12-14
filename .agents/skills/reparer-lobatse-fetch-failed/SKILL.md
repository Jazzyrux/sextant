---
name: reparer-lobatse-fetch-failed
description: reseau : Lobatse: fetch failed
---
# Réparer reseau — recensement de BW

Écrit par le quart de nuit le 2026-11-22 04:58.

## Ce qui a été observé

- rôle : `recensement` de la faction `BW`
- message écrit par le rôle : « Lobatse: fetch failed »
- signature : `lobatse-fetch-failed`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `BW` et relire `recensement`. Tant que le message contient « Lobatse: fetch failed », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-22 04:58 — capacité chargée, rôle remis au travail
