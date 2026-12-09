---
id: "IDEA-12"
title: "Mémoire des échecs et des limites de transfert"
type: "innovation"
statut: "proposition_nouvelle"
date_creation: "2026-12-09"
depends_on: ["IDEA-04", "IDEA-10", "IDEA-11"]
vague: "W06"
---

# Mémoire des échecs et des limites de transfert

Proposition nouvelle. Un réseau d’agents ou de cellules peut répéter les mêmes erreurs et traiter une réussite locale comme une recette universelle.

## Idée

Créer des fiches de mécanisme contenant contexte, données, tentative, résultat positif ou négatif, conditions de réutilisation et test de transfert. La recherche retourne aussi les contre-exemples pertinents et avertit lorsqu’une nouvelle cellule partage les mêmes dépendances.

## Résultat visible attendu

Avant de copier une activité ou méthode, l’utilisateur voit ce qui a échoué ailleurs, pourquoi le contexte diffère et quelle validation locale manque.

## Hypothèse à éprouver

Une mémoire contextualisée des échecs réduira les répétitions inutiles sans bloquer les adaptations qui changent réellement le mécanisme.

## Expérience minimale

Indexer six dossiers de démonstration dont les origines réelles ou fictives sont explicites. Poser des questions sur des cas tenus à l’écart et faire juger si les avertissements et conditions de transfert sont pertinents.

## Mesure et seuil proposés

Pertinence des contre-exemples retrouvés, taux de confusion entre absence de transfert et preuve d’impossibilité, et répétitions évitées documentées lors d’un usage ultérieur.

## Condition d’arrêt

Limiter le système à une bibliothèque descriptive si les dossiers sont trop incomplets ou si le moteur généralise abusivement les échecs.

## Coût de complexité et compromis

Les retours négatifs sont souvent moins documentés ; la réutilisation doit respecter les droits et ne pas exposer les dossiers privés d’une cellule.

## Vague

[W06](../../vagues/W06.md)

## Dépendances entre idées

- [IDEA-04](IDEA-04.md)
- [IDEA-10](IDEA-10.md)
- [IDEA-11](IDEA-11.md)

## Travaux nouveaux

- [IDEA-12-T01](taches/IDEA-12-T01.md)
- [IDEA-12-T02](taches/IDEA-12-T02.md)

## Ancrage dans les volumes

- [V03-E06-T03](../../volumes/03-laboratoire/taches/V03-E06-T03.md)
- [V03-E05-T03](../../volumes/03-laboratoire/taches/V03-E05-T03.md)
- [V04-E05-T02](../../volumes/04-intelligence/taches/V04-E05-T02.md)
- [V04-E05-T03](../../volumes/04-intelligence/taches/V04-E05-T03.md)

## Statut des seuils

Les tailles de jeux et critères ci-dessous sont proposés pour de petits essais techniques ou d’usage. Ils doivent être fixés avant l’essai, n’établissent pas une puissance statistique et ne valent pas preuve de généralisation. Les coûts seront mesurés dans l’environnement réel. Aucun prix ni calendrier de livraison n’est présumé.
