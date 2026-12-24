# Étape 80 — contraintes opposables et décision d’investissement : preuves et limites

- Date des relevés : **2026-12-24** (UTC).
- Dernière publication prod : **`atlas-e80-contraintes-investissement-prod-20261224f`** (URL `https://sextant-application-wgbp6l.freebuff.site`).
- Publications prod de l’étape : **6** (`...a` à `...f`) — la première livraison a été suivie de correctifs après tests réels : clé de cache R2 e79 sans PPR/verdicts et corps `constructibilite` trop lourd (HTTP 413) sur `/api/ai/investissement`, puis découverte PPR (jeu BRGM au lieu du service Géorisques, en-têtes WAF).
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
