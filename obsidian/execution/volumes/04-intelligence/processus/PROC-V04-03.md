---
id: "PROC-V04-03"
title: "Promouvoir un candidat dans un périmètre limité"
type: "processus"
statut: "proposition"
date_creation: "2026-12-09"
volume: "V04"
pages_pdf: [69, 70, 71, 72, 73, 75, 76]
---

# Promouvoir un candidat dans un périmètre limité

Faire progresser une version évaluée vers un service observable et réversible.

## Déclencheur

Dossier candidat complet et comparaison recevable.

## Responsable

ATL-ML-OPS proposé, ATL-TRUST-EVAL et responsable humain de promotion — rôle proposé.

## Entrées

- MC ou version de service candidate
- Rapport indépendant
- REL et paquet de restauration
- Critères de qualité, coût et trafic

## Déroulement

1. **Contrôler la filiation et les droits de chaque composant.**

   Résultat : Chaîne SC DV ER MC REL complète ou rejet motivé.

2. **Évaluer sur le test réservé avec protections.**

   Résultat : Résultats par segment, incertitude, coût et limites.

3. **Faire décider le responsable humain du périmètre.**

   Résultat : Décision motivée ; aucun alias technique ne tient lieu d’autorisation.

4. **Préparer et contrôler le retour arrière compatible.**

   Résultat : Paquet de modèle, outils, prompts, index et schémas prêt à vérifier.

5. **Faire fonctionner le candidat en observation autorisée.**

   Résultat : Comparaison sans pilotage des décisions utilisateurs par le challenger.

6. **Activer un canari seulement sous conditions adoptées.**

   Résultat : Trafic borné et surveillance ; 5 % reste un exemple historique non imposé.

7. **Élargir, maintenir, restreindre ou restaurer selon les preuves.**

   Résultat : Nouvelle décision tenant compte du volume et des critères préétablis.

## Sorties

- Décision de refus ou promotion conditionnelle
- Version observée et limitée à son domaine
- Journal des écarts et possibilités de repli

## Mesures

- Défaut ciblé et régressions critiques : interpréter avec effectifs et segments.
- Latence au 95e percentile et coût par résultat accepté : évaluer à charge comparable.
- Écarts observation versus canari : peuvent révéler un effet du contexte de service.

## Exceptions

- Fuite client ou temporelle : bloquer le périmètre et analyser la propagation.
- Volume insuffisant : prolonger l’observation ou conserver le statut indéterminé plutôt que promouvoir par calendrier.

## Sources

[PDF p. 69](../../../sources/pdf/p069.md), [PDF p. 70](../../../sources/pdf/p070.md), [PDF p. 71](../../../sources/pdf/p071.md), [PDF p. 72](../../../sources/pdf/p072.md), [PDF p. 73](../../../sources/pdf/p073.md), [PDF p. 75](../../../sources/pdf/p075.md), [PDF p. 76](../../../sources/pdf/p076.md)

## Navigation

[Accueil de l’exécution](../../../README.md) · [V04](../README.md)
