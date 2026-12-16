---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "Autour et Liens : rendre cliquables les lieux réels proches des couches déclarées et de Wikidata"
type: best_practice
notes: "[[INDEX]], [[CONTEXTE]]"
source: "public/atlas/place-card.js (nearbyPlacesFromLayers) ; public/atlas/place-sheet.js (renderAround, renderLinks, attach) ; recette 20 points graine 20261217"
statut: apprentissage
---

# Autour et Liens : rendre cliquables les lieux réels proches des couches déclarées et de Wikidata

Les couches déclarées contenaient des lieux réels proches (BAN, équipements, pharmacies, gares, etc.) mais la fiche ne les exposait pas dans Liens et Wikidata était limité à 700 m. Correction : place-card expose _plReady/_plNearbyPlaces à partir des enregistrements géolocalisés des couches lues (1 500 m), place-sheet fusionne avec Wikidata (3 000 m) et les aéroports (25 km), déduplique, puis affiche les mêmes boutons data-ps-open dans Autour et dans Liens (12 lieux max dans Liens). Recette sur 20 points : 7 à 40 lieux proches proposés par point (total 290 en Autour, 209 boutons dans Liens), 40/40 liens testés au clic ouvrent une fiche valide (nom attendu, 6 onglets).
