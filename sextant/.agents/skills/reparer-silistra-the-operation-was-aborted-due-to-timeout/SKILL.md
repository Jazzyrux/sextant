---
name: reparer-silistra-the-operation-was-aborted-due-to-timeout
description: reseau : Silistra: The operation was aborted due to timeout
---
# Réparer reseau — recensement de BG

Écrit par le quart de nuit le 2026-11-24 15:10.

## Ce qui a été observé

- rôle : `recensement` de la faction `BG`
- message écrit par le rôle : « Silistra: The operation was aborted due to timeout »
- signature : `silistra-the-operation-was-aborted-due-to-timeout`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `BG` et relire `recensement`. Tant que le message contient « Silistra: The operation was aborted due to timeout », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-24 15:10 — capacité chargée, rôle remis au travail

- 2026-11-24 21:32 — tentative 2 : capacité chargée (3 export(s))

- 2026-11-25 03:57 — tentative 3 : capacité chargée (3 export(s))
