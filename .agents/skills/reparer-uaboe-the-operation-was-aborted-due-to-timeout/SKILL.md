---
name: reparer-uaboe-the-operation-was-aborted-due-to-timeout
description: reseau : Uaboe: The operation was aborted due to timeout
---
# Réparer reseau — recensement de NR

Écrit par le quart de nuit le 2026-11-22 19:17.

## Ce qui a été observé

- rôle : `recensement` de la faction `NR`
- message écrit par le rôle : « Uaboe: The operation was aborted due to timeout »
- signature : `uaboe-the-operation-was-aborted-due-to-timeout`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` ne se charge pas : spawnSync C:\Program Files\nodejs\node.exe ETIMEDOUT. C’est le premier défaut à corriger.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `NR` et relire `recensement`. Tant que le message contient « Uaboe: The operation was aborted due to timeout », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-22 19:17 — capacité en échec (spawnSync C:\Program Files\nodejs\node.exe ETIMEDOUT)

- 2026-11-22 19:16 — tentative 1 : capacité en échec (spawnSync C:\Program Files\nodejs\node.exe ETIMEDOUT)
