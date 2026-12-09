---
id: "TPL-DATASET"
title: "DatasetVersion — données reproductibles"
type: "template"
statut: "modele"
date_creation: "2026-12-09"
---

# DatasetVersion — données reproductibles

Modèle à copier dans un emplacement autorisé. Remplacer les champs par des informations sourcées ; la présence de ce modèle ne prouve pas la création de l’objet.

## Identité et entrées

À renseigner : SourceCard, version, territoire, fenêtre temporelle, schéma ; raw_manifest et empreintes ; identifiants métier.

## Contraintes et périmètre

À renseigner : event_time, known_at avec sa preuve, observed_at, ingested_at, valid_from/valid_to ; corrections et tombstones ; restriction par tenant.

## Contrôles

À renseigner : comptages, doublons, couverture, nulls, dérive, référentiel géographique ; rejeu et idempotence.

## Sortie et preuve

À renseigner : manifest immuable, rapport qualité, liens sources, traitement des retraits, état de publication.

## Liens de travail

- Tâche et parent : à lier.
- Source et version : à lier.
- Décision et responsable : à lier.
- Résultat : à documenter après exécution.
