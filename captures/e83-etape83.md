# Étape 83 — zéro échec au premier passage, dossier sur la carte (état réel au 2026-12-24)

Site : https://sextant-application-wgbp6l.freebuff.site (siteId `3f9c2b14-7d6e-4a58-9c31-8b2f5d607a19`). Tête de départ : `ef5e6560`.

## 1. Blocage d'hébergement daté (cause réelle des 502)

- À partir de ~16:50 UTC, l'hébergement Sites a commencé à refuser des requêtes avec `502 Site unavailable` de façon intermittente, puis a épuisé son quota quotidien : la page publiée répond désormais « **This site has reached its hosting allowance. Please try again later.** » et le déploiement suivant est refusé avec `serverCode: sites_usage_limit` — « Sites paused: free daily site requests limit reached. They resume in 6 hours 58 minutes, when the allowance resets. »
- Preuve datée : `captures/e83-blocage-hebergement.json`.
- Ce n'est pas une erreur du Worker : les mêmes requêtes froides, appelées seules et espacées, répondent `200` en 2 à 8 s (ex. 65104 Boulin 4,1 s ; 51610 Verrières 4/4 en 200 ; 97222 Le Robert 200 après réessai ; 29199 Plouigneau 200 après écriture du cache). Les 502 sont les refus de l'hébergement sous charge/plafond.
- Conséquence : la mesure 130 + 30 DROM-COM « après correction » avec 0 échec et les captures live 390×844 sur le site publié **ne sont pas obtenues** avant la réinitialisation du quota (~7 h). Aucun repli vide n'a été utilisé.

## 2. Mesures d'échecs avant/après (graine neuve, cache R2 effacé, 1 essai)

| Passage | Date UTC | Graine | Concurrence | Délai | Requêtes | HTTP 502 | Budget max | Fichier |
|---|---|---|---|---|---|---|---|---|
| Avant correction (harnais) | 2026-12-24T16:27:48Z | 20261225 | 2 | 0 ms | 130 | 45 | 5/10 | `captures/e83-echecs-avant.json` |
| Après allègement/pace | 2026-12-24T16:56:17Z | 20261227 | 2 | 2500 ms | 130 | 35 | 5/10 | `captures/e83-echecs-apres.json` |

- Tous les échecs portent `route: /api/ai/constructibilite`, `statusHttp: 502`, `messageErreur: HTTP 502 — Site unavailable`, `corpsErreur: Site unavailable`, heure et durée dans les JSON.
- Essais complémentaires : 10 communes séquentielles avec effacerCache = 0 échec (16:29) ; 20 séquentielles à 800 ms = 9 échecs (16:59) ; 10 sans effacerCache = 3 échecs 502 (17:00). La dégradation suit la charge cumulée jusqu'à l'épuisement du quota d'hébergement.
- Budget : aucun dépassement du plafond 10 (max 5/10 sur les passages 130).

## 3. Ce qui est corrigé dans le code

