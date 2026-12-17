---
date: 2026-12-17
session: "freebuff/5220083374105c0ee33de59c"
sujet: "ATLAS étape 27 — cadastres thématiques et catalogues ODS globaux"
type: piege
notes: "[[INDEX]], [[CONTEXTE]]"
source: "Étape 27 : src/layers/atlas/sourcesMonde.js (filtres cadastre, score ODS global, in_bbox) ; source live Wimmera/Genève/Bâle ; tests ciblés 45/45."
statut: apprentissage
---

# ATLAS étape 27 — cadastres thématiques et catalogues ODS globaux

La découverte dynamique de cadastres doit rejeter les registres thématiques ou historiques (cadastre des risques, viticole, cadastre technique du sous-sol/CTSS, chaudières, forêts, parcelles 15xx-19xx) et les registres d'autorités d'urbanisme : le simple mot « cadastre » ou « parcelles » ne prouve pas des parcelles légales courantes. Un catalogue Open Data Soft global (data.opendatasoft.com, hors portail P8402 local) doit citer le territoire ou le pays du cas, sinon un jeu frontalier d'un autre pays (Sitadel France) est compté dans une bbox suisse élargie. En ODSQL v2.1, le comptage spatial exact s'écrit in_bbox(field, sud, ouest, nord, est) ou within(geo_shape, geom'POLYGON(...)'), pas within_box. Un service qui répond 403 ou un WMS visuel n'est pas compté : le blocage reste nommé et chiffré objetsLus=0.
