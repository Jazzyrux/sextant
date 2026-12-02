---
name: reparer-carinthia-the-operation-was-aborted-due-to-timeout
description: reseau : Carinthia: The operation was aborted due to timeout
---
# Réparer reseau — recensement de AT

Écrit par le quart de nuit le 2026-11-22 03:18.

## Ce qui a été observé

- rôle : `recensement` de la faction `AT`
- message écrit par le rôle : « Carinthia: The operation was aborted due to timeout »
- signature : `carinthia-the-operation-was-aborted-due-to-timeout`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `AT` et relire `recensement`. Tant que le message contient « Carinthia: The operation was aborted due to timeout », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-22 03:18 — capacité chargée, rôle remis au travail

- 2026-11-22 09:38 — tentative 2 : capacité chargée (3 export(s))

- 2026-11-22 15:56 — tentative 3 : capacité chargée (3 export(s))
