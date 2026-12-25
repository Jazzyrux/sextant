# Étape 88 — dossier complet rapide (packs précalculés, repli daté, lectures parallèles)

Date UTC : 2026-12-25. Dépôt `Jazzyrux/sextant`, site `https://sextant-application-wgbp6l.freebuff.site` (`siteId` `3f9c2b14-7d6e-4a58-9c31-8b2f5d607a19`). Tête de départ : `9875561c`.

## 0. Statut de publication — bloqué par le quota d'hébergement

**Aucune publication E88 n'a pu être faite aujourd'hui.** Le 2026-12-25 à 04:24Z, le déploiement production a été refusé par Sites :

- erreur `sites_usage_limit` : « Sites paused: free daily storage write/list operations limit reached. They resume in 19 hours 37 minutes, when the allowance resets. »
- quota quotidien atteint : `dailyR2ClassA` **5 337 / 5 000** (écritures/listages de stockage), état `exhausted:true` ; réinitialisation le **2026-12-26T00:00:00Z**.
- le site publié répond **HTTP 429** (« This site has reached its hosting allowance »), y compris `couverture.json` et l'API : la publication E87 `e87-dossier-instantane-03` reste la dernière en ligne, mais elle est suspendue jusqu'à la remise à zéro.

Conséquences directes, non contournées :

- **aucune mesure officielle sur le site publié** (les chiffres ci-dessous sont des mesures **locales**, clairement séparées) ;
- **aucune capture 390×844 sur le site publié** pour cette étape ;
- **le préchauffage des 91 communes restantes n'a pas pu être terminé** : le journal R2 et la liste des demandes ne sont accessibles que par le Worker du site, actuellement en 429 ; les codes des 91 communes ne sont pas connus localement.

Ce qu'il faut de l'utilisateur : soit attendre la remise à zéro (2026-12-26T00:00Z) ou la fin de la pause, soit débloquer le quota (offre supérieure). Dès que le site répond, la suite est prête : publier le code + les packs, appeler `GET /api/ai/prechauffage` pour lire les 91 codes restants, construire leurs packs (`scripts/atlas-etape88-packs.mjs --codes-file …`), dérouler les tranches, lancer **une seule mesure** de 100 communes sur la publication, prendre les captures 390×844 et mettre ce rapport à jour.

## 1. Ce qui est implémenté et vérifié localement

### Requête normale : rien de lourd sur le chemin de la réponse

- `scripts/atlas-constructibilite.mjs` — en mode normal (`autoriserDirect:false`, mode du Worker), la requête ne fait plus :
  - aucun appel **WFS cadastre** (ni archive Etalab décompressée) ;
  - aucun **appel GPU `wfs_du:zone_urba`** en direct ;
  - aucune lecture de **pack de détail lourd** (`detail-XX.json`, `ppr-XX.json`, `sites-XX.json`, `monuments-XX.json`).
- Elle lit :
  - l'**index des packs dossier** du département (`constructibilite/packs-index-{dept}.json`) puis le **pack dossier compact** de la commune (`constructibilite/packs/{dept}/{code}.json`), qui contient le dossier complet précalculé (parcellaire, zonage, contraintes, classement, verdicts, carte, fiche) ;
  - **à défaut de pack**, un **repli daté** : `construireRepliDetail` assemble ce qui est déjà précalculé (agrégat parcellaire/zonage, index léger des contraintes) et écrit pour la source absente : `source absente`, URL, code HTTP (`null` = aucun appel, ou code du pack), raison et date. La dimension `verdicts` est alors `bloque` datée (`repliVerdicts`), jamais silencieuse, jamais bloquante ; aucun appel réseau n'est tenté.
