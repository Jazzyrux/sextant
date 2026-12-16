---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "ATLAS — ESPN : résoudre une équipe par alias Wikidata avant les alias dérivés"
type: piege
notes: "[[INDEX]], [[CONTEXTE]]"
source: "public/atlas/place-sheet.js ; tests/atlas-place-sheet.test.mjs ; recette navigateur Groupama et Beaujoire 2026-12-16"
statut: apprentissage
---

# ATLAS — ESPN : résoudre une équipe par alias Wikidata avant les alias dérivés

ESPN search v2 renvoie 0 équipe pour « Olympique Lyonnais » ou « FC Nantes » ; la requête « Lyon » renvoie Lyon (id 167, fra.1) et OL Lyonnes (19256, fra.w.1), la requête « lyonnais » renvoie Hauts Lyonnais (18101) qui ne doit pas être choisi pour le Groupama Stadium. teamQueries place les alias Wikidata (props aliases, ex. Lyon, O. Lyonnais) avant les dérivés du libellé et ignore les alias sans jeton (OL, FCN). Groupama Stadium (Q28494154) : Lyon id 167, prochain match Le Mans 03/01/2027 14:00 UTC, classement rang 4 / 23 pts / 14 joués, derniers résultats ; Stade de la Beaujoire : Nantes id 165, prochain match Dijon 02/01/2027 18:00 UTC, classement rang 12 / 17 pts / 15 joués. nbval espn-evenements 100/100 et espn-classements 100/100.
