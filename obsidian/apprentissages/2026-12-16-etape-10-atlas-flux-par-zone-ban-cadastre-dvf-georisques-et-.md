---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "Étape 10 ATLAS : flux par zone BAN, cadastre, DVF, Géorisques et découverte générique par pays"
type: fait_verifie
notes: "[[INDEX]], [[CONTEXTE]]"
source: "node --test tests/atlas-etape10-zone-flux.test.mjs ; npm run lint:atlas ; npm run check:boundaries ; npm run build ; node mcp/sextant-3d/apprentissages-index.mjs --check"
statut: apprentissage
---

# Étape 10 ATLAS : flux par zone BAN, cadastre, DVF, Géorisques et découverte générique par pays

Les grosses couches françaises encore servies par des fichiers sont passées en flux par zone sans supprimer les replis locaux. Routes /api/atlas/zone-flux et /api/atlas/zone-sources branchées dans le Worker et atlas-http. BAN : WFS data.geopf.fr, FeatureType « Base Adresse Nationale » choisi par titre dans GetCapabilities, bbox lon/lat, une page pour 474 adresses (316 951 o, 251 ms). Cadastre : base Etalab lue dans l’annuaire data.gouv.fr, communes par Admin Express WFS (titre), arrondissements geo.api filtrés par intersection polygone/bbox ; Paris 1er 10 parcelles / 1 page / 970 135 o / 1 083 ms, zone 2 arrondissements 457 parcelles / 2 pages / 2 015 289 o / 4 885 ms. DVF : millésimes lus dans l’index files.data.gouv.fr, fichiers CSV par millésime et commune, 5 millésimes × 2 communes = 10 fichiers pour 139 ventes / 3 114 244 o / 9 753 ms, 50 lignes sans coordonnée comptées unplaced, 404 de 75056 remontés dans missingYears puis arrondissements. Géorisques : WFS www.georisques.gouv.fr, 9 familles découvertes par titres dans GetCapabilities, bbox lat/lon, OUTPUTFORMAT geojson subtype, 41 objets / 9 pages (1 par famille) / 604 513 o / 6 508 ms. Cache court TTL 5 min 24 entrées, hit 0 ms ; plafonds 20 000 objets, 20 pages, 32 Mo, 32 communes, erreurs ZoneFluxError chiffrées. Découverte générique : EU Hub search avec filters=dataset et facets country, sondes WFS GetCapabilities puis OGC API landing+/collections, filtre bbox, aucun pays/typeName en dur ; mesure France bbox métropole limit 30 maxProbes 8 : 2 sources WFS, 61 223 résultats dont 30 examinés, 17 candidats dont 8 sondés, blocages chiffrés. Tests tests/atlas-etape10-zone-flux.test.mjs : 11/11, nbval 100/100 sur chacune des 4 couches, preuve une page utile par couche ; lint, boundaries et build verts. Docs docs/france/FLUX-ZONE.md.
