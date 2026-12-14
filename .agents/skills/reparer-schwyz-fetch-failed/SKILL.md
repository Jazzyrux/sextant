---
name: reparer-schwyz-fetch-failed
description: reseau : Schwyz: fetch failed
---
# Réparer reseau — recensement de CH

Écrit par le quart de nuit le 2026-11-27 19:08.

## Ce qui a été observé

- rôle : `recensement` de la faction `CH`
- message écrit par le rôle : « Schwyz: fetch failed »
- signature : `schwyz-fetch-failed`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `CH` et relire `recensement`. Tant que le message contient « Schwyz: fetch failed », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-27 19:08 — capacité chargée, rôle remis au travail

- 2026-11-28 01:18 — tentative 2 : capacité chargée (3 export(s))

- 2026-11-28 07:21 — tentative 3 : capacité chargée (3 export(s))
