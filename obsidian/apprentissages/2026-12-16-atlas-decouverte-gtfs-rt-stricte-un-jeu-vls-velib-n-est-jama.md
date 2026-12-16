---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "ATLAS — découverte GTFS-RT stricte : un jeu VLS/Vélib n’est jamais candidat pour une gare"
type: best_practice
notes: "[[INDEX]], [[CONTEXTE]]"
source: "public/atlas/place-sheet.js ; tests/atlas-place-sheet.test.mjs ; recette navigateur 2026-12-16 ; nbval gtfsrt-sncf-trip-updates 100/100 et gtfsrt-sncf-trains 100/100"
statut: apprentissage
---

# ATLAS — découverte GTFS-RT stricte : un jeu VLS/Vélib n’est jamais candidat pour une gare

isGtfsRt accepte seulement les formats gtfs-rt/gtfsrt/protobuf (ou other/vide avec gtfs-rt, gtfsrt ou protobuf dans titre/URL) et rejette csv, json, geojson, zip, gbfs, xml, shp, gtfs, netex, siri, pdf, web. discoverGtfsFeeds classe avec les profils rail/transit : exclusion des jeux VLS/vélo/GBFS/autopartage pour une gare ou un arrêt, rail-only en transit, bonus opérateur (SNCF) et lieu. Recette Gare de Paris Gare de Lyon (code gestionnaire 87686006) : jeu « Réseau SNCF TGV, Intercités et TER » retenu (2 ressources GTFS-RT alerts + tripUpdates), 54 passages, 3 retards (max 30 min), 1 annulation, 901 trains estimés dont 110 dessinés dans 80 km ; Lyon Part-Dieu (87723197) : 141 passages, 4 retards (max 10 min), 4 annulations, 908 trains estimés dont 84 dessinés. Catalogue : 416 ressources GTFS-RT strictes contre 442 avec l’ancien filtre qui lisait csv/json/gbfs de Vélib.