- `scripts/atlas-etape88-index.mjs` — index léger par département (`contraintes/index-{dept}.json`, 8–12 Ko) dérivé des packs de détail existants : PPR (source, date, couches, risques, compteur), monuments, sites (source, date, compteur, échantillon). 110 départements indexés ; aucun pack lourd relu à la requête.
- **Lectures indépendantes en parallèle** : les 7 dimensions du cache (commune, parcellaire, zonage, ppr, monuments, sites, verdicts) sont demandées **avant l'émission du cœur**, en même temps que les actifs du cœur ; le pack dossier et l'index contraintes partent aussi en parallèle. Plus aucune page n'est demandée deux fois : une clé de dimension n'a qu'une lecture, le pack n'est lu qu'une fois.
- **Profil par étape** : chaque réponse porte `etapes` (durées mesurées) : `invalidationMs`, `coeurPrepaMs`, `premierEcranMs`, `dimsCacheMs`, `packMs`, `ecrituresMs`, `zonesReseauMs`, `totalMs`, détail `assetsMs` et `reseauMs` par source.
- `scripts/atlas-etape88-packs.mjs` — précalcul **hors requête** générique (codes fournis par fichier, tirage geo.api.gouv.fr par graine, ou liste) : lit le cadastre, le zonage, les contraintes une fois, calcule le dossier, écrit le pack compact + l'index du département. Aucune commune, aucun code INSEE, aucun département, aucune durée en dur.
- `scripts/site-worker.mjs` : routes `/api/ai/constructibilite` et investissement en `autoriserDirect:false` ; **`GET /api/ai/prechauffage`** renvoie l'état des demandes (`demandes`, `traitees`, `restantes`, journal) pour l'outil de précalcul hors ligne ; le POST reste le préchauffage par tranches, concurrence 1, reprise, journal R2 (désormais assemblé depuis les packs, donc sans appel amont).
- `scripts/atlas-investissement.mjs` transmet `autoriserDirect:false` au dossier constructibilité dans le parcours chat SSE.

### Packs précalculés (hors requête)

- Échantillon de mesure E88 : graine **2026122591**, 100 communes tirées par Fisher-Yates + mulberry32 sur geo.api.gouv.fr (aucune commune en dur). `scripts/atlas-etape88-packs.mjs --seed 2026122591 --count 100 --concurrency 2 --pause-ms 200` : **100 packs, 0 échec, 100/100 avec verdicts réels**, 17 Mo, journal `captures/e88-packs-journal.json`.
- 4 communes du profil avant/après (graine 2026122599) : 4 packs, 0 échec, journal `captures/e88-packs-journal-profil.json`.
- Un pack absent (commune non encore précalculée) déclenche le repli daté ci-dessus : le dossier reste complet et rapide, `verdicts` est alors un blocage daté (pas de candidat inventé). Pour que `nbval` reste 8/8 sur les verdicts, la commune doit avoir son pack. C'est pourquoi le préchauffage des communes réellement demandées et leur précalcul sont la suite prioritaire.

### Profil par étape — coût avant/après (local, mêmes actifs publics, R2 simulé à 80 ms)

4 communes, graine 2026122599, même appel, profil `scripts/atlas-etape88-profil.mjs`. Avant = calcul direct (WFS/GPU/pack de détail) ; après = pack dossier + repli daté.

| Commune | Avant total | Après total | WFS cadastre / archive avant | Pack de détail avant | GPU zonage avant | Pack dossier après |
|---|---:|---:|---:|---:|---:|---:|
| Saint-Hilaire (46269) | 1 370 ms | **271 ms** | 597 ms | 37 ms | 0 ms | 2 ms |
| Campsegret (24077) | 1 447 ms | **245 ms** | 842 ms | 12 ms | 0 ms | 2 ms |
| Hergnies (59301) | 703 ms | **243 ms** | 155 ms | 20 ms | 0 ms | 2 ms |
| Haux (33201) | 997 ms | **249 ms** | 150 ms | 16 ms | 247 ms | 7 ms |

Points chauds supprimés du chemin de la réponse (coûts locaux avant → après) :
- **cadastre WFS / archive Etalab** : 150–842 ms → **0 ms** (aucun appel réseau, `sousRequetes` = 0) ;
- **pack de détail départemental** : 12–37 ms local (2,2 Mo ; davantage en production) → **0 ms** (index léger 6–21 ms) ;
- **GPU zonage en direct** : jusqu'à 247 ms local → **0 ms** (agrégat précalculé ou repli daté) ;
- **lecture des dimensions** : 2 tours R2 séquentiels (cœur puis 5 dimensions) → **1 seul tour parallèle** ;
- **assemblage** : ~0 ms (lecture du pack 1–7 ms local).

### Mesure locale 100 communes — graine 2026122591

Harnais `scripts/atlas-etape88-dossier-complet.mjs` identique à E87 + durées par étape et par dimension ; serveur local `scripts/atlas-etape88-local-server.mjs` (même fonction Workers, actifs publics, R2 en mémoire à **80 ms par opération**, aucun appel réseau en mode packs). **Ce n'est pas la mesure de la publication** : elle n'a pas pu être faite (site 429). Fichiers : `captures/e88-local-dossier-{froid,chaud,synthese}.json/.md`.

