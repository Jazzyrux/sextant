---
name: reparer-kwilu-fetch-failed
description: reseau : Kwilu: fetch failed
---
# Réparer reseau — recensement de CD

Écrit par le quart de nuit le 2026-11-22 17:00.

## Ce qui a été observé

- rôle : `recensement` de la faction `CD`
- message écrit par le rôle : « Kwilu: fetch failed »
- signature : `kwilu-fetch-failed`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `CD` et relire `recensement`. Tant que le message contient « Kwilu: fetch failed », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-22 17:00 — capacité chargée, rôle remis au travail
