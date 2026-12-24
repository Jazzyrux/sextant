# Étape 82 — mission jouable en texte libre, captures live et packs de détail

Date : 2026-12-24. Site publié : https://sextant-application-wgbp6l.freebuff.site (siteId `3f9c2b14-7d6e-4a58-9c31-8b2f5d607a19`). Tête de départ : `902cafc4`.

## 1. Mission jouable depuis l'écran

- Champ texte libre du chat (`#aiw-input`, placeholder « Mission, commune, adresse ou question… ») : une phrase naturelle lance le dossier sans connaître Cherval ni les champs de données.
  - Exemples testés en direct : « Ouvre un dossier pour une franchise à Quimper, budget 48 000 € », « Je veux reprendre un garage à Annecy, budget 48 000 € », « Je cherche un local pour une boulangerie à Pont-l'Abbé, budget 48 000 € », « Je cherche un local pour une boulangerie à Landerneau, budget 48 000 € ».
- Commune/adresse extraite du texte puis résolue par `geo.api.gouv.fr` (nom, code ou lat/lon) ; le métier est déduit du message courant puis, en repli seulement, des deux derniers messages de la mission en cours (jamais des missions précédentes du fil) : `implantation`, `mna`, `franchise`, `prospection`, `tournee`, `rh`.
- Une seule question si le texte ne tranche pas : soit la commune (`besoinPrecision: 'commune'`), soit le métier (`besoinPrecision: 'metier'`), sans aucun chiffre inventé avant la réponse. Vérifié localement : « Je veux quelque chose à Bayonne » → une question « Quel métier préparez-vous… ? ».
- Trois tours dans le même fil, même dossier R2 (`atlas-investissement/dossier/<code>[-<metier>].json`), même route `/api/ai/investissement` pour l'écran et le chat (`/api/ai/chat` intercepte et streame le même texte).
- Le bloc « Ce qui a changé depuis le tour précédent » sort en tête du texte du tour 3 quand la décision bascule, avec valeur avant → après, prix/m², surface, source et date.
- Faits réels séparés des hypothèses : section « Faits réels (source, date, URL) » avec marque `[R]`, section « Hypothèses [H] » avec codes H1–H5 (dont l'enveloppe budgétaire réelle du dossier, plus de 21 000 € en dur dans le texte T2).
- Un nouveau message de mission (`Ouvre…`, `Je cherche…`, `Je veux…`, `Je prépare…`, etc.) force le tour 1 et efface le cache R2 du dossier pour repartir à froid ; un message de relance reste dans le tour en cours.
- Un fait nouveau DVF n'est accepté que s'il porte date, prix/m² et surface publiés : plus de prix 0 par défaut, plus de « ? » affiché. Sans nouvelle vente 2025 publiable, la décision reste inchangée et le dit avec la date.

## 2. Captures live 390×844 sur le site publié

Toutes les captures sont des captures navigateur réelles (`page.screenshot`) du site publié en 390×844, sans reconstruction depuis le JSON. Métadonnées avec URL, heure UTC et valeur affichée dans les JSON `captures/e82-live/<mission>.json` ; images `captures/e82-live/<mission>-t1.png`, `-t2.png`, `-t3.png`.

| Mission | Texte de départ | Métier déduit | T1 | T2 | T3 (bascule ou limite datée) |
|---|---|---|---|---|---|
| Quimper franchise | Ouvre un dossier pour une franchise à Quimper, budget 48 000 € | franchise | `292320000F0365` (30 843 m²) | `292320000G0453` (5 566 m²) | `292320000G0453 → 292320000F0365` — DVF 2025-01-15 (2025-320376) 0,87 €/m² sur 46 239 m², foncier 26 833 € dans l'enveloppe [H] 48 000 € |
| Annecy M&A | Je veux reprendre un garage à Annecy, budget 48 000 € | mna | `740100280A0246` (3 675 m²) | `740100280A0270` (3 011 m²) | **Pas de bascule** : « Aucune nouvelle vente DVF 2025 publiable (date, prix/m² et surface requis) : décision inchangée, prix de référence conservé (107,72 €/m²) » ; décision `740100280A0270`. L'ancienne bascule E81 reposait sur un fait DVF incomplet ; corrigé, elle est désormais refusée et datée. |
| Pont-l'Abbé (nouvelle) | Je cherche un local pour une boulangerie à Pont-l'Abbé, budget 48 000 € | implantation | `29220000AC0078` (11 550 m²) | `292200000A0214` (5 756 m²) | `292200000A0214 → 29220000AC0078` — DVF 2025-03-26 (2025-322184) 1,96 €/m² sur 8 933 m², foncier 22 638 € dans l'enveloppe [H] 48 000 € |
| Landerneau (nouvelle) | Je cherche un local pour une boulangerie à Landerneau, budget 48 000 € | implantation | `29103000BM0099` (8 113 m²) | `29103000BM0097` (3 853 m²) | `29103000BM0097 → 29103000BM0099` — DVF 2025-02-26 (2025-332272) 0,88 €/m² sur 17 040 m², foncier 7 139 € dans l'enveloppe [H] 48 000 € |

- Les captures T3 montrent le bloc « Ce qui a changé » (ou, pour Annecy, le verdict daté « Aucune nouvelle vente DVF 2025 publiable »), puis la décision et le foncier réel ; les sections `[R]` et `[H]` sont visibles dans le fil.
- Aucun tour n'a échoué en HTTP pendant ces captures. Annecy T3 ne bascule pas pour la raison datée ci-dessus, pas par silence.

## 3. Fermeture du blocage « budget de sous-requêtes »

- Nouveau script `scripts/build-detail-packs.mjs` : packs `detail-<dept>.json` par département (PPR/inondation, sites classés/inscrits, monuments historiques) découpés en 8 tranches, cache `public/atlas/referentiels/constructibilite/progression-detail.json` avec reprise (`tranchesFaites`, `depts`). Exécution : 8 tranches, 107 départements écrits, 1 échec daté (989 sans source de détail), 198 Mo.
- `scripts/atlas-constructibilite.mjs` lit d'abord `detail-<dept>.json` (repli `ppr-<dept>.json`, `monuments-<dept>.json`, `sites-<dept>.json`) et ne compte plus les lectures d'actifs précalculés dans le plafond réseau de 10 ; seuls le WFS cadastre et les autres appels dynamiques comptent. Le cache de détail reste `atlas-constructibilite/e80v5/<code>.json` (test 79 inchangé).
- Mesure 20 missions à froid : `captures/e82-20-missions-froid.json`. 20/20 HTTP 200, **0 blocage budget** après (contre 2 cas types de dépassement budget avant sur les lectures d'actifs comptées et 25 HTTP 502 au premier passage à froid de l'étape 81), sous-requêtes investissement max 1/10, plafond 10.

## 4. Test 130 communes (graine neuve) + 30 DROM-COM

- Graine `20261224` (neuve), 100 communes tirées (99 métropole + 1 Outre-mer) + 30 DROM-COM, soit 130 communes, `--concurrency 2`.
- Premier passage à froid : 13 HTTP 502 (limite plateforme/cache froid, détail dans l'historique du run) ; second passage (mêmes appels, caches chauds) : **130/130, 0 échec HTTP**.
- `nbval` par dimension (second passage) : commune 130, parcellaire 117, zonage 130, ppr 130, monuments 115, sites 99, verdicts 115, budget 130 ; DROM-COM 31/31 ; budget tenu sur 130/130 (plafond 10).
- Preuves : `captures/e82-130-communes.json`, `captures/e82-130-communes.md`.

## 5. Vérifications et publications

- `npm run lint:atlas` : vert (0) ; `npm run build` : vert (0) ; tests ciblés 79+80 : 12/12 verts.
- Publications prod (toutes sur le site `3f9c2b14-7d6e-4a58-9c31-8b2f5d607a19`) :
  1. `atlas-e82-detail-packs-mission-texte-20261224a` — packs de détail + détection texte libre + changement en tête.
  2. `atlas-e82-chat-nouvelle-mission-tour1-20261224b` — une nouvelle mission dans le chat repart au tour 1 et efface le cache du dossier.
  3. `atlas-e82-metier-reprendre-vers-20261224c` — « reprendre » détecté M&A, « vers » pour la commune.
  4. `atlas-e82-metier-fil-budget-20261224d` — métier déduit du message courant (plus du fil), budget lu dans le texte (« budget 48 000 € »).
  5. `atlas-e82-fait-nouveau-valide-sans-zero-20261224e` — fait nouveau DVF valide uniquement avec date/prix/m²/surface, plus de prix 0 ni de « ? ».

## 6. Limites datées

- Annecy T3 (2026-12-24) : aucune nouvelle vente DVF 2025 publiable pour la commune ; la décision reste `740100280A0270` et la raison est affichée.
- Communes denses sans parcelle éligible après contraintes (Bayonne, Lyon, Vannes, Douarnenez, Rennes, Nantes lors de la mesure 20 missions) : décision `null`, cause indiquée dans le dossier (meilleures parcelles bloquées ppr_approuve ou aucune éligible au seuil), pas de chiffre inventé.
- 989 : pas de source de détail précalculée (échec daté dans `progression-detail.json`).
- WFS cadastre et DVF restent dynamiques avec cache R2 ; une lecture DVF tronquée à 100 lignes est affichée comme blocage daté.
