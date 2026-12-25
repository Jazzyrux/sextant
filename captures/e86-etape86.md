# Étape 86 — 100 communes tirées au hasard, dossier complet 8 dimensions

Date UTC : 2026-12-25. Dépôt `Jazzyrux/sextant`, site `https://sextant-application-wgbp6l.freebuff.site` (`siteId` `3f9c2b14-7d6e-4a58-9c31-8b2f5d607a19`). Tête de départ : `ec2f7ce3`.

## 1. Tirage reproductible

- Harnais neuf : `scripts/atlas-etape86-100-communes.mjs`. Aucune commune, aucun code INSEE, aucun département, aucune liste de métiers en dur ; seul `String(dept).length === 3` sert de statistique générique outre-mer.
- Population de tirage : **34 969 communes publiées** avec code, nom, centre, département et population (`geo.api.gouv.fr/communes?fields=code,nom,centre,codeDepartement,population&format=json`).
- Méthode : permutation de Fisher-Yates avec PRNG mulberry32 ; les 100 premières forment l’échantillon. Graine écrite : **2026122587** (rejouable avec `--seed 2026122587`).
- Échantillon : **52 communes de moins de 500 habitants**, **1 commune d’outre-mer** (`98737 Pukapuka`, 137 hab.), plus grande population `06088 Nice` (357 737 hab.).
- Conditions : concurrence **1**, cache effacé avant chaque requête (`effacerCache: true`), délai **600 ms** entre requêtes, 1 nouvel essai en cas d’échec réseau/HTTP, timeout client 120 s. Question fixe : « Implanter un entrepôt logistique de 3 000 m² au moins », seuil 3000.

## 2. Résultat final : 0 échec, 0 dépassement

Mesure finale sur la publication E86 (`e86-pagination-gros-parcellaire-01`, tête `1967afec`), terminée **2026-12-25T02:49:44.771Z**.
Preuves : `captures/e86-100-communes.json` (sortie machine), `captures/e86-100-communes.md` (tableau lisible).

| Dimension | `nbval` / 100 |
|---|---:|
| commune | 100 |
| parcellaire | 100 |
| zonage | 100 |
| PPR | 100 |
| monuments | 100 |
| sites | **99** |
| verdicts | 100 |
| budget de sous-requêtes | 100 |

- **100 / 100 communes passent sans échec** ; **99 / 100** ont les 8 dimensions (moyenne `nbval` **7,99**) ; **1 / 100** a 7 dimensions (Pukapuka).
- Échecs de requête : **0** ; causes d’échec : **aucune** (`causesEchec: []`, `echecsDetail: []`).
- Budget de sous-requêtes : max **2 / 10**, moyenne **1,12**, **0 dépassement**.
- Aucun statut « service en erreur » et aucune « commune sans parcelle » sur les 100.

## 3. Unités manquantes, statut et date

Une seule unité manque sur les 100 communes : **`sites` pour Pukapuka (98737, territoire 987)**.

- `statut` : **`bloque`**
- `date` : **2026-12-25**
- `codeHttp` : 200 sur la recherche data.gouv.fr ; réponse : HTTP 200 — 0 objet.
- Raison : **source publiée absente** — aucun Mapfile de sites publié pour la Polynésie française dans le portail SITE ; aucune couche WFS « sites classés/inscrits » publiée sur les portails Lizmap candidats testés ; seul un inventaire culturel de points (Tahiti Heritage / OpenData Tefenua) est publié et versé au volet monuments, sans classement/inscription de sites.
- Blocage daté repris tel quel de `public/atlas/referentiels/couverture.json` (`sites.nonCouverts`, code 98737), sans réattaque de la source. Sur Pukapuka, `nbval` = 7 : commune, zonage, PPR, parcellaire, verdicts, monuments, budget renseignés ; sites seul manquant.

Blocages source E85 conservés datés sans réattaque : 986, 988 hors Province Sud (monuments partiel), 987 Rapa/sites, 984, 989, 976 sites. Aucun n’apparaît comme échec dans cette mesure ; Pukapuka est le seul trou de l’échantillon.

## 4. Classes d’échec génériques : cause trouvée, correction à la source

La première mesure (sur `ec2f7ce3`, publication E85 `e85-20261225-dossier-couverture-03`, terminée 02:40:38.899Z ; preuve `captures/e86-100-communes-avant-correction.json` / `.md`) avait déjà **0 échec et 0 dépassement**, mais révélait une **classe générique de lenteur sur très gros parcellaire** :

