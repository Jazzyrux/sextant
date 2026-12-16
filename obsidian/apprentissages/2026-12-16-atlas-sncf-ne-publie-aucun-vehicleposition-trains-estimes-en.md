---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "ATLAS — SNCF ne publie aucun VehiclePosition : trains estimés entre arrêts avec le GTFS statique découvert"
type: fait_verifie
notes: "[[INDEX]], [[CONTEXTE]]"
source: "public/atlas/place-sheet.js ; scripts/site-worker.mjs ; scripts/place-nbval.mjs ; recette navigateur 2026-12-16"
statut: apprentissage
---

# ATLAS — SNCF ne publie aucun VehiclePosition : trains estimés entre arrêts avec le GTFS statique découvert

Le jeu SNCF (Réseau SNCF TGV, Intercités et TER) ne contient que alerts et trip-updates, 0 VehiclePosition. La fiche collecte les feedResults GTFS-RT, télécharge le GTFS statique découvert dans le même jeu via le relais /api/atlas/gtfs (allowlist eu.ftp.opendatasoft.com/sncf/plandata/*.zip et www.data.gouv.fr/api/1/datasets/r/<uuid>), lit stops.txt dans le navigateur (DecompressionStream deflate-raw) et estime les positions en cours de trajet par interpolation linéaire entre l’arrêt de départ et l’arrêt suivant, avec retard et destination ; 8 426 arrêts localisés, 2 flux lus (17 779 arrêts, 1 977 courses). Le blocage VehiclePosition reste déclaré chiffré : 0 flux de positions sur 2 ressources, 901 trains estimés. Test Gare de Lyon : 54 passages, 3 retards > 0, max 1800 s ; Part-Dieu : 141 passages, 4 retards > 0, max 600 s. nbval gtfsrt-sncf-trains 100/100 (population 15 785 segments).
