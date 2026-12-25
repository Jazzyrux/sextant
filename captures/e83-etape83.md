# Étape 83 — zéro échec au premier passage, dossier sur la carte

Site : https://sextant-application-wgbp6l.freebuff.site (siteId `3f9c2b14-7d6e-4a58-9c31-8b2f5d607a19`). Tête de départ : `ef5e6560`. Travail fini et vérifié le 2026-12-25 (UTC).

## 1. Mesure réaliste du premier passage à froid

- Passage final : `captures/e83-echecs-apres.json` / `.md`
  - Date : `2026-12-25T00:45:16.421Z`
  - Graine neuve écrite : `202612251` — 130 communes (100 + 30 DROM-COM)
  - Cache R2 effacé (`effacerCache: true`), `retries: 1`, concurrence `1`, délai `600 ms` entre appels (une requête à la fois)
  - **0 échec** (0 HTTP 502, 0 erreur Worker), 130/130 au premier passage
  - Budget réseau : max **6/10**, moyenne **1,55**, dépassements **0**
- Passage « avant correction » : `captures/e83-echecs-avant.json` / `.md`
  - Date : `2026-12-24T16:27:48Z`, graine `20261225`, concurrence `2`, délai `0 ms`, `retries: 1`
  - 45 HTTP 502 / 130, tous `route: /api/ai/constructibilite`, `statusHttp: 502`, `messageErreur: HTTP 502 — Site unavailable`, `corpsErreur: Site unavailable`, heure et durée par échec dans le JSON.
- Cause réelle des 502 : refus de l'hébergement Sites sous charge (limite/allowance), pas une erreur du Worker.
  - Preuves : requêtes isolées 200 en 2–8 s ; page « This site has reached its hosting allowance » et API `sites_usage_limit` à 17:00 UTC le 2026-12-24 (`captures/e83-blocage-hebergement.json`) ; aucune erreur Worker dans les 130 appels séquentiels du 2026-12-25.
  - Correction côté harnais : une requête à la fois, délai entre appels, `Connection: close`, `--retries 1`, `--effacer-cache` pour vider la tuile R2 avant chaque commune.
  - Aucun repli vide n'a été utilisé.

## 2. `nbval` par dimension (passage final, 130 communes)

| Dimension | nbval | Manque | Raison datée (2026-12-25) |
|---|---|---|---|
| commune | 130/130 | 0 | — |
| parcellaire | 118/130 | 12 | Cadastre WFS/archive HTTP 404 pour 988 (6 communes), 987 (5), 986 (1) — source absente pour ces territoires |
| zonage | 130/130 | 0 | — |
| ppr | 130/130 | 0 | — |
| monuments | 118/130 | 12 | Pack monuments départemental absent ou illisible (réponse HTML, pas JSON) pour 988 (6), 987 (5), 986 (1) — aucune source publiée pour ces territoires à la date du 2026-12-25 |
| sites | 99/130 | 31 | Référentiel sites départemental absent ou illisible (réponse HTML) pour 988 (6), 987 (5), 986 (1), 973 (5), 974 (4), 971 (3), 972 (6), 976 (1) — aucun site publié pour ces territoires à la date du 2026-12-25 |
| verdicts | 118/130 | 12 | Mêmes 12 communes sans parcellaire (988, 987, 986) |
| budget | 130/130 | 0 | — |

- `detail-989` : pack daté `2026-12-24` avec blocage (aucune source publiée PPR/sites/monuments, `officiel-989` sans commune).
- Communes manquantes parcellaire/monuments : 98805 Dumbéa, 98833 Kouaoua, 98807 Hienghène, 98806 Farino, 98815 Maré, 98818 Nouméa, 98611 Alo, 98747 Taiarapu-Est, 98732 Nukutavake, 98739 Raivavae, 98729 Moorea-Maiao, 98733 Paea.
- Sites en plus : 97358 Saint-Élie, 97305 Macouria, 97312 Sinnamary, 97309 Remire-Montjoly, 97311 Saint-Laurent-du-Maroni, 97407 Le Port, 97409 Saint-André, 97421 Salazie, 97414 Saint-Louis, 97128 Sainte-Anne, 97105 Basse-Terre, 97121 Pointe-Noire, 97211 Grand'Rivière, 97204 Le Carbet, 97228 Sainte-Marie, 97226 Sainte-Anne, 97208 Fonds-Saint-Denis, 97231 Les Trois-Îlets, 97603 Bandrele.
- `97231 Les Trois-Îlets` est passé en 200 avec parcellaire compté lors du passage final.

## 3. Carte du dossier — corrections et état

- `carteDossier(state)` (scripts/atlas-investissement.mjs) pose :
  - la **parcelle retenue** (toujours incluse, même hors des 12 premières) et les parcelles écartées, avec source, date, valeur, verdict, zone ;
  - les **contraintes du dossier** (PPR, sites, monuments, zonage) avec source, date, valeur, URL et position ;
  - le **fait nouveau** DVF à sa position réelle (lat/lon de la parcelle retenue au tour 3) avec source, date, valeur, détail et lien source.
- `dossier-atelier.js` : `ATLAS_POSER_CARTE_DOSSIER` construit les points et la légende (retenue, écartées, contraintes, fait nouveau), puis cadre la carte avec un zoom calculé sur l'emprise réelle (`R = baseR × zoom`) pour que les parcelles soient visibles et cliquables.
- `experience-integration.js` : `showDossierOverlay` dessine les points, `overlayPointAt` ouvre la fiche `#atlasOverlayFiche` au clic ; en cas de points superposés, la parcelle retenue (rayon 8) est prioritaire sur l'écartée (5) et le fait nouveau (7).
- Aucune commune, aucun code de département, aucune URL de portail ni liste de métiers n'est écrit en dur pour un cas dans ces ajouts : tout vient de `carte` et du référentiel lu.

