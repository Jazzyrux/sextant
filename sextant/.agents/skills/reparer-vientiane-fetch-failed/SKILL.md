---
name: reparer-vientiane-fetch-failed
description: reseau : Vientiane: fetch failed
---
# Réparer reseau — recensement de LA

Écrit par le quart de nuit le 2026-11-29 12:25.

## Ce qui a été observé

- rôle : `recensement` de la faction `LA`
- message écrit par le rôle : « Vientiane: fetch failed »
- signature : `vientiane-fetch-failed`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `LA` et relire `recensement`. Tant que le message contient « Vientiane: fetch failed », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-29 12:25 — capacité chargée, rôle remis au travail
