---
id: "NOTE-V01-06"
title: "Cockpit, objets et séparation des responsabilités techniques"
type: "note_operationnelle"
statut: "proposition"
date_creation: "2026-12-09"
volume: "V01"
pages_pdf: [9, 10, 11, 12]
---

# Cockpit, objets et séparation des responsabilités techniques

## Un dossier partagé entre vues
L’interface proposée organise objectif, possibilités, engagements, exécution et résultats autour d’une même mission. Carte, calendrier et graphe de dépendances sont des vues de ce dossier. Un partenaire ne reçoit que les éléments utiles à son engagement ; sa participation ne devrait pas exiger la divulgation de toutes ses marges ou de son calendrier.

## Noyau et exécution
Entreprise, établissement, actif, agent logiciel et droit de représentation restent distincts. La mission relie capacités, permissions, engagements, observations et preuves sans transformer l’un en garantie de l’autre. Les informations portent source, validité, acquisition, portée d’accès et statut déclaré, observé, calculé ou simulé.

Le candidat technique initial comprend une base principale, des documents, un moteur durable, quelques connecteurs et des calculs de contraintes. PostgreSQL et PostGIS sont des options à éprouver. L’état des tâches longues doit survivre au contexte du modèle. Les contenus externes restent des données et ne peuvent modifier les permissions. Les secrets seraient séparés par client et rôle. Un résultat simulé satisfaisant un ensemble de scénarios ne doit pas être présenté comme une probabilité calibrée de réussite réelle. Les composants supplémentaires attendront un besoin mesuré.

## Sources

[PDF p. 9](../../../sources/pdf/p009.md), [PDF p. 10](../../../sources/pdf/p010.md), [PDF p. 11](../../../sources/pdf/p011.md), [PDF p. 12](../../../sources/pdf/p012.md)

## Navigation

[Accueil de l’exécution](../../../README.md) · [V01](../README.md)
