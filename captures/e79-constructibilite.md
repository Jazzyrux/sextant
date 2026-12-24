# Étape 79 — constructibilité parcellaire : preuves et limites

- Date des relevés : **2026-12-24** (UTC).
- Publication unique : **`atlas-etape79-prod-20261224a`** (prod `https://sextant-application-wgbp6l.freebuff.site`, déployée le 2026-12-24T10:57:56Z, publiée le 2026-12-24T10:58:00Z).
- Tête `main` de livraison code : `69b84531` (preuves ajoutées dans le commit suivant, sans nouvelle publication).
- Vérifications : `npm run build` OK (244 assets, 13 848 sources), `npm run lint:atlas` OK, `node --test` ciblé 75→79 : **22/22 verts**.

## 1. Précalcul hors requête (toutes communes)

Script : `scripts/atlas-constructibilite-build.mjs` (sources : archives GeoJSON gzip Etalab / DGFiP par commune, WFS GPU `wfs_du:zone_urba`). Sorties : `public/atlas/referentiels/constructibilite/agregat-<dept>.json`, fusionnées dans `constructibilite` de chaque pack `public/atlas/referentiels/officiel/officiel-<dept>.json` par `scripts/atlas-registres-build.mjs`.

| Mesure | Résultat au 2026-12-24 |
|---|---:|
| Départements précalculés | **108** (101 départements + 7 collectivités couvertes par l’API géo) |
| Communes avec agrégat parcellaire | **34 968** |
| Parcelles cadastrales comptées | **94 497 230** |
| Champs par commune | `total`, `medianeM2`, `maxM2`, `totalM2`, `auDessusSeuil`, `seuil` (3 000 m² par défaut), `echelle`, `source`, `url`, `date`, `error` |
| Zonage GPU précalculé | **départements 24 et 49 uniquement** : 474/503 communes publiées en 24, 170/176 en 49 ; répartition `U / AU / A / N` en parcelles et m² |
| Communes sans parcellaire exploitable | **98** : 92 en DROM-COM (975 ×2, 977, 984 ×5, 986 ×3, 987 ×48, 988 ×33) et 6 communes de métropole sans archive ou sans parcelle (Suzan 09304 HTTP 404, Île-de-Sein 29083 HTTP 404, Île-Molène 29084 HTTP 404, Bazentin 80059 aucune parcelle, Brouchaud 24066 et Thénac 24549 échec réseau au moment du relevé) ; erreur datée et écrite par commune |
| Paris, Lyon, Marseille | agrégat calculé par somme des archives d’arrondissements (75101–75120, 69381–69389, 13201–13216) le 2026-12-24 ; pas d’archive unique au code commune |

**Limite datée du précalcul zonage** : le WFS GPU par commune coûte 1 requête lourde par commune (ex. dept 24 : 31 355 polygones `zone_urba`, ~5 min pour 503 communes) ; la passe nationale parcelles a donc tourné en `--sans-zones` (marquée `zones: null`), et le zonage est précalculé pour 24 et 49 seulement. Pour toutes les autres communes, le zonage est lu **à la demande** par le détail parcellaire (WFS `wfs_du:zone_urba` sur l’emprise réelle des parcelles), avec cache R2 ; s’il n’est pas publié, la réponse dit « zonage non publié pour cette commune » avec la raison et le repli. Constat du 2026-12-24.

## 2. Réponse de métier et cache R2

