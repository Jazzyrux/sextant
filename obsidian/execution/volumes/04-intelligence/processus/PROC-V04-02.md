---
id: "PROC-V04-02"
title: "Passer d’un défaut mesuré à un candidat modèle"
type: "processus"
statut: "proposition"
date_creation: "2026-12-09"
volume: "V04"
pages_pdf: [63, 65, 67, 68, 69, 73, 74, 75, 76]
---

# Passer d’un défaut mesuré à un candidat modèle

Choisir la correction la moins coûteuse suffisante et n’adapter les poids que si cela est justifié.

## Déclencheur

Défaut reproductible issu du benchmark ou retour qualifié du produit.

## Responsable

ATL-ML proposé avec RETRIEVAL, TRAIN, CURATOR et FINOPS — rôle proposé.

## Entrées

- Défaut et cas documentés
- Benchmark et référence simple
- Sources, labels et droits disponibles
- Enveloppe proposée

## Déroulement

1. **Classer l’erreur selon sa cause.**

   Résultat : Distinction source, identité, récupération, calcul ou compétence apprenable.

2. **Comparer une correction de données ou d’outils à une adaptation.**

   Résultat : Décision argumentée du niveau d’intervention requis.

3. **Définir cible, métrique, protections et condition d’arrêt.**

   Résultat : Brief de campagne à valider avant essai.

4. **Qualifier DV, annotations, test et rétention.**

   Résultat : Jeux admissibles et indépendance de l’évaluation documentés.

5. **Profiler une charge réduite sous autorisation appropriée.**

   Résultat : Estimation de mémoire, débit et coût sans extrapolation non justifiée.

6. **Réaliser uniquement la campagne bornée approuvée.**

   Résultat : ER conservant versions, paramètres, essais défavorables et consommation.

7. **Comparer le candidat et préparer la fiche MC.**

   Résultat : Gain, incertitude, rétention et limites transmis à l’évaluation indépendante.

## Sorties

- Correction de données ou de recherche, ou campagne candidate
- ER et MC si une adaptation est décidée
- Conclusion négative conservée lorsque nécessaire

## Mesures

- Coût par défaut corrigé ou tâche acceptée : inclure annotations, évaluations et reprises.
- Nombre d’essais sans gain utile : comparer au plafond arrêté avant campagne.
- Régressions des capacités retenues : peuvent bloquer le candidat malgré le gain ciblé.

## Exceptions

- Erreur due à la source : corriger la source ou la recherche sans lancer de campagne de poids.
- Labels ou droits insuffisants : reporter l’adaptation et produire une action de qualification.

## Sources

[PDF p. 63](../../../sources/pdf/p063.md), [PDF p. 65](../../../sources/pdf/p065.md), [PDF p. 67](../../../sources/pdf/p067.md), [PDF p. 68](../../../sources/pdf/p068.md), [PDF p. 69](../../../sources/pdf/p069.md), [PDF p. 73](../../../sources/pdf/p073.md), [PDF p. 74](../../../sources/pdf/p074.md), [PDF p. 75](../../../sources/pdf/p075.md), [PDF p. 76](../../../sources/pdf/p076.md)

## Navigation

[Accueil de l’exécution](../../../README.md) · [V04](../README.md)