- **Nice (06088)** : 12 854 ms pour 4 244 parcelles ≥ seuil, **budget 9 / 10** ; **La Baule-Escoublac (44055)** : 6 541 ms, budget 5. Journal WFS de Nice : **9 pages** demandées (pages 0 à 8) alors que la page 0 contenait déjà toutes les parcelles filtrées.
- **Cause racine** : après une page WFS réussie de moins de 5 000 entités, le code continuait tant que `page < pagesMax` (estimé sur le parcellaire total de la commune, non filtré). Toute commune dont le parcellaire total dépasse 5 000 mais dont le parcellaire ≥ seuil tient en une page subissait des pages vides supplémentaires : temps perdu et budget de sous-requêtes consommé. C’est générique (pas commune par commune) et vaut pour tout très gros parcellaire.
- **Correction à la source** : `scripts/atlas-constructibilite.mjs` — après une page WFS réussie, `if (!tronque) break;` (une page incomplète est la dernière). Aucun nom de commune, de département ni cas spécial. Tests de constructibilité ciblés verts après correction.
- **Effet mesuré** : requête isolée Nice après correction : **11 571 ms → 4 787 ms** (diagnostic avant/après), **9 → 1 page WFS**, **9 → 1 sous-requête**. Sur la mesure complète finale (même graine, même 100 communes) : max **12 854 → 4 400 ms**, budget max **9 → 2**, moyenne des sous-requêtes **1,32 → 1,12** ; Nice 12 854 → 4 400 ms, La Baule 6 541 → 3 269 ms. p50 2 845 → 2 855 ms (bruit de mesure), p95 3 834 → 3 721 ms, moyenne 3 059 → 2 895 ms.

Autres causes nommées, occurrences sur les 100 : **timeout** 0, **HTTP 429/5xx** 0, **réponse non JSON** 0, **service en erreur** 0, **commune sans adresse BAN** 0 (Pukapuka, sans adresse BAN, passe par le résolveur de communes), **commune littorale** 0 échec (La Baule, Batz-sur-Mer, etc. incluses, PPR calculé). Aucune autre classe d’échec générique observée à corriger.

## 5. Latences du dossier complet et seuil client

Mesure finale, `msRequete` du POST `/api/ai/constructibilite` (délai inter-requête exclu), nearest-rank :

- min **2 011 ms** ; **p50 2 855 ms** ; **p95 3 721 ms** ; max **4 400 ms** (Nice, 4 244 parcelles ≥ seuil) ; moyenne **2 894,7 ms**.
- Avant correction : min 2 059 ; p50 2 845 ; p95 3 834 ; max 12 854 ; moyenne 3 059,1 ms.

**Ce qui reste trop lent pour un client devant son écran** : le dossier complet demande encore **2 à 4,4 s** à froid, pour 1 à 2 sous-requêtes WFS externes (cadastre/zone). p50 ≈ 2,9 s et p95 ≈ 3,7 s restent perceptibles pour un écran interactif : c’est jouable, mais pas instantané. La queue extrême est désormais bornée à 4,4 s après la correction. Pour viser < 1 s à froid, il faudrait un cache partagé préchauffé ou une réponse progressive ; le calcul local des contraintes n’est plus le facteur dominant.

## 6. Captures réelles 390×844 sur le site publié (publication E86)

Site : `https://sextant-application-wgbp6l.freebuff.site`. Contexte navigateur `390×844`, `fr-FR` ; 4 captures par mission (chat, dossier, carte, fiche) ; JSON : `captures/e86-live/live.json` ; PNG dans `captures/e86-live/`. Les 3 communes sont issues du tirage 2026122587 ; les métiers sont choisis par l’assistant.

| Commune tirée | Métier | URL (heure UTC) | Écran |
|---|---|---|---|
| **Pukapuka 98737** (outre-mer, 137 hab., rurale) | `tournee` — « Ouvre un dossier pour une tournée commerciale à Pukapuka, budget 48 000 € » | `https://sextant-application-wgbp6l.freebuff.site/?t=e86pukapuka` — **2026-12-25T02:51:16.067Z** | Chat : `Décision : 98737-370A426 (114686 m²) — meilleure parcelle éligible au seuil après contraintes`. Dossier : ligne **`sites ✗ — sites : bloque — … (2026-12-25)`** visible ; 7 ✓ + 1 ✗. Carte : 12 points (1 retenue, 7 écartées, 4 contraintes). Fiche : parcelle retenue, verdict `contraintes_non_publiees`. |
| **Sireix 65428** (rurale, 60 hab.) | `mna` — « Ouvre un dossier pour une reprise/M&A à Sireix, budget 48 000 € » | `https://sextant-application-wgbp6l.freebuff.site/?t=e86sireix` — **2026-12-25T02:51:47.415Z** | Dossier : couverture 2026-12-25, **7 ✓ — aucune unité manquante**. Carte : 18 points (1 retenue, 8 écartées, 10 contraintes PPR/sites/monuments/zonage). Fiche : parcelle 654280000A0446 écartée, PPRN Sireix daté. |
| **Nice 06088** (357 737 hab., grande ville) | `franchise` — « Ouvre un dossier pour une franchise à Nice, budget 48 000 € » | `https://sextant-application-wgbp6l.freebuff.site/?t=e86nice` — **2026-12-25T02:52:22.730Z** | Dossier : couverture 2026-12-25, **7 ✓ — aucune unité manquante**. Carte : 51 points (8 écartées, 43 contraintes). Fiche : parcelle 06088000OA0024 écartée, 5 PPRN datés (PER-I 1999, Basse vallée du Var 2013, IF 2017, Cimiez 2008, MVT 2020). |