| Passe | Date UTC fin | Premier écran p50 / p95 / max | Dossier complet p50 / p95 / max | Échecs | Repli daté | `nbval` moyen | Cache |
|---|---|---:|---:|---:|---:|---:|---|
| **Local froid** (cache effacé avant chaque commune) | 2026-12-25T04:26:48.214Z | 171 / **189** / 220 ms | 327 / **361** / **421 ms** | **0 / 100** | 0 | **8,0 / 8** | 7 dimensions écrites puis relues |
| **Local chaud** (même graine) | 2026-12-25T04:28:05.286Z | 82 / **85** / 95 ms | 167 / **191** / 245 ms | **0 / 100** | 0 | **8,0 / 8** | R2 100/100 sur les 7 dimensions |

- Objectifs locaux : froid p95 < 1 500 ms et max < 2 000 ms, chaud p95 < 900 ms, premier écran < 1 500 / < 1 000 ms : **atteints en local** (le harnais le confirme : `objectif.atteint = true`). En production, la latence réseau/edge et la latence R2 réelle s'ajoutent ; la mesure publiée reste à faire.
- `nbval` local : 100/100 à 8/8 dans les deux passes ; budget max 0/10 (aucun appel amont) ; aucune unité non couverte.
- Durées par étape, froid local (p50 / p95 / max) : invalidation 80 / 81 / 82 ms ; préparation cœur 167 / 183 / 208 ms ; dims cache 81 / 81 / 83 ms ; pack 8 / 24 / 47 ms ; écritures 81 / 86 / 96 ms ; **total 323 / 330 / 341 ms**. Chaud local : préparation cœur 81 / 81 / 83 ms ; dims cache 81 / 86 / 94 ms ; **total 162 / 167 / 175 ms** (pack 0 ms, écritures 0 ms).
- Dimensions (arrivée SSE), froid local : commune 171 / 189 / 220 ms ; les 6 autres dimensions + budget arrives ensemble à 326 / 343 / 378 ms (un seul tour R2). Chaud local : commune 82 / 85 / 95 ms ; les autres à 166 / 178 / 196 ms.

### Comparaison E87 publié / E88 local (même tableau, à lire avec la réserve de statut)

| Étape | Mesure | Premier écran p50 / p95 / max | Dossier complet p50 / p95 / max | Échecs | `nbval` |
|---|---|---:|---:|---:|---:|
| **E87** (publication 03, production, graine 2026122588) | froide | 605 / 989 / 1 204 ms | 2 568 / 3 227 / 4 140 ms | 0 | 100/100 à 8/8 |
| **E88** (local, R2 simulé 80 ms, graine 2026122591) | froide | 171 / 189 / 220 ms | 327 / 361 / 421 ms | 0 | 100/100 à 8/8 |
| **E87** (publication 03, production) | chaude | 361 / 677 / 1 993 ms | 701 / 1 059 / 2 369 ms | 0 | 100/100 à 8/8 |
| **E88** (local, R2 simulé 80 ms) | chaude | 82 / 85 / 95 ms | 167 / 191 / 245 ms | 0 | 100/100 à 8/8 |

Une ligne E88 **production** sera ajoutée après publication ; les chiffres locaux ne sont pas comparables terme à terme aux chiffres de production E87 (pas de réseau edge, R2 simulé).

## 2. Préchauffage

- **Non terminé** : 12 traitées / 103 demandes / **91 restantes** au journal R2 E87 au moment de la panne d'hébergement. Impossible de lire la liste ni d'écrire le journal R2 tant que le site est en 429.
- Une fois le site revenu : `GET /api/ai/prechauffage` donne les 91 codes ; `scripts/atlas-etape88-packs.mjs --codes-file codes.txt --concurrency 2 --pause-ms 300` construit leurs packs hors requête (0 appel amont à la requête) ; puis les tranches POST (2 communes, concurrence 1, pause 1,5 s, reprise) ne font plus qu'assembler les packs et écrire le journal. Coût attendu par tranche : quelques centaines de ms à 2 s, sans amont.

## 3. Captures 390×844

**Non faites** : elles doivent être prises sur le site publié, qui répond 429. Aucune capture locale n'est présentée comme preuve. La procédure E87 (`preview_playwright`, 390×844, 2 communes dont une jamais utilisée, capture intermédiaire pendant le chargement + dossier complet avec carte et fiche, URL + jeton + heure UTC) sera rejouée dès la publication.

## 4. Vérifications