- Module : `scripts/atlas-constructibilite.mjs` ; route Worker : `POST /api/ai/constructibilite` (`scripts/site-worker.mjs`, module ajouté au manifeste `site-deploy.json`).
- Budget propre ≤ 10 sous-requêtes/invocation, journal par source dans `comptes.journal`. Mesures prod sur Cherval : **6/10** à la première lecture (écriture R2), **1/10** au second appel (lecture cache R2), aucun appel cadastre/WFS/Géorisques/Géorisques ni pack relu hors cache.
- Cache : `env.AI_SESSIONS`, clé `atlas-constructibilite/detail/<code>.json` ; le détail complet n’est pas réécrit dans les assets.
- Échelle et source écrites dans chaque réponse : parcelle cadastrale (Etalab / DGFiP, archive communale, URL et date) et zone de règlement (API Carto GPU / IGN, WFS `zone_urba`, date `datvalid`/`gpu_timestamp`), ou raison datée si non publié.
- Contraintes réelles branchées (`scripts/build-contraintes.mjs`) :
  - **Monuments historiques** : Base Mérimée (POP, ministère de la Culture), points déjà consolidés `culture/merimee-*.json` rattachés au département par nom de commune (API géo) : 46 685 points lus, **42 447 rattachés**, 4 238 non rattachés (homonymie/absence), 103 départements ; abords testés à **500 m** du centroïde parcellaire, distance, source et date `writtenAt` écrites.
  - **Sites classés / inscrits** : jeu officiel « Sites classés inscrits » découvert sur data.gouv.fr, ressource shapefile téléchargée depuis l’URL de la ressource et géométries réelles analysées : **70 sites**, 70 placés, **4 départements** couverts ; pour les autres départements, la réponse dit datée (2026-12-24) qu’aucun site n’est publié dans ce référentiel national pour ce département (HTTP 404 sur `contraintes/sites-<dept>.json`).
  - **Géorisques** : API GASPAR `gaspar/risques?code_insee=<code>` lue par commune (liste des risques rattachée au centre de la commune, sans géométrie parcellaire — chemin et date écrits). Les polygones PPR ne sont pas utilisés pour exclure une parcelle : aucun rattachement parcellaire n’est inventé sans géométrie.
- Dimension `constructibilite` ajoutée au contexte décisif (`scripts/atlas-contexte-decisif.mjs`) à partir du seul agrégat du pack officiel : **zéro sous-requête réseau**.

## 3. Cas B2B réel : Cherval (24119) — la contrainte change la décision

- Preuve JSON : `captures/e79-cas-cherval.json` (générée par le module sur données réelles, complétée par l’appel prod).
- Preuves visuelles prod 390×844 : `captures/e79-dossier-cherval-390.png` (en-tête, parcellaire, zonage, changement de décision) et `captures/e79-dossier-cherval-candidats-390.png` (mini-carte candidates/contrainte et liste des candidates).

| Élément | Valeur |
|---|---|
| Commune | Cherval (24119), Dordogne |
| Parcellaire | 1 298 parcelles ; médiane 2 515 m² ; plus grand tènement 589 140 m² ; **609 parcelles ≥ 3 000 m²** ; 18 381 076 m² cadastrés |
| Zonage GPU publié | 145 parcelles U (126 872 m²) ; 0 AU ; 1 014 A (17 503 735 m²) ; 139 N (750 469 m²) ; 1 298 rattachées |
| Avant contrainte (classement) | **24119000ZP0103** — 6 218 m², zone UC, à 491 m du **château · Cherval (Dordogne)** |
| Contrainte | `monument_abords`, rayon 500 m, distance 491 m, source Base Mérimée (POP, ministère de la Culture), date 2026-12-15, chemin `/atlas/referentiels/contraintes/monuments-24.json` → **parcelle exclue** |
| Après exclusion | **24119000ZB0108** — 5 038 m², zone UC, éligible, retenue |
| Décision | « La meilleure parcelle 24119000ZP0103 est exclue : monument_abords château à 491 m (rayon 500 m) ; le choix se porte sur 24119000ZB0108. » |
| Budget | 6/10 sous-requêtes ; second appel prod : 1/10 (cache R2) |

## 4. Test 100 communes (graine neuve 20261226) + 30 DROM-COM

Script : `scripts/atlas-contexte-100-communes.mjs` — POST réel sur prod, 2026-12-24T11:01:36Z ; sorties `captures/e79-100-communes.json` et `captures/e79-100-communes.md`.

- **130/130 invocations OK**, 0 échec de requête, **budget max 10/10** respecté.
- `nbval` : urbanisme 194 / chantiers 986 / meteo 260 / politique 130 / saisonnalite **272 (130/130 communes, 30/30 DROM-COM)** / inegalites 142 (104/130) / **constructibilite 236 (130/130, 30/30 DROM-COM)** / eau 240 / projections 597.
- Seule dimension encore trouée : `inegalites` 26 communes (DROM-COM, FiLoSoFi non diffusé) avec **raison datée du 2026-12-24** et sources essayées écrites ; aucune valeur inventée.
- Échecs par source : Vigilance `TOKEN_ABSENT` (130, jeton Météo-France absent, pas de nouvel appel) ; Bison Futé HTTP 525 (9 + 3 reprises bornées) avec repli régional ; GPU HTTP 20 sur Château-Chinon (Ville) (1).

