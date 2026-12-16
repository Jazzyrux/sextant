---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "Wikidata geosearch : un score plancher de proximité suffit à associer une entité sans rapport"
type: piege
notes: "[[INDEX]], [[CONTEXTE]]"
source: "public/atlas/place-sheet.js (resolveWikidata) ; recette arrêt SETRAM 2026-12-16"
statut: apprentissage
---

# Wikidata geosearch : un score plancher de proximité suffit à associer une entité sans rapport

Dans resolveWikidata, le score d'un candidat géosearch ajoutait 1 - distance/400 (jusqu'à 1) et le seuil d'acceptation était 0.7 : n'importe quelle entité proche sans aucun mot en commun passait, par exemple l'arrêt de tram SETRAM 1057 au Mans (48.0061, 0.1996) était associé au tribunal d'instance du Mans Q56223009. Correction : conserver matchScore (recouvrement de jetons), exact et hint ; accepter si exact, hint > 0, ou score >= 0.7 avec matchScore >= 0.25 ; repli distance <= 80 m seulement si matchScore >= 0.5. Après correction l'arrêt n'a plus d'entité Wikidata (identité = mode tram + code arrêt), et les fiches gare/stade/aéroport nommées résolvent toujours leur entité.
