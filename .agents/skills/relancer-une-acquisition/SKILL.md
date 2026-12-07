---
name: relancer-une-acquisition
description: Redemander à l’armée d’acquisition de reprendre un pays, sans boucler sur un budget épuisé.
---
# Redemander à l’armée d’acquisition de reprendre un pays, sans boucler sur un budget épuisé.

un rôle qui attend son heure n’est pas un échec : « 148 essais » et « 148 échec(s) » venaient d’un compteur qui ne distinguait pas l’attente de la panne

## Ce que le projet mesure

`stuckRoles` vaut 30 aujourd’hui ; l’intention `relance-sans-boucle` demande `== 0`. Ce chiffre est lu dans l’état du projet, jamais estimé.

## Où c’est dans le code

`services/starnet/agents/factions.js`

## Procédure

- un refus de relance et un constat (`blocked` sans `retry`) sont des attentes : ils prennent leur cadence et n’incrémentent pas les échecs.
- seul `retrying` prend un backoff ; c’est ce que compte la mesure `stuckRoles`.
- `requeueCountry` refuse pour trois raisons : relance trop récente, budget de relances épuisé (3/h), rien à relancer.
- un rôle `open` avec « relance refusée » n’est pas une boucle ; un rôle `retrying` avec des dizaines d’échecs en est une.

## Ce qu’il ne faut pas faire

- inventer une valeur : une fiche sans source ne vaut pas une fiche.
- réécrire un chiffre pour faire passer l’intention : la mesure est relue à chaque passage.
