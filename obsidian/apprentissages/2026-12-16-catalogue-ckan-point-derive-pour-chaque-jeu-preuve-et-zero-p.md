---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "Catalogue CKAN : point dérivé pour chaque jeu, preuve et zéro point (0, 0)"
type: best_practice
notes: "[[INDEX]], [[CONTEXTE]]"
source: "commit 0f9aa8bc ; services/pipeline/cataloguePoint.mjs, services/pipeline/ckanCatalogue.mjs, public/atlas/live-datasets.js ; node --test services/pipeline/ckanCatalogue.test.mjs tests/atlas-inventory.test.mjs"
statut: apprentissage
---

# Catalogue CKAN : point dérivé pour chaque jeu, preuve et zéro point (0, 0)

Règle du propriétaire : aucune donnée localisable ne doit rester hors carte faute de coordonnées.

Inventaire mesuré le 2026-12-14 sur le manifeste CKAN en ligne (ckan-catalogue/2, 167 406 entrées, 18 couches, 96 morceaux) : 63 220 entrées avec un point valide, 104 186 entrées sans point réel (toutes point (0, 0), objects = 0, basis point-lu). Cause : dans catalogueEntryOf, Number(null) === 0 puis Number.isFinite(0) publiait (0, 0).

Correction : validCoordinates rejette null, les valeurs vides, les nombres non finis, hors bornes et (0, 0). Un jeu sans point reçoit un point dérivé avec preuve : nom ou adresse extrait des champs structurés (extras, spatial, éditeur local, titre) puis géocodé par Nominatim (OpenStreetMap), géocodeur mondial sans table de villes ; le pays (countrycodes), le type de résultat, l’importance et les mots du titre/éditeur/couverture désambiguïsent un homonyme, sinon le repli est le centre du pays Natural Earth 1:10m marqué « approximatif — centre du pays ». Un pays inconnu sans lieu donne un blocage chiffrable (cause + needed), jamais un point inventé. Un point dérivé n’est jamais basis point-lu ; la fiche (live-datasets.js) affiche « Point dérivé (approximatif) » avec texte d’origine, géocodeur/forme et précision.

Mesure après dérivation sur les 167 406 entrées : 167 406 points posés (63 220 publiés + 16 678 géocodés + 87 508 centre pays), 0 bloqué ; nbval 1 753/1 753 (100/100 sur chaque couche de ≥100 entrées, 53/53 sur ckan-santa-monica) et vérification exhaustive 104 186/104 186 points dérivés valides. Tests ciblés 60/60, lint:atlas, check:boundaries et build verts.

Piège : Photon a refusé les connexions après un lot parallèle ; Nominatim impose 1 requête/seconde (limiteur global dans geocodeCatalogueLocations, cache JSON). Le cache de géocodage doit être sauvé APRÈS le step « Morceaux du catalogue » dans le workflow, sinon il ne survit pas au passage suivant (step cache déplacé).