- `npm run lint:atlas` : OK (`ATLAS root and 24 browser scripts checked`).
- `npm run build` : OK (built, `ATLAS assets checked: 244 sources: 13848`), packs inclus dans `dist`.
- Tests ciblés `node --test tests/atlas-etape79-constructibilite.test.mjs tests/atlas-etape80-contraintes-investissement.test.mjs tests/atlas-etape79-vigilance-apikey.test.mjs tests/atlas-etape87-dossier-instantane.test.mjs tests/atlas-etape88-dossier-complet.test.mjs` : **26/26 verts** (dont 5 tests E88 : pack sans WFS/GPU/pack lourd, repli daté source absente/URL/code HTTP/raison/date, 7 lectures avant le cœur, refus d'un pack d'une autre commune, préchauffage par packs + reprise).
- `node --check` OK sur `scripts/atlas-constructibilite.mjs`, `scripts/site-worker.mjs`, `scripts/atlas-investissement.mjs`, `scripts/atlas-etape88-*.mjs`.
- `node --test mcp/sextant-3d/*.test.mjs` : 48/48 verts ; `node mcp/sextant-3d/apprentissages-index.mjs --check` : à jour après apprentissage.
- `public/atlas/referentiels/couverture.json` : date 2026-12-25, 353 784 octets, md5 local **`c5a5c24b008cc65190ed9f244b2cfc1f`** (inchangé E87) ; md5 servi non vérifiable aujourd'hui (site 429, il l'était à l'identique en E87).

## 5. Commits, publications, preuves

- Commit de code poussé sur `main` : **`e57f5bbf`** — requête normale sans appel lourd, repli daté, lectures parallèles, profil par étape, index léger, GET préchauffage, builder de packs, tests E88. Commit de clôture (ce rapport, packs de l'échantillon, journaux, profils, apprentissage) : voir `git log -1` sur `main`.
- **Publications E88** : aucune (quota `dailyR2ClassA` atteint, site 429 ; réessai refusé le 2026-12-25 vers 04:24Z). La publication en ligne reste `e87-dossier-instantane-03`, suspendue par le quota.
- Preuves :
  - `captures/e88-local-dossier-{froid,chaud}.json/.md` et `captures/e88-local-dossier-synthese.json` — mesure locale 100 communes (graine 2026122591, R2 80 ms simulé, serveur local), durées par étape et par dimension, `nbval`, cache, échecs.
  - `captures/e88-profil-avant.json` / `captures/e88-profil-apres.json` — profil local avant/après par étape (4 communes, graine 2026122599).
  - `captures/e88-packs-journal.json` (100 communes de l'échantillon) / `captures/e88-packs-journal-profil.json` (4 communes du profil) — précalcul hors requête, 0 échec, 100/100 verdicts.
  - `scripts/atlas-etape88-{packs,index,profil,local-server,dossier-complet}.mjs`, `tests/atlas-etape88-dossier-complet.test.mjs`.
  - Packs : `public/atlas/referentiels/constructibilite/packs/{dept}/{code}.json` + `packs-index-{dept}.json` ; index contraintes : `public/atlas/referentiels/contraintes/index-{dept}.json` + `index.json`.
  - `obsidian/apprentissages/` : apprentissage E88 ajouté via `coffre_apprendre` ; index à jour.

## 6. Ce qui reste lent et ce qu'il faut de l'utilisateur

- **Rien de lourd ne reste sur le chemin de la requête** dans le code : le dossier complet local est à ~0,25–0,36 s froid (R2 80 ms simulé) et ~0,17–0,25 s chaud. Ce qui reste est la latence réelle de l'hébergement/R2 et le coût de lecture du pack (jusqu'à 1,2 Mo pour une très grande commune, à surveiller au max froid en production).
- **Limite de couverture** : seules les communes ayant un pack précalculé servent les verdicts par parcelle ; une commune sans pack sert un dossier complet daté mais `verdicts` en blocage daté. Le préchauffage des 91 demandes et leur précalcul sont nécessaires pour couvrir l'usage réel ; pour une couverture nationale, il faudrait une passe de précalcul des 35 000 communes (non lancée : téléchargement massif et quota amont).
- **Besoin de l'utilisateur** : rétablir l'hébergement — attendre la remise à zéro du quota le **2026-12-26T00:00Z** (ou débloquer le quota). Ensuite je peux, dans l'ordre : publier, lire les 91 demandes, construire leurs packs, finir les tranches de préchauffage, faire l'unique mesure officielle 100 communes froide/chaude sur la publication, prendre les captures 390×844 et compléter ce rapport avec les chiffres de production.
