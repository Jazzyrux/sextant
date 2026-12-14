---
name: reparer-nisava-fetch-failed
description: reseau : Nišava: fetch failed
---
# Réparer reseau — recensement de RS

Écrit par le quart de nuit le 2026-11-25 00:05.

## Ce qui a été observé

- rôle : `recensement` de la faction `RS`
- message écrit par le rôle : « Nišava: fetch failed »
- signature : `nisava-fetch-failed`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `RS` et relire `recensement`. Tant que le message contient « Nišava: fetch failed », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-25 00:05 — capacité chargée, rôle remis au travail

- 2026-11-25 07:01 — tentative 2 : capacité chargée (3 export(s))

- 2026-11-26 02:42 — tentative 3 : capacité chargée (3 export(s))
