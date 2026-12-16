---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "Étape 8 ATLAS : audit France des 126 couches, corrections et trous nommés"
type: fait_verifie
notes: "[[INDEX]], [[CONTEXTE]]"
source: "node --test tests/atlas-step8.test.mjs tests/atlas-step6.test.mjs tests/atlas-step7.test.mjs src/layers/worldFeeds/lignesDecoupees.test.mjs src/layers/railsJourneys.loaded.test.mjs services/pipeline/geometry/lineLayers.test.mjs services/pipeline/atlas/releves.test.mjs services/pipeline/atlas/france/*.test.mjs services/pipeline/qualificationSnapshot.test.mjs services/pipeline/qualification.fiches.test.mjs ; npm run lint:atlas ; npm run check:boundaries ; npm run build ; node --test mcp/sextant-3d/*.test.mjs ; node mcp/sextant-3d/apprentissages-index.mjs --check"
statut: apprentissage
---

# Étape 8 ATLAS : audit France des 126 couches, corrections et trous nommés

Audit des 126 couches de `public/data/layers/` : 33 couches portent des objets
français réels, 92 n'en portent aucun, `ckan-swiss` a 207 faux positifs autour
de Genève (points suisses dans le polygone Natural Earth 1:10m). Aucune
géométrie invalide, aucune ligne tronquée, aucun écart `vertices`/`parts`.

Corrections : manifeste `france-georisques.parts.json` restauré depuis les 13
morceaux (116 206 zones, 255 228 297 o, sha256 par morceau, exception
`.gitignore`) ; `france-rail` sourceUrl corrigée vers
`troncon_de_voie_ferree` et contrôle d'égalité exacte (104 400 tronçons) ;
`trajets` passe de 2 073 à 2 098 arcs français (36 936 couples) par
complément de 4 aéroports absents d'OpenFlights (MLH, CFK, MCM, TZL) lus dans
OurAirports `airports.csv`, avec preuve URL/extrait/lieu/précision/chemin dans
`data/france/trajets-completions.json` et sur chaque arc complété ; DVF
`fr-dvf-sales` métadonnées 2021–2026 et `france-dvf/index.json` `ok:true` ;
fiches `fr-ban-adresses`, `fr-cadastre-parcels`, `fr-gtfsrt-vehicles`,
`fr-georisques-risks` republiées à l'identique dans les deux copies, index
sha256 mis à jour, `cadastre-fiche.mjs` lit l'index ; doc Géorisques
`count=54 439` mailles / `zones=380 033`.

Trous nommés : `france-waterways` (IGN 155 748 sections, échantillon 5 000 =
45 841 319 o compacts, ≈1,43 Go), `france-lakes` (992 259, ≈1,01 Go),
`france-roads` (20 569 083, ≈6,78 Go) — sources ouvertes HTTP 200 Licence
Ouverte 2.0, bloquées par le volume face au plafond de 120 Mo ; aucune couche
de limites linéaires France ; DVF 492 418 ventes sans coordonnée publiées par
commune (jamais à 0,0) et 57/67/68/976 absents de la source ; cadastre 975
archive 404 ; BAN points exacts dans magasin `.gev` non versionné absent de ce
workspace ; 861 lignes OpenFlights sans aéroport localisé (aucune française) ;
35 bases, 56 waterways, 3 accelerators, 1 trade-route français dérivés au
centre pays P17 avec preuve (règle étape 6). Scripts `fetch-france-lines.mjs`,
`fetch-trajets.mjs`, `cadastre-fiche.mjs`, `dvf-assembler.mjs`,
`dvf-morceaux.mjs` corrigés ; test `tests/atlas-step8.test.mjs` ; tableau
complet dans `docs/france/AUDIT-ETAPE-8.md`.
