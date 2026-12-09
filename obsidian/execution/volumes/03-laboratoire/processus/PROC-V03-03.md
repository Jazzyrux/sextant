---
id: "PROC-V03-03"
title: "Qualifier un simulateur pour une étude"
type: "processus"
statut: "proposition"
date_creation: "2026-12-09"
volume: "V03"
pages_pdf: [46, 47, 50, 51, 52, 53]
---

# Qualifier un simulateur pour une étude

Obtenir un modèle techniquement vérifiable et scientifiquement limité à son domaine.

## Déclencheur

RB approuvé nécessitant une optimisation ou une simulation.

## Responsable

ATL-LAB-SIM proposé, avec expert sectoriel et REPRO — rôle proposé.

## Entrées

- RB et mécanismes à représenter
- Paramètres et origines
- Observations de validation disponibles ou lacunes

## Déroulement

1. **Choisir la référence simple et la famille de modèle.**

   Résultat : Justification des mécanismes nécessaires et complexité retenue.

2. **Définir unités, résolutions, entrées, sorties et exclusions.**

   Résultat : Contrat qui empêche l’interprétation hors périmètre.

3. **Documenter paramètres, distributions et dépendances.**

   Résultat : Registre permettant de distinguer observation, estimation et hypothèse.

4. **Préparer invariants et cas limites avec résultat attendu.**

   Résultat : Suite indépendante incluant impossibilité, données manquantes et état inconnu.

5. **Vérifier code et résultats contre la référence.**

   Résultat : Écarts techniques à corriger ; vérification distincte de la validité métier.

6. **Examiner convergence, sensibilité et pertinence sectorielle.**

   Résultat : Rapport séparant précision numérique, hypothèses fragiles et observations disponibles.

7. **Reproduire les indicateurs et décider du statut.**

   Résultat : Brouillon, vérifié, évalué, revu ou transmissible, sans autorisation de production implicite.

## Sorties

- Contrat versionné
- ER et rapport de vérification prévus
- Statut scientifique et limites d’emploi

## Mesures

- Violations d’invariants sur cas indépendants : chaque violation exige explication ou correction.
- Sensibilité de la décision aux paramètres : identifie les mesures supplémentaires utiles.
- Écarts de reproduction dans les tolérances définies : ne pas modifier ces tolérances après constat.

## Exceptions

- Absence de distribution défendable : utiliser des scénarios bornés.
- Mécanisme central contredit ou non validable : restreindre le domaine, revenir au cadrage ou arrêter.

## Sources

[PDF p. 46](../../../sources/pdf/p046.md), [PDF p. 47](../../../sources/pdf/p047.md), [PDF p. 50](../../../sources/pdf/p050.md), [PDF p. 51](../../../sources/pdf/p051.md), [PDF p. 52](../../../sources/pdf/p052.md), [PDF p. 53](../../../sources/pdf/p053.md)

## Navigation

[Accueil de l’exécution](../../../README.md) · [V03](../README.md)
