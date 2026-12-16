---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "Étape 6 ATLAS : chaque objet sans coordonnée reçoit un point dérivé et une preuve complète"
type: fait_verifie
notes: "[[INDEX]], [[CONTEXTE]]"
source: "node --test tests/atlas-step6.test.mjs (4 verts) ; node --test tests/atlas-derive-points.test.mjs tests/atlas-read-complete.test.mjs (28 verts) ; npm run build (vert)"
statut: apprentissage
---

# Étape 6 ATLAS : chaque objet sans coordonnée reçoit un point dérivé et une preuve complète

Les 5 couches Wikidata/globales sont reconstruites depuis query.wikidata.org en lots POST avec cache .gev/step6/wikidata : P625 sinon P17 (centre Natural Earth) sinon P131 (P625 du lieu administratif) sinon zone publiée de la classe ; chaque point porte qid, proof et proofs[]. Les 10 couches régionales ajoutent les objets sans géométrie sur le centroïde des points publiés de la collectivité avec la mention « point de zone, pas l’objet » ; une source partagée (stations microclimat de Bâle) n’ajoute ses objets manquants qu’une fois, dans la couche qui en porte déjà le plus. Les scripts sont scripts/atlas-step6-wikidata.mjs, atlas-step6-regional.mjs, atlas-step6-lines.mjs et atlas-step6-georisques.mjs ; tests/atlas-step6.test.mjs vérifie nbval 100/100 et les preuves.
