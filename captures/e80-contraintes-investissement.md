# Étape 80 — contraintes opposables et décision d’investissement : preuves et limites

- Date des relevés : **2026-12-24** (UTC).
- Dernière publication prod : **`atlas-e80-suite-sites-bbox-20261224d`** (URL `https://sextant-application-wgbp6l.freebuff.site`, `published: true`).
- Publications prod : 6 livraisons initiales (`...a` à `...f`) puis **5** pour la suite : `atlas-e80-suite-diag-georisques-20261224a` (sonde temporaire 404, retirée depuis), `e80suite-final-20261224a` (packs PPR + packs sites), `atlas-e80-suite-cadastre-cql-20261224b` (GeoPF refuse `bbox` + `CQL_FILTER` ensemble : HTTP 500 « mutually exclusive », retrait du bbox), `atlas-e80-suite-cadastre-contenance-20261224c` (filtre serveur `contenance >= seuil`), `atlas-e80-suite-sites-bbox-20261224d` (préconversion unique des polygones de sites + bbox : 66097 passe de 502 à 200 en 1,6 s).
- Vérifications locales : `npm run lint:atlas` OK, `npm run build` OK, tests ciblés 79→80 : **15/15 verts** (dont 5 nouveaux étape 80).

## 1. Contraintes opposables

- **PPR / zonages WFS Géorisques** : `lirePprWfs` découvre le jeu data.gouv, sélectionne la ressource portant le service Géorisques, lit les capacités WMS (couches `*APPROUV`), interroge le WFS `GetFeature` en GeoJSON sur l’emprise communale (bbox lat,lon), rattache par centroïde de parcelle, écrit source, date `dat_approbation`, géométrie et chemin. Test unitaire : PPR couvrant la parcelle → verdict `bloquee`, contrainte `ppr_approuve`, date 2020-01-10, chemin WFS ; parcelle hors PPR → `constructible`.
- **Verdicts par parcelle** : `constructible`, `constructible sous conditions`, `bloquee`, `contraintes_non_publiees`. Une source de contraintes absente ou illisible force « contraintes non publiées », jamais « libre » (test dédié).
- **Sites classés / inscrits** : crawl data.gouv multi-requêtes (24 ressources, shapefile/GeoJSON, fusion par département) → **5537 sites placés, 10 départements** (contre 70 sites / 4 départements à l’étape 79). 3 ressources régionales directes ont échoué (format HTML/SIGNA, Sigloire, Picto Occitanie) et restent écrites en erreur ; la couverture nationale n’est donc pas complète.
- **Précalcul GPU** : 108 départements précalculés pour le parcellaire ; le zonage GPU reste précalculé pour 24 et 49 seulement (passe `--sans-zones` nationale, lecture à la demande sinon). Blocage de coût inchangé (WFS GPU lourd par commune).

### Blocage prod daté (2026-12-24)

- Le Worker en production reçoit **HTTP 404** du service `https://www.georisques.gouv.fr/services` (capacités WMS/WFS) alors que le même appel passe depuis le VM (`curl` 200, 329 Ko / 683 Ko). Constat dans la réponse prod Cherval : `ppr.lu=false`, `note="HTTP 404"`, budget 9/10. En prod, les parcelles sans autre source concluante ressortent donc en « contraintes non publiées ».
- Conséquence : le cas Cherval prod montre les verdicts `contraintes_non_publiees` (PPR non lu), pas `constructible` ; le verdict `constructible`/`bloquee` est couvert par le test unitaire avec WFS simulé, pas observé en prod.

## 2. Cas B2B Cherval — trois tours réels (R2)

