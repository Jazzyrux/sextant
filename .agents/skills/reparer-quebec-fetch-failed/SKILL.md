---
name: reparer-quebec-fetch-failed
description: reseau : Quebec: fetch failed
---
# Réparer reseau — recensement de CA

Écrit par le quart de nuit le 2026-11-22 16:59.

## Ce qui a été observé

- rôle : `recensement` de la faction `CA`
- message écrit par le rôle : « Quebec: fetch failed »
- signature : `quebec-fetch-failed`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `CA` et relire `recensement`. Tant que le message contient « Quebec: fetch failed », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-22 16:59 — capacité chargée, rôle remis au travail
