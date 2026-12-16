---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "ATLAS — dérive des points : zéro table figée, pays Natural Earth et géocodage Nominatim"
type: best_practice
notes: "[[INDEX]], [[CONTEXTE]]"
source: "scripts/atlas-derive-points.mjs, services/pipeline/cataloguePoint.mjs, tests/atlas-derive-points.test.mjs ; node --test, lint:atlas, check:boundaries, build"
statut: apprentissage
---

# ATLAS — dérive des points : zéro table figée, pays Natural Earth et géocodage Nominatim

Règle du propriétaire : zéro table figée dans le code. `scripts/atlas-derive-points.mjs` n’a plus ni `CITIES`, ni `ZONES`, ni `ALIAS`, ni `NAME_ALIAS`, ni `AUTHORITY`, ni liste manuelle de petits pays.

Dérivation :
- pays : Natural Earth 1:110m (nom, nom officiel, nom français, variantes `NAME_*`, ISO2/ISO3, `LABEL_X/Y`) + paquet local Natural Earth 1:10m lu à l’exécution pour les petits États et territoires (260 features), centre de forme calculé depuis la géométrie si absent ; codes ISO matchés sur tokens séparés pour éviter les collisions (Kosovo `KOS`/`XK`, Serbie `SRB`, `ADM0_ISO` retiré des alias) ;
- villes et zones des titres ou programmes : géocodage Nominatim à l’exécution avec cache persistant `.gev/pipeline/atlas/geocode-cache.json`, 1 requête/s, `accept-language: en`, validation stricte des types ; zone non résolue = blocage chiffré avec cause, jamais de point inventé ;
- siège d’autorité : pays ou adresse publiés par la source, sinon géocodage de l’organisation ou de l’adresse ; aucune table de siège ;
- preuve sur chaque point : `derived: true`, `basis: pays-derive|point-derive`, `proof: {kind, text, geocoder, matched, precision, source}` ; jamais `point-lu`.

Blocage restant : UE, la source ne publie que « European Union » sans pays ni adresse et Nominatim ne renvoie que railway/residential ; 778 fiches de programmes globaux restent bloquées avec cause, sans forcer la Belgique.

Mesure : sanctions 19 635 posés / 15 points / 0 bloqué ; sanctions-uk 6 475 / 23 / 0 ; sanctions-eu 5 665 / 24 / 778 ; observations statistiques 15 / 15 / 0 ; OMS 2 633 / 162 / 579 (363 sans lieu nommé, 91 Middle East, 47 West Africa) ; displacement 6 198 / 303 / 0 ; gps-jamming 48 631 / 48 631 / 0 ; satellites 11 / 11 / 0. nbval 100/100 sur les 8 couches touchées, 7 tests ciblés, tests CKAN et MCP verts, lint:atlas, check:boundaries et build verts.

Piège : `matchAuthorityCountry` doit ignorer un champ générique comme « Sanctions » (il géocodait en Ukraine) et les abréviations pointées (`U.S.`) doivent être reconnues ; le géocodeur doit refuser les types railway/residential pour un siège d’autorité.
