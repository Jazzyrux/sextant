---
date: 2026-12-23
session: "ATLAS étape 62 — simulations vraies 7313222726db7432d79f4b14"
sujet: "Simulation ATLAS multi-couches zone-flux : limite Worker ~20 sous-requêtes, repli local et ciblage DVF/Géorisques"
type: piege
notes: "[[INDEX]]"
source: "commits 60d05df3..0b5553ba ; local /tmp/e62-count.mjs 84 -> 20 appels ; prod /api/atlas/simulation?cas=ATL-05223"
statut: apprentissage
---

# Simulation ATLAS multi-couches zone-flux : limite Worker ~20 sous-requêtes, repli local et ciblage DVF/Géorisques

Mesuré en prod sur ATL-05223 (scoring_risque, Dijon) : une invocation Worker échoue dès ~20 sous-requêtes (« Too many subrequests by single Worker invocation »). Consommations constatées pour une commune : DVF 5 millésimes × 11 communes voisines = 55 fichiers, Géorisques WFS 9 familles + capacités = 10, Melodi 13, résolution communes 3, assets catalogue 2, soit 84 appels -> 503. Correctifs : (1) sous 0,05 deg², DVF cible la commune la plus proche du centre de la bbox (6 appels) et garde 3 millésimes récents ; (2) la résolution des communes est mise en cache 60 s par bbox (partagée DVF/population) ; (3) population passe par geo.api.gouv.fr (INSEE officiel) en source primaire (1-2 appels) avec repli Melodi ; (4) en zone communale, Géorisques lit d'abord le jeu local daté /data/layers/fr-georisques-risks.json (1 asset) au lieu des 10 appels WFS ; (5) la simulation utilise le même repli local /data/layers que la route zone-flux. Résultat en ligne : ATL-05223 200 en 5-11 s, score 83,2, 51 mailles ; ATL-00310 200 en 6-38 s, score 35,9, 30 mailles, identique sur deux appels. Piège lié : ctx.exports est absent (sans-exports) dans une invocation HTTP directe de prod, donc AtlasSiteLoopback n'y fonctionne pas ; le binding ne marche que dans le chat IA.
