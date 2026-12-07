---
name: recouper-une-recette
description: Recouper une recette apprise sur un seul spécimen avant de la laisser remplir une identité légale.
---
# Recouper une recette apprise sur un seul spécimen avant de la laisser remplir une identité légale.

une recette apprise sur un seul spécimen (JE) ne doit pas remplir une identité légale : elle reste partielle jusqu’au recoupement

## Ce que le projet mesure

`uncrossChecked` vaut 2 aujourd’hui ; l’intention `recette-recoupee` demande `== 0`. Ce chiffre est lu dans l’état du projet, jamais estimé.

## Où c’est dans le code

`services/starnet/agents/connectorSmith.js`

## Procédure

- `runConnector` refuse une recette `crossChecked: false` avant même d’émettre une requête.
- `identityFromConnector` renvoie `null` dans ce cas : le niveau 0 reste partiel et porte une note.
- la seconde entreprise vient de `samplesFor(<CC>)`, qui écarte les lignes de démonstration.
- s’il n’existe aucune seconde entreprise dans le carnet, la recette reste marquée non recoupée : c’est un fait, pas une erreur à masquer.

## Ce qu’il ne faut pas faire

- inventer une valeur : une fiche sans source ne vaut pas une fiche.
- réécrire un chiffre pour faire passer l’intention : la mesure est relue à chaque passage.
