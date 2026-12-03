---
name: reparer-morona-santiago-the-operation-was-aborted-due-to-tim
description: reseau : Morona-Santiago: The operation was aborted due to timeout
---
# Réparer reseau — recensement de EC

Écrit par le quart de nuit le 2026-11-28 01:39.

## Ce qui a été observé

- rôle : `recensement` de la faction `EC`
- message écrit par le rôle : « Morona-Santiago: The operation was aborted due to timeout »
- signature : `morona-santiago-the-operation-was-aborted-due-to-tim`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `EC` et relire `recensement`. Tant que le message contient « Morona-Santiago: The operation was aborted due to timeout », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-28 01:39 — capacité chargée, rôle remis au travail

- 2026-11-28 07:41 — tentative 2 : capacité chargée (3 export(s))

- 2026-11-29 03:10 — tentative 3 : capacité chargée (3 export(s))
