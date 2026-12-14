---
name: apprendre-un-registre
description: Apprendre un registre national inconnu avec les agents connecteurs, et n’écrire la recette qu’une fois recoupée.
---
# Apprendre un registre national inconnu avec les agents connecteurs, et n’écrire la recette qu’une fois recoupée.

chaque pays du carnet doit avoir sa recette de registre, apprise par sa propre faction et non écrite à la main

## Ce que le projet mesure

`withoutRecipe` vaut 179 aujourd’hui ; l’intention `chaque-pays-sa-recette` demande `== 0`. Ce chiffre est lu dans l’état du projet, jamais estimé.

## Où c’est dans le code

`services/starnet/agents/connectorSmith.js`

## Procédure

- la faction du pays s’en charge seule : son rôle `connecteurs` appelle `smith.ensure(<CC>)` pendant son passage.
- pour la relancer sans attendre : `POST /api/businesses/factions { "action": "cycle", "country": "<CC>" }`.
- la recette n’est acceptée que vérifiée sur **deux** entreprises du pays : sans second spécimen `crossChecked` reste faux et le niveau 0 n’est pas rempli.
- ce qui est appris est un chemin JSON avec sa source, son URL et sa licence, pas une opinion.

## Ce qu’il ne faut pas faire

- inventer une valeur : une fiche sans source ne vaut pas une fiche.
- réécrire un chiffre pour faire passer l’intention : la mesure est relue à chaque passage.
