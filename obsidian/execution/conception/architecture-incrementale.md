---
id: "DESIGN-ARCH"
title: "Architecture incrémentale et données à grande échelle"
type: "conception_transverse"
statut: "proposition_nouvelle"
date_creation: "2026-12-09"
---

# Architecture incrémentale et données à grande échelle

Le code contient déjà des chemins SQLite et PostgreSQL ; l’audit ciblé demande de rapprocher leurs usages et leur raccordement avant de choisir un remplacement. Le besoin combine API, fichiers volumineux, flux et mises à jour de registres. La proposition est de séparer les responsabilités logiques avant de multiplier les services physiques. Les choix de moteurs restent à rapprocher de l’existant de Sextant et à mesurer sur un jeu représentatif. Aucun moteur supplémentaire n’est installé par ce document.

## Plan de contrôle

Un catalogue de sources décrit droits, fréquence, coût, territoire, état du connecteur et responsable. Un ordonnanceur décide quoi rafraîchir et pourquoi. Un registre de schémas et de versions rend les transformations traçables. Le cockpit reçoit des signaux utiles : source en retard, schéma modifié, retrait demandé, coût anormal, contradiction ou donnée manquante pour une décision active. Les agents proposent des changements ; les services de données appliquent les contrats déterministes.

## Plan des données

| Responsabilité | Contrat attendu | Choix de réalisation à évaluer |
| --- | --- | --- |
| Archives brutes | Fichier d’origine, empreinte, manifeste, version, droits | Stockage objet et formats ouverts adaptés au volume |
| Référentiel opérationnel | Identités, relations, états courants et versions nécessaires | Base relationnelle avec capacités spatiales si requises |
| Analyses massives | Scans, agrégats, partitionnement, historique reproductible | Fichiers colonnaires et moteur analytique selon la charge |
| Recherche | Rappel, filtres, index lexical et éventuellement sémantique | Index dérivé reconstructible |
| Carte | Niveaux de détail, tuiles, cache, mises à jour localisées | Service de diffusion distinct du référentiel |
| Graphes de relations | Provenance, identité et traversées réellement utiles | Tables ou moteur dédié seulement après mesure |

Un stockage unique peut suffire au premier pilote si les contrats sont préservés. Une architecture composée devient utile lorsque les charges mesurées le justifient. Un index vectoriel ne remplace pas les identifiants d’entreprise, la géométrie, la temporalité ou les droits.

## Ingestion d’un registre d’entreprises

1. Inventorier la licence, la version, la date d’effet et le mécanisme officiel de mise à jour.
2. Télécharger un instantané permis vers une zone de réception avec empreinte et journal.
3. Contrôler encodage, schéma, nombre d’enregistrements, clés et doublons avant transformation.
4. Construire une DatasetVersion ; conserver le fichier brut si les droits le permettent.
5. Appliquer les deltas, corrections et suppressions selon une clé stable et une règle idempotente. Un fichier manquant ne signifie pas à lui seul qu’une société a cessé son activité.
6. Mettre à jour la représentation consultable et les index dérivés dans une publication contrôlée.
7. Mesurer la fraîcheur et comparer les totaux à la source ; prévoir un rejeu et une restauration.

## Temporalité et contradiction

Conserver au minimum la date de l’événement ou de validité, la date de connaissance retenue (known_at) avec sa preuve, la date d’observation et la date d’ingestion lorsqu’elles sont disponibles. Tester une publication tardive et une correction rétroactive ; ne pas déduire known_at de la seule ingestion. Une requête historique doit annoncer si elle utilise ce qui était connu à l’époque ou la meilleure reconstruction actuelle. Relier les observations par identifiants ; isoler les correspondances incertaines ; conserver la possibilité de défaire une fusion d’entités. Une correction de source peut invalider une vue, une étude ou un modèle : le graphe de provenance guide la révision ciblée.

## Raffraîchir selon la valeur

Une fréquence uniforme gaspille le budget. Classer les sources par volatilité, retard toléré et importance pour les décisions actives. Préférer les deltas lorsque leur sémantique est fiable ; planifier les instantanés de réconciliation ; appliquer quotas, reprise sur erreur et limites par fournisseur. La prochaine source doit combler une lacune mesurable, pas seulement accroître le compteur d’API.

## Charge et coûts à mesurer

Mesurer octets bruts et transformés, amplification des versions, temps de parsing, coût d’un rafraîchissement, latence de recherche, volume de tuiles et taux de cache. Définir des jeux de charge représentatifs avant tout dimensionnement global. La démonstration de passage à l’échelle exige données, requêtes, concurrence et objectifs mesurés ; le nombre annoncé d’API n’en est pas une preuve.

[Atelier de conception](README.md)