- Preuve JSON : `captures/e80-dossier-cherval-3-tours.json` — dossier 24119 Cherval, 3 tours, mémoire `R2 (lecture)`, date 2026-12-24.
- **Tour 1 — Recherche de terrain et verdict de contraintes** : décision **24119000ZB0108** (5038 m²) — meilleure parcelle éligible au seuil après contraintes
- **Tour 2 — Chiffrage réel et hypothèses explicites** : décision **24119000ZP0133** (4585 m²) — meilleure surface éligible dans l’enveloppe foncière [H] de 21 000 € ; foncier réel 20 357 €
- **Tour 3 — Fait nouveau et bascule de la décision** : décision **24119000ZB0108** (5038 m²) — meilleure surface éligible dans l’enveloppe foncière [H] de 21 000 € après le fait nouveau ; foncier réel 7 053 €
  - **Bascule** : 24119000ZP0133 → 24119000ZB0108 — fait nouveau : vente DVF 2025-10-02 (2025-273745) à 1.4 €/m² sur 66192 m², source DVF géolocalisées (DGFiP / data.gouv.fr) ; le foncier de 24119000ZB0108 devient 7 053 € et tient dans l’enveloppe [H] de 21 000 € (DVF géolocalisées (DGFiP / data.gouv.fr), 2025-10-02).
  - Tour 1 : HTTP 200, budget 0/10, blocages datés 0.
  - Tour 2 : HTTP 200, budget 5/10, blocages datés 0.
  - Tour 3 : HTTP 200, budget 2/10, blocages datés 0.
- Capture 390×844 du tour de bascule : `captures/e80-tour-bascule-cherval-390.png` (panneau reconstitué à partir de la réponse réelle de `/api/ai/investissement` tour 3, faute de capture du parcours chat complet dans le temps imparti).
- Preuve constructibilité prod : `captures/e80-constructibilite-cherval.json` (PPR non lu HTTP 404, budget 9/10).

## 3. Test 100 communes + 30 DROM-COM (graine neuve)

- Script : `scripts/atlas-constructibilite-100-communes.mjs` ; résultats : `captures/e80-100-communes.json` et `captures/e80-100-communes.md`.
- Graine **20261225**, 130 communes (geo.api.gouv.fr (34969 communes) ; 100 métropole + 0 Outre-mer sur 100 tirées (graine 20261225, mulberry32, Fisher-Yates) + 30 DROM-COM supplémentaires), date 2026-12-24T12:00:34.549Z.
- **Échecs de requête : 32/130** (HTTP 502 « Site unavailable », 3 essais chacun) — objectif 0 non atteint ; communes concernées listées dans le JSON/MD (ex. Lambesc 13050, Babœuf 60037, Gonesse 95277). Gonesse et Babœuf réussissent en appel isolé après cache ; Lambesc échoue encore en ~1 s → limite plateforme/Worker sur les très gros parcellaires, datée 2026-12-24.
- **Budget** : moyenne 4.02/10, max 9/10, dépassements 0 ; plafond 10 respecté sur les 98 réponses.
- **nbval par dimension** : commune 98/130 · parcellaire 84/130 · zonage 98/130 · ppr 0/130 · monuments 84/130 · sites 8/130 · verdicts 84/130 · budget 98/130 ; nbval moyen 4.26/8.
- PPR lu : 0/130 (blocage 404 ci-dessus) ; contraintes parcellaires trouvées : 29 ; DROM-COM testés : 30.


## Mise à jour suite — 2026-12-24 (précalcul PPR, 130 communes, tuiles)

