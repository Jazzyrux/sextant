---
name: reparer-fetch-failed-und-err-socket
description: reseau : fetch failed (UND_ERR_SOCKET)
---
# Réparer reseau — recensement de FI

Écrit par le quart de nuit le 2026-11-23 02:18.

## Ce qui a été observé

- rôle : `recensement` de la faction `FI`
- message écrit par le rôle : « fetch failed (UND_ERR_SOCKET) »
- signature : `fetch-failed-und-err-socket`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `FI` et relire `recensement`. Tant que le message contient « fetch failed (UND_ERR_SOCKET) », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-23 02:18 — capacité chargée, rôle remis au travail
