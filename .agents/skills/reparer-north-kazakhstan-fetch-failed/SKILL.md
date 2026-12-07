---
name: reparer-north-kazakhstan-fetch-failed
description: reseau : North Kazakhstan: fetch failed
---
# Réparer reseau — recensement de KZ

Écrit par le quart de nuit le 2026-11-28 12:37.

## Ce qui a été observé

- rôle : `recensement` de la faction `KZ`
- message écrit par le rôle : « North Kazakhstan: fetch failed »
- signature : `north-kazakhstan-fetch-failed`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `KZ` et relire `recensement`. Tant que le message contient « North Kazakhstan: fetch failed », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-28 12:37 — capacité chargée, rôle remis au travail

- 2026-11-29 07:46 — tentative 2 : capacité chargée (3 export(s))
