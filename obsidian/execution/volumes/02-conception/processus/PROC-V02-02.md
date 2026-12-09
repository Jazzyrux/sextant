---
id: "PROC-V02-02"
title: "Transformer une réception en couche publiée"
type: "processus"
statut: "proposition"
date_creation: "2026-12-09"
volume: "V02"
pages_pdf: [25, 27, 28, 33, 39, 40]
---

# Transformer une réception en couche publiée

Produire une version reproductible et interprétable, avec droits propagés.

## Déclencheur

Réception d’un lot ou événement d’une source qualifiée.

## Responsable

ATL-DATA proposé — rôle proposé.

## Entrées

- SourceCard et droits
- Données reçues ou référence autorisée
- LayerSpec cible

## Déroulement

1. **Conserver l’entrée autorisée et ses références.**

   Résultat : Octets ou empreinte et référence selon les droits applicables.

2. **Valider structure, dates, unités et géométrie.**

   Résultat : Rapport des anomalies déterministes.

3. **Normaliser sans effacer la source.**

   Résultat : Version reliée au code, paramètres et temporalités.

4. **Proposer les correspondances d’identité et examiner les ambiguïtés.**

   Résultat : Liens réversibles avec preuves et revue ciblée.

5. **Mesurer distributions, couverture et qualité locale.**

   Résultat : Dimensions de qualité séparées et comparaison aux seuils LS.

6. **Décider publication, dégradation visible ou quarantaine.**

   Résultat : Vue versionnée avec droits, fraîcheur et prochaine revue.

7. **Propager les corrections et retraits aux dépendances.**

   Résultat : Produits dérivés recalculés ou suspendus avec trace autorisée.

## Sorties

- DatasetVersion et provenance
- Rapport de qualité
- Couche publiée, dégradée ou lot en quarantaine

## Mesures

- Délai entre disponibilité fournisseur et publication correcte : suivre le service utile.
- Faux rapprochements et erreurs échappées : mesurer sur un échantillon stratifié.

## Exceptions

- Lot rejoué : obtenir le même résultat sans multiplication d’entités.
- Événement tardif : corriger sa période de validité sans le dater artificiellement au présent.

## Sources

[PDF p. 25](../../../sources/pdf/p025.md), [PDF p. 27](../../../sources/pdf/p027.md), [PDF p. 28](../../../sources/pdf/p028.md), [PDF p. 33](../../../sources/pdf/p033.md), [PDF p. 39](../../../sources/pdf/p039.md), [PDF p. 40](../../../sources/pdf/p040.md)

## Navigation

[Accueil de l’exécution](../../../README.md) · [V02](../README.md)