- **Cache R2 effaçable par la route** : `repondreConstructibilite` accepte `effacerCache: true` et efface la tuile de détail `atlas-constructibilite/e80v5/<code>.json` et les pages `atlas-constructibilite/tuiles/<code>/page-N.json` ; le script de test envoie `--effacer-cache`, `--retries 1` par défaut, note pour chaque échec commune, code INSEE, route, statut HTTP, message exact, corps, heure UTC et durée (`captures/e83-echecs-*.json`).
- **Harnais de test** : en-tête `Connection: close`, option `--delay-ms`, concurrence bornée, champs `concurrence`/`delaiMs`/`effacerCache`/`retries` dans le résumé.
- **Sources datées** : `repondreConstructibilite` ajoute toujours une entrée `sourcesContraintes` pour PPR, monuments et sites, avec `ok`, `publie`, `date`, `raison` quand le pack est absent/illisible ; les dimensions `monuments`/`sites` du test ne comptent que les sources publiées ou explicitement datées.
- **`detail-989`** : `detail-989.json` créé avec un blocage daté (aucune source publiée PPR/sites/monuments, `officiel-989.json` sans commune) ; `progression-detail.json` mis à jour (échec daté conservé).
- **Carte du dossier** (même chemin que les autres couches, `showDossierOverlay` / `drawDossierOverlay` / `focusZone`) :
  - `carteDossier(state)` dans `atlas-investissement.mjs` construit parcelles (retenue vs écartées, surface, verdict, zone), contraintes du dossier (PPR, sites, monuments, zonage) avec source, date, URL et valeur, et fait nouveau (position de la parcelle basculée + valeur DVF).
  - `ATLAS_POSER_CARTE_DOSSIER` dans `dossier-atelier.js` pose les points via `showDossierOverlay` (legendes retenue/écartées/contraintes/fait nouveau) et cadre la zone (`focusZone`).
  - Le chat émet l'événement SSE `dossierCarte` et `ai-workspace.js` appelle le même `ATLAS_POSER_CARTE_DOSSIER` (avec attente si le script n'est pas encore chargé).
  - Clic : `experience-integration.js` expose `overlayPointAt`, `overlayPointsScreen` (non publié, voir ci-dessous) et ouvre une fiche `#atlasOverlayFiche` avec rôle, source, date, valeur, détail et lien source.
- **Contraintes géolocalisées** : les contraintes site et PPR portent désormais `lat`/`lon` (centroïde du polygone/emprise) pour être posées sur la carte.

## 4. État des publications et de l'écran en ligne

- Publication 1 : `atlas-e83-mesure-echecs-cache-efface-20261224a` — route d'effacement du cache R2 + mesure détaillée des échecs (nécessaire pour mesurer avant/après).
- Publication 2 : `atlas-e83-carte-dossier-sources-datees-20261224b` — carte du dossier, fiche au clic, sources datées, `detail-989`.
- Publication 3 : `atlas-e83-carte-dossier-evenement-differe-20261224c` — événement `dossierCarte` différé si le script carte n'est pas encore chargé.
- **Non publiée** : `atlas-e83-carte-points-ecran-fiche-20261224d` (ajout de `overlayPointsScreen`) : refusée par `sites_usage_limit` à 17:00 UTC ; elle n'est pas en ligne.
- L'écran en ligne (publication c) contient donc la carte du dossier et la fiche au clic, mais je n'ai pas pu faire les captures live 390×844 demandées : l'hébergement affiche la page de quota épuisé. Le seul essai visuel réel est `captures/e83-test-overlay.png` (1024×660, avant épuisement, Quimper, 33 points, légende retenue/écartées/contraintes) — il ne remplace pas les 3 captures 390×844 exigées.

## 5. Vérifications

- `node --test tests/atlas-etape80-contraintes-investissement.test.mjs tests/atlas-etape79-constructibilite.test.mjs` : 12/12 verts.
- `npm run lint:atlas` : vert (0) ; `npm run build` : vert (0) — build local à jour, déploiement d bloqué par le quota.

## 6. Reste à faire quand le quota d'hébergement sera revenu (~00:00 UTC)

1. Publier `atlas-e83-carte-points-ecran-fiche-20261224d` (ou un `requestId` neuf) et vérifier `published: true`.
2. Rejouer le test 130 + 30 DROM-COM sur graine neuve, cache effacé, avec un rythme sous le seuil d'hébergement (ou après upgrade), viser 130/130 0 échec, budget ≤10/10, et relever `nbval` par dimension avec les raisons datées des dimensions incomplètes (DROM 987/988 sans cadastre, 97231 WFS en échec, sites/monuments DROM sans pack).
3. Captures live 390×844 au tour qui bascule pour 3 missions dont une nouvelle commune et un nouveau métier (Quimper franchise ; Landerneau ou Pont-l'Abbé en prospection ; nouvelle commune à confirmer), montrant la carte avec parcelles, contraintes, fait nouveau et la fiche au clic.
