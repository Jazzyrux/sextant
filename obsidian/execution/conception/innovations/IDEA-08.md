---
id: "IDEA-08"
title: "Carte des décisions touchées par une correction"
type: "innovation"
statut: "proposition_nouvelle"
date_creation: "2026-12-09"
depends_on: ["IDEA-02", "IDEA-03", "IDEA-07"]
vague: "W04"
---

# Carte des décisions touchées par une correction

Proposition nouvelle. Une donnée corrigée peut continuer à influencer des réponses, analyses ou plans déjà produits.

## Idée

Propager le lien de provenance depuis une source corrigée vers les conclusions, simulations et décisions qui l’utilisent. Classer les effets : information à relire, calcul à refaire, engagement à vérifier ou candidat modèle à examiner. L’utilisateur choisit la suite selon son mandat.

## Résultat visible attendu

Après correction d’un horaire ou d’un droit, l’utilisateur reçoit une liste expliquée des dossiers affectés et des contrôles à reprendre.

## Hypothèse à éprouver

Une provenance orientée décisions permettra de traiter un incident plus vite qu’une simple mise à jour de la donnée brute.

## Expérience minimale

Construire un petit graphe de cinq conclusions dépendant de trois sources. Modifier une fenêtre horaire puis retirer une licence fictive ; comparer les éléments signalés au graphe annoté manuellement.

## Mesure et seuil proposés

Tous les dérivés attendus du jeu contrôlé sont retrouvés, sans signaler comme annulées des actions externes déjà réalisées ; mesurer faux positifs et temps de revue.

## Condition d’arrêt

Ne pas promettre une propagation complète si les dépendances n’ont pas été enregistrées ; afficher la couverture de l’analyse d’impact.

## Coût de complexité et compromis

Le graphe ajoute un coût de traçabilité et peut produire des alertes nombreuses ; regrouper par cause et importance de décision.

## Vague

[W04](../../vagues/W04.md)

## Dépendances entre idées

- [IDEA-02](IDEA-02.md)
- [IDEA-03](IDEA-03.md)
- [IDEA-07](IDEA-07.md)

## Travaux nouveaux

- [IDEA-08-T01](taches/IDEA-08-T01.md)
- [IDEA-08-T02](taches/IDEA-08-T02.md)

## Ancrage dans les volumes

- [V03-E06-T03](../../volumes/03-laboratoire/taches/V03-E06-T03.md)
- [V04-E02-T01](../../volumes/04-intelligence/taches/V04-E02-T01.md)
- [V04-E06-T02](../../volumes/04-intelligence/taches/V04-E06-T02.md)

## Statut des seuils

Les tailles de jeux et critères ci-dessous sont proposés pour de petits essais techniques ou d’usage. Ils doivent être fixés avant l’essai, n’établissent pas une puissance statistique et ne valent pas preuve de généralisation. Les coûts seront mesurés dans l’environnement réel. Aucun prix ni calendrier de livraison n’est présumé.