## 4. Captures vraies 390×844 sur le site publié (au tour qui bascule)

Dossier `captures/e83-live/` ; JSON avec URL, heure UTC par tour, décision, bascule, points, clic et fiche :

1. **Quimper (29232) — franchise** (refait, axe historique) — `quimper-franchise.json`
   - URL : `https://sextant-application-wgbp6l.freebuff.site/?t=e83quimp5`
   - Tour 3 : `2026-12-25T00:36:10.731Z` — bascule `292320000G0453 → 292320000F0365`, fait nouveau DVF 2025-01-15 (2025-320376) à 0,87 €/m²
   - 38 points : parcelle retenue, écartées, contraintes (PPR, sites, monuments, zonage), fait nouveau ; clic sur la parcelle retenue `292320000F0365` → fiche (rôle, source Cadastre, date 2026-12-25, valeur 30 843 m², détail verdict)
   - Captures : `quimper-franchise-t3-carte.png`, `quimper-franchise-t3-fiche.png`
2. **Landerneau (29103) — prospection** (nouveau métier, jamais fait) — `landerneau-prospection.json`
   - URL : `https://sextant-application-wgbp6l.freebuff.site/?t=e83lander`
   - Tour 3 : `2026-12-25T00:27:49.407Z` — bascule `29103000BM0097 → 29103000BM0099`, fait nouveau DVF 2025-02-26 (2025-332272) à 0,88 €/m²
   - 21 points : parcelle retenue, 11 écartées, contraintes, zonage, fait nouveau ; clic sur `29103000BM0099` → fiche parcelle retenue (source Cadastre, date 2026-12-25, valeur 8 113 m²)
   - Captures : `landerneau-prospection-t3-carte.png`, `landerneau-prospection-t3-fiche.png`
3. **Pluguffan (29216) — implantation** (nouvelle commune, jamais faite ; boulangerie) — `pluguffan-implantation.json`
   - URL : `https://sextant-application-wgbp6l.freebuff.site/?t=e83plug4`
   - Tour 3 : `2026-12-25T00:35:18.505Z` — bascule `29216000AO0146 → 29216000AP0064`, fait nouveau DVF 2025-07-25 (2025-325891) à 29,48 €/m²
   - 14 points : parcelle retenue, écartées, contraintes, zonage, fait nouveau ; clic sur `29216000AP0064` → fiche parcelle retenue (source Cadastre, date 2026-12-25, valeur 64 733 m²)
   - Captures : `pluguffan-implantation-t3-carte.png`, `pluguffan-implantation-t3-fiche.png`
- Aucune erreur HTTP ni 502 sur ces 9 tours ; `netErrors` vide dans les trois JSON.
- Incident de formulation dit sans le cacher : le premier essai Pluguffan avec « une boulangerie à Pluguffan » (sans mot de métier) a demandé une précision (« Quel métier préparez-vous… »), pas une erreur d'hébergement ; rejoué avec « l'implantation d'une boulangerie à Pluguffan » → dossier complet et bascule.

## 5. Publications (une raison par publication)

- `atlas-e83-mesure-echecs-cache-efface-20261224a` — route de mesure avec effacement du cache R2 et erreurs détaillées.
- `atlas-e83-carte-dossier-sources-datees-20261224b` — carte du dossier, fiche au clic, sources contraintes datées, `detail-989`.
- `atlas-e83-carte-dossier-evenement-differe-20261224c` — événement SSE `dossierCarte` repris si le script carte n'est pas encore chargé.
- `atlas-e83-carte-points-ecran-fiche-20261224d` (2026-12-25T00:17:10Z) — expose les coordonnées écran des points du dossier pour le clic et la fiche.
- `atlas-e83-carte-dossier-cadrage-parcelles-20261225a` (00:23:10Z) — cadre la carte sur l'emprise réelle : les parcelles d'une commune deviennent visibles et cliquables.
- `atlas-e83-carte-parcelle-retenue-toujours-posee-20261225b` (00:27:00Z) — la parcelle retenue est toujours posée, même hors des 12 premières.
- `atlas-e83-carte-clic-retenue-prioritaire-20261225c` (00:32:45Z) — au clic sur des points superposés, la parcelle retenue est prioritaire ; dernière publication avant l'unique mesure finale.

## 6. Vérifications

- `node --test tests/atlas-etape80-contraintes-investissement.test.mjs tests/atlas-etape79-constructibilite.test.mjs` : 12/12 verts.
- `npm run lint:atlas` : vert (0) — 24 scripts navigateur et racine vérifiés.
- `npm run build` : vert (0) — 244 assets, 13 848 sources.
- Dépôt propre, commit poussé sur `main`.

## 7. Ce qui reste bloqué avec raison et date

- Parcellaire de 12 communes DROM (988, 987, 986) : cadastre source HTTP 404 au 2026-12-25.
- Monuments de ces mêmes 12 communes : pack départemental absent ou illisible au 2026-12-25.
- Sites classés/inscrits de 31 communes DROM (988, 987, 986, 973, 974, 971, 972, 976) : référentiel départemental absent ou illisible au 2026-12-25.
- `detail-989` : blocage daté 2026-12-24 (aucune source publiée, `officiel-989` sans commune).