Pukapuka montre à l’écran le seul trou de l’échantillon : la ligne de couverture du chat et du dossier affiche `sites ✗` avec la raison et la date 2026-12-25. Sireix et Nice sont en 7 ✓. Pour Sireix et Nice, le chat ne produit pas de ligne `Décision :` (aucune parcelle retenue affichée à l’écran) ; la fiche carte montre une parcelle écartée et ses contraintes. Fichiers : `pukapuka-tournee-{chat,dossier,carte,fiche}.png`, `sireix-mna-{chat,dossier,carte,fiche}.png`, `nice-franchise-{chat,dossier,carte,fiche}.png` (toutes 390×844).

## 7. `couverture.json`, vérifications et tests

- `public/atlas/referentiels/couverture.json` à jour : date **2026-12-25**, 353 784 octets, md5 local **`c5a5c24b008cc65190ed9f244b2cfc1f`** = md5 servi `HTTP 200` sur `/atlas/referentiels/couverture.json`. Inchangé depuis E85 : la correction E86 est une pagination de performance, elle ne change aucune source ni aucun statut de couverture ; Pukapuka 98737 y reste `bloque` daté 2026-12-25.
- `node --check scripts/atlas-etape86-100-communes.mjs` : OK.
- `npm run lint:atlas` : OK (`ATLAS root and 24 browser scripts checked`).
- `npm run build` : OK (built in 4.20s, `ATLAS assets checked: 244 sources: 13848`).
- Tests ciblés `node --test tests/atlas-etape79-constructibilite.test.mjs tests/atlas-etape79-vigilance-apikey.test.mjs tests/atlas-etape80-contraintes-investissement.test.mjs` : **16/16** verts.
- `node --test mcp/sextant-3d/*.test.mjs` : **48/48** verts ; `node mcp/sextant-3d/apprentissages-index.mjs --check` : `apprentissages/00-index.md est à jour`.

## 8. Commits et publications

- Commit de code poussé sur `main` : **`1967afec`** — harnais E86 + arrêt de pagination WFS sur page incomplète (`scripts/atlas-constructibilite.mjs`).
- Commit de clôture E86 poussé sur `main` : celui qui contient ce fichier (parent `1967afec`).
- **Publication E86 n°1** `e86-pagination-gros-parcellaire-01` — production, créée **2026-12-25T02:43:36.498Z**, terminée **02:43:38.631Z** : correction générique de pagination WFS (backend). Raison : sur très gros parcellaire, la requête ne fait plus de pages vides ; le dossier reste identique à l’écran mais répond plus vite et consomme moins du budget de sous-requêtes. **Une seule mesure sur cette publication** (mesure finale 02:49:44.771Z, graine 2026122587) ; captures prises sur cette publication. La mesure 1 (avant correction, 02:40:38.899Z) avait été faite sur la publication E85 précédente `e85-20261225-dossier-couverture-03`.
- Aucune autre publication E86. Clé SSH et `.ssh-github/` supprimés après push ; dépôt nettoyé.

## 9. Preuves

- `scripts/atlas-etape86-100-communes.mjs` — harnais rejouable (`--seed 2026122587`).
- `captures/e86-100-communes.json` — graine, date UTC, 100 communes tirées, `nbval`, latences, échecs/causes, unités manquantes datées, budget.
- `captures/e86-100-communes.md` — même mesure en tableau.
- `captures/e86-100-communes-avant-correction.json` / `.md` — mesure 1 avant correction (Nice 12 854 ms, budget 9).
- `captures/e86-live/live.json` + `captures/e86-live/*.png` — 3 missions, URL, heures UTC, lignes de couverture, fiches, 12 captures 390×844.
- `public/atlas/referentiels/couverture.json` — couverture datée, md5 vérifié.