## 5. Restes étape 78 fermés

- **Saisonnalité — 4 communes sans série** : Saint-Martin (97801), Saint-Barthélemy (97701), Îles Saint-Paul et Nouvelle-Amsterdam (98411), Archipel des Crozet (98413). Fermeture par **source réelle** : climatologie mensuelle **NASA POWER** (T2M, 12 mois + moyenne annuelle) au point géocodé quand la maille départementale Open-Meteo est absente. Vérifié en prod sur Saint-Martin : dimension `saisonnalite` = `partiel` avec fait NASA POWER, budget 9/10. Le test 130 ne trouve plus aucune commune sans saisonnalité.
- **Inégalités — 25 communes DROM-COM sans revenu** : FiLoSoFi n’est pas diffusé par l’INSEE pour ces territoires (Guadeloupe, Guyane, Saint-Barthélemy, TAAF, Polynésie, Nouvelle-Calédonie hors Martinique/La Réunion). La raison est désormais **datée** (`constat daté du 2026-12-24`) et liste les sources essayées (FiLoSoFi IRIS/commune/département, recensement INSEE, data.gouv.fr). Aucun revenu n’est inventé ; les 25 communes sont listées dans `captures/e79-restes-e78.md`.

## 6. Restes bloqués / non couverts (datés 2026-12-24)

| Sujet | État | Raison / chemin |
|---|---|---|
| Vigilance Météo-France | `TOKEN_ABSENT` | Aucun jeton `METEO_FRANCE_TOKEN` dans le Worker ; pas de nouvel appel, pas de nouveau compte. |
| Sitadel2 | bloqué jusqu’au 2026-12-30T07:45:00Z | Fenêtre d’appel non ouverte. |
| Zonage GPU précalcul national | partiel (24 et 49) | Coût WFS par commune trop élevé pour une passe unique ; lu à la demande avec cache R2 pour les autres, avec raison si non publié. |
| Cadastre DROM-COM sans archive | 92 communes | Archives Etalab absentes (HTTP 404) : 975, 977, 984, 986, 987, 988 ; blocage daté par commune dans le pack. |
| Paris / Lyon / Marseille en détail parcellaire | agrégat seulement | Pas d’archive communale unique (archives par arrondissement, > budget 10 en détail) ; agrégat précalculé par somme des arrondissements. |
| Sites classés/inscrits | 70 sites, 4 départements | Jeu national découvert sur data.gouv.fr limité à 70 sites ; pour les autres départements, absence dite datée. |
| Géorisques PPR géométriques | liste communale seulement | Pas de géométrie parcellaire rattachée sans polygone PPR vérifié ; les polygones PPR ne sont pas utilisés pour exclure une parcelle. |

## 7. Fichiers livrés

- Code : `scripts/atlas-constructibilite-build.mjs`, `scripts/atlas-constructibilite.mjs`, `scripts/build-contraintes.mjs`, `scripts/atlas-contexte-decisif.mjs`, `scripts/site-worker.mjs`, `scripts/atlas-registres-build.mjs`, `scripts/atlas-contexte-100-communes.mjs`, `public/atlas/ai-workspace.js`, `public/atlas/dossier-atelier.js`, `site-deploy.json`.
- Données : `public/atlas/referentiels/constructibilite/agregat-*.json` (17 Mo), `public/atlas/referentiels/contraintes/{monuments,sites}-*.json` + `index.json` (4,3 Mo), packs `public/atlas/referentiels/officiel/officiel-*.json` enrichis.
- Tests : `tests/atlas-etape79-constructibilite.test.mjs` (5 tests : exclusion/classement, zonage non publié, cache R2, agrégats + dimension, preuve Cherval), `tests/atlas-etape75-contexte-decisif.test.mjs` adapté (dimension conditionnelle).
- Preuves : ce fichier, `captures/e79-restes-e78.md`, `captures/e79-cas-cherval.json`, `captures/e79-dossier-cherval-390.png`, `captures/e79-dossier-cherval-candidats-390.png`, `captures/e79-100-communes.{json,md}`.