### 1. Géorisques hors Worker : packs PPR/inondation précalculés
- **Plus aucun appel Géorisques dans le Worker** : `scripts/atlas-constructibilite.mjs` lit `public/atlas/referentiels/contraintes/ppr-<dept>.json` (emprises PPR/inondation simplifiées, date de récupération, nom du plan, URL source, couches, `nextPass`), sinon `ppr-index.json` pour la date du prochain passage. Aucun appel réseau au portail n’est émis à la demande (vérifié par test : `calls.fetch` ne contient aucune URL `georisques.gouv.fr`).
- **Packs générés** : `scripts/build-ppr-packs.mjs` (découverte data.gouv → Géorisques → capacités, couches `/^ms:PPR.*APPROUV$/` + inondation, bbox lat,lon, filtrage `cod_commune`, simplification Douglas-Peucker 0,00003°, pagination `startIndex`, reprise sur cache, tranches). **108/108 départements en pack** (108 fichiers, 20 170 emprises, 132 Mo au total avec les autres référentiels ; index `ppr-index.json`, `nextPass` 2026-12-31). DROM-COM sans communes dans la source : pack `ok` à 0 emprise (975, 977, 984, 986, 987, 988) — écrit tel quel, jamais « libre ».
- **Département absent du pack** : la réponse donne la raison « absent du pack PPR précalculé » + « prochain passage prévu le 2026-12-31 », `nextPass`, et le verdict reste `contraintes_non_publiees` (test dédié).
- **Preuve 404** : `captures/e80-georisques-404-preuve.json` — sonde Worker temporaire (route retirée depuis) : **12/12 variantes en HTTP 200** (3 en-têtes × WFS/WMS/GASPAR, avec et sans `www` ; WFS 327 518 o, WMS 680 795 o, GASPAR 782 o). Le 404 antérieur (11:45–11:54, journal runtime) n’est **ni un WAF, ni un en-tête, ni un chemin** : il était intermittent/amont et l’ancien code ne conservait pas le corps. L’appel est sorti de la prod par le pack, pas contourné.
- **Cherval (24)** : prod `POST /api/ai/constructibilite` → HTTP 200 en 705 ms, `ppr.lu=true`, **199 emprises** du pack `ppr-24.json`, zonage GPU précalculé, budget 1/10, verdicts `constructible`, aucun blocage (preuve `captures/e80-constructibilite-cherval-suite.json`).

### 2. 502 : cause trouvée et corrigée (taille/CPU, pas couverture)
- **Cause 1** : GeoPF WFS refuse `bbox` + `CQL_FILTER` ensemble → HTTP 500 `bbox and cql_filter both specified but are mutually exclusive` ; les tuiles échouaient toujours et le repli archive communale consommait le CPU. Corrigé : lecture par `CQL_FILTER=code_insee='…' AND contenance >= seuil` + pagination `startIndex` (page = tuile de cache R2 `atlas-constructibilite/tuiles/<code>/page-<n>.json`, seuil stocké dans la tuile), 3 essais par page, échec = blocage daté « entrée de cache manquante », repli archive si aucune page.
- **Cause 2** : polygones de sites classés reconvertis en `[lon,lat]` et parcourus pour chaque parcelle candidate (56 726 sommets × 957 parcelles en Ardèche). Corrigé : conversion unique + bbox par site avant la boucle.
- **Résultat** : `66097` (Lesquerde), qui répondait 502 « Site unavailable » en prod, répond **200 en 1 630 ms** (budget 5/10, 3 299 parcelles, PPR lu). Le zonage précalculé (24, 49) est servi depuis le pack, sans WFS GPU live.

### 3. Précalcul GPU par tranches
- `scripts/build-constructibilite-slices.mjs` : tranches de 13–14 départements (`--slice i/8` sur les 108), reprise sur cache (`progression.json`, skip si zonage déjà OK), échec écrit avec date, raison, `nextPass` (+7 jours) et retenté à la tranche suivante, fusion des zones dans `officiel-<dept>.json`. Parcellaire déjà présent pour 108/108 ; zonage GPU précalculé 24 et 49 à ce stade ; la passe longue reste à dérouler tranche par tranche (`--slice 0/8`, etc.).

### 4. Test 130 communes — graine 20261225 (même graine)
- `captures/e80-100-communes.json` / `.md` (2026-12-24T13:01:44Z, base prod) : **130/130 HTTP 200, 0 échec de requête**.
- `nbval` par dimension : **commune 130/130 · parcellaire 116/130 · zonage 130/130 · ppr 130/130 · monuments 90/130 · sites 30/130 · verdicts 90/130 · budget 130/130** ; nbval moyen 6,51/8.
- **PPR : passe de 0 à 130/130** (100 métropole + 30 DROM-COM ; 59 départements métropolitains distincts, tous avec PPR lu) ; contraintes parcellaires trouvées sur 55/130 communes ; budget max 6/10, moyenne 1,45, 0 dépassement.
