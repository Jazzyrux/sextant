---
name: reparer-saint-george-the-operation-was-aborted-due-to-timeou
description: reseau : Saint George: The operation was aborted due to timeout
---
# Réparer reseau — recensement de DM

Écrit par le quart de nuit le 2026-11-27 16:45.

## Ce qui a été observé

- rôle : `recensement` de la faction `DM`
- message écrit par le rôle : « Saint George: The operation was aborted due to timeout »
- signature : `saint-george-the-operation-was-aborted-due-to-timeou`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `DM` et relire `recensement`. Tant que le message contient « Saint George: The operation was aborted due to timeout », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-27 16:45 — capacité chargée, rôle remis au travail

- 2026-11-28 00:16 — tentative 2 : capacité chargée (3 export(s))

- 2026-11-28 06:21 — tentative 3 : capacité chargée (3 export(s))
