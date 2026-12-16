---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "ATLAS — étape 5 : audit général des couches et preuves de localisation"
type: best_practice
notes: "[[CONTEXTE]], [[INDEX]]"
source: "scripts/atlas-derive-points.mjs; scripts/atlas-read-complete.mjs; tests/atlas-derive-points.test.mjs; tests/atlas-read-complete.test.mjs"
statut: apprentissage
---

# ATLAS — étape 5 : audit général des couches et preuves de localisation

Audit général chiffré des 126 couches de `public/data/layers/` et application des règles de preuve de l’étape 5.

- Couches dérivées : les 8 couches (`sanctions` 19 635/19 635 en 15 points, `sanctions-uk` 6 475/6 475 en 23 points, `sanctions-eu` 6 443/6 443 en 70 points, `statistical-observations` 15/15, `disease-outbreaks` 3 208/3 212 en 201 points avec 4 blocages OMS nommés, `displacement` 6 196/6 198 en 303 points avec 2 blocages nommés et 160 replis pays d’asile sur 162 fiches sans point d’origine, `gps-jamming` 48 631/48 631 en 48 631 points H3, `satellites` 11/11) portent toutes une preuve complète ; `derived.blocked` est chiffré.
- OMS : les 4 fiches bloquées à l’étape 4 (TSE 1997, SARS multi-pays 2003, Surveillance Standards 1997, H5N1 épidémiologie 2006) ont été relues sur leur page officielle ; aucune ne nomme de pays, lieu ou zone unique. Elles restent bloquées avec une cause nommée incluant « page OMS relue », sans pays ni point inventé (`STEP5_POLICY = step5`).
- Déplacement : le lookup des pays d’asile est normalisé mais reste exact (`Rep.` -> `Republic`, parenthèses retirées, pas de correspondance par sous-chaîne) pour éviter les faux appariements ; une fiche sans point d’origine est repliée sur le centre du pays d’asile avec une preuve explicite (`fallback: true`, `origin`, `originIso`, précision « pays d’asile, pas le pays d’origine »). 160 fiches repliées, 2 bloquées (Serbia and Kosovo: S/RES/1244 (1999) non reconnu comme pays unique).
- `gps-jamming` : `count` corrigé à 48 631, égal au nombre de cellules H3 posées.
- `minerals` : 304 632 lignes MRDS lues, 304 621 points posés (dont 8 lignes sans coordonnée mais avec pays publié, posées au centre du pays via Natural Earth avec preuve complète), 11 blocages nommés (pays vide), 19 lignes sans coordonnée dont 8 dérivées.
- Autres couches : les couches agrégées (`fr-ban-adresses`, `fr-cadastre-parcels`, `fr-dvf-sales`, `statistical-observations`, `gps-jamming`) ne sont pas des objets sans point ; les géométries manquantes restent signalées (9 canaux sans géométrie OSM 410, Loire sans géométrie) ; les couches Wikidata/globales et régionales publient des compteurs agrégés d’objets sans coordonnée (objets source non conservés, causes nommées) ; `fr-georisques-risks` porte 1 zone ponctuelle au point (0,0) à signaler.
- Vérifications : 28 tests ciblés verts (dont nbval 100/100 sur 8 couches + minerals), lint:atlas, check:boundaries, build, 46 tests MCP et `apprentissages-index --check` verts. Index des couches mis à jour pour les 9 couches touchées.
