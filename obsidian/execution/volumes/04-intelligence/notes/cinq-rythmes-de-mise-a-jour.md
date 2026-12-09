---
id: "NOTE-V04-02"
title: "Séparer ingestion, indexation et apprentissage"
type: "note_operationnelle"
statut: "proposition"
date_creation: "2026-12-09"
volume: "V04"
pages_pdf: [65, 73]
---

# Séparer ingestion, indexation et apprentissage

## Cinq opérations
L’ingestion reçoit les documents et observations, vérifie source, droits, schéma, fraîcheur et anomalies, puis peut placer une arrivée en quarantaine. Le rafraîchissement des index rend consultables les seules données qualifiées, avec invalidation des éléments périmés et conservation des versions utiles. Ni l’une ni l’autre de ces opérations ne change les poids du modèle de langage.

L’apprentissage incrémental est réservé à des modèles explicitement conçus pour des mises à jour bornées. Il demande cible connue, limites de variation, fenêtre de contrôle et possibilité de gel. Le réentraînement par lots produit un candidat depuis une DV figée. Une adaptation LoRA est une option à évaluer, pas une conséquence automatique de l’accumulation documentaire.

Le préentraînement complémentaire ou depuis zéro est un investissement de recherche séparé. Son lancement suppose lacune démontrée, corpus autorisé, cible mesurable et budget complet. Posséder davantage de documents ne suffit pas à le justifier.

## Déclenchement prévu
Les observations difficiles seraient examinées régulièrement, mais une cadence de revue n’imposerait aucune campagne d’entraînement. La décision dépendrait d’un défaut mesuré, de labels qualifiés et d’une enveloppe. Les tests de rétention vérifieraient les capacités antérieures après adaptation. Une correction de source, un recalcul ou un changement d’index peuvent être plus appropriés qu’une modification des poids. Les tâches de ce volume doivent rendre cette décision explicite et traçable.

## Sources

[PDF p. 65](../../../sources/pdf/p065.md), [PDF p. 73](../../../sources/pdf/p073.md)

## Navigation

[Accueil de l’exécution](../../../README.md) · [V04](../README.md)
