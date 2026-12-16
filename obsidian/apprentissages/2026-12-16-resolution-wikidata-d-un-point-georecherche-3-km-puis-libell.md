---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "Résolution Wikidata d’un point : géorecherche 3 km puis libellé exact, rejeter les homonymes éloignés"
type: best_practice
notes: "[[INDEX]], [[CONTEXTE]]"
source: "public/atlas/place-sheet.js (resolveWikidata, resolveWikipedia) ; tests atlas-place-sheet.test.mjs ; recette 20 points graine 20261217"
statut: apprentissage
---

# Résolution Wikidata d’un point : géorecherche 3 km puis libellé exact, rejeter les homonymes éloignés

Sur 20 communes tirées au hasard (graine 20261217), la géorecherche Wikidata à 400 m puis 1 500 m renvoyait des homonymes (monument aux morts, boulodromes, terrain de bicross) ou la mauvaise commune (Vert en Yvelines au lieu de Vert dans les Landes, homonyme distant de 600 km via wbSearch sans coordonnées). Correction dans resolveWikidata : géorecherche à 3 000 m, chargement léger des 30 premiers candidats pour le libellé, acceptation d’un libellé exact/préfixe et rejet des entités sans coordonnées ou à plus de 60 km ; le repli wbSearch charge les entités complètes pour comparer P625. Résultat sur l’échantillon : 20/20 identités correctes (ex. Montembœuf Q1371244, Saint-Julien Q765366, Boissy-Fresnoy Q1098866, Vert Q2392680) et 20/20 pages Wikipédia cohérentes (rejet de « Julien de Saint Jean » acteur).
