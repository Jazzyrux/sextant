---
name: debloquer-un-role
description: Nommer la cause d’un rôle bloqué et écrire la procédure qui le débloque, plutôt que de relancer à l’aveugle.
---
# Nommer la cause d’un rôle bloqué et écrire la procédure qui le débloque, plutôt que de relancer à l’aveugle.

tout rôle en attente ou bloqué doit avoir sa procédure écrite, sinon le quart répare le symptôme sans nommer la cause

## Ce que le projet mesure

`blockedRoles` vaut 76 aujourd’hui ; l’intention `roadmap-debloquer-un-role` demande `== 0`. Ce chiffre est lu dans l’état du projet, jamais estimé.

## Où c’est dans le code

`services/starnet/agents/factions.js`

## Procédure

- un rôle `blocked` sans `retry` est un constat : la source refuse, la licence manque, ou la sonde ne répond plus.
- un rôle `open` avec « relance refusée » est une attente : rien à faire avant la prochaine cadence.
- avant de relancer, lire `lastError` : si la cause est une licence ou une clé absente, aucune relance ne la fera disparaître.

## Ce qu’il ne faut pas faire

- inventer une valeur : une fiche sans source ne vaut pas une fiche.
- réécrire un chiffre pour faire passer l’intention : la mesure est relue à chaque passage.
