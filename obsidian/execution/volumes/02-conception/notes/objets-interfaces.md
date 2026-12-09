---
id: "NOTE-V02-10"
title: "Contrats d’objets et interfaces entre volumes"
type: "note_operationnelle"
statut: "proposition"
date_creation: "2026-12-09"
volume: "V02"
pages_pdf: [39, 40, 41]
---

# Contrats d’objets et interfaces entre volumes

## Objets de passage
SourceCard décrit éditeur, URL, version, géographie, langue, schéma, fréquence, droits par usage, coût, limites et revue. ConnectorCard ajoute distribution, transport, protocole, permissions, destinations, tests, statut et retrait. DatasetVersion porte une transformation reproductible ; LayerSpec porte le produit visible ; Mission précise objectif, critères, mandant, accès, budget, échéance et arrêt. Une clôture peut être acceptée, partielle, refusée ou annulée.

Tous transportent le contrat commun : projet, propriétaire, version, statut, références de preuve, droits, pays, langue, dates, coût et revue. event_time ou valid_time restent distincts de known_at. Le manifeste ATLASAgentProposal est un schéma documentaire, pas une configuration OpenClaw prête à installer. Ses références doivent être résolues dans des services effectivement existants.

## Interfaces et décisions
Le laboratoire reçoit des versions figées et restitue ResearchBrief et ExperimentRun. ML reçoit des données autorisées pour un usage précis et restitue ModelCandidate et évaluations. La commercialisation reçoit coûts, couverture et niveaux de service à financer. STN-VENTURES consomme ces capacités dans des comptes distincts et retourne les traces autorisées. Ses informations privées ne deviennent pas automatiquement des données d’entraînement partagées. Les échanges internes peuvent répartir les coûts mais ne doivent pas gonfler le revenu externe consolidé. Les références techniques restent celles consultées historiquement, sans nouvelle vérification revendiquée.

## Sources

[PDF p. 39](../../../sources/pdf/p039.md), [PDF p. 40](../../../sources/pdf/p040.md), [PDF p. 41](../../../sources/pdf/p041.md)

## Navigation

[Accueil de l’exécution](../../../README.md) · [V02](../README.md)
