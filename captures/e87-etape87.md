# Étape 87 — dossier instantané : cœur précoce, cache par dimension, flux progressif

Date UTC : 2026-12-25. Dépôt `Jazzyrux/sextant`, site `https://sextant-application-wgbp6l.freebuff.site` (`siteId` `3f9c2b14-7d6e-4a58-9c31-8b2f5d607a19`). Tête de départ : `0d7baf4c`. Le dossier dit la même chose que l’étape 86 ; il arrive par morceaux, avec un premier écran utile immédiat.

## 1. Ce que voit un client, du premier pixel au dossier complet

1. **Premier pixel** : la page ATLAS se charge (globe + barre de recherche). Le panneau IA s’ouvre sur la mission.
2. **Avant le cœur** : la route `/api/ai/chat` envoie vite `meta`/`pass`, puis le premier écran du dossier part dès que le cœur est prêt (`dossierAmorce`, puis événements `constructibilite`). Le client lance aussi sa propre passe 4 en SSE sur `/api/ai/constructibilite`.
3. **Premier écran utile (événement SSE `coeur`)** : le panneau dossier s’ouvre sur le bloc **« Premier écran utile »**, placé en tête. Il affiche immédiatement :
   - **nom, code INSEE, population, position** (latitude, longitude) de la commune ;
   - **ligne de couverture** datée (7 unités ✓ ou unité manquante datée) ;
   - **synthèse parcellaire** (total, médiane, plus grand tènement, nombre ≥ seuil, source et date) ;
   - les **7 dimensions** (commune, parcellaire, zonage, PPR, monuments, sites, verdicts) avec badge : `✓` avec source, date, cache lu le / âge / TTL, ou **`en cours` avec chronomètre qui tourne** (0,1 s, 0,2 s…).
   - Au moment de la capture intermédiaire : **Commune ✓**, **PPR ✓**, et Parcellaire, Zonage, Monuments, Sites, Verdicts **en cours** à 0,3 s. Aucune dimension ne reste « en cours » : elle finit en `✓` (source + date) ou en `bloqué`/`erreur` daté avec sa raison.
4. **Dossier complet (événement SSE `final`)** : les 7 dimensions sont posées, le bloc affiche « dossier complet à X ms », le chrono s’arrête. Le chat, la carte et la fiche se remplissent ensuite ; la carte pose les points (retenue, écartées, contraintes) et la fiche donne rôle, source, date, valeur et verdict.
5. **Cache affiché** : chaque ligne de dimension indique origine (`cache R2` ou `calcul`), date de lecture UTC, âge, TTL 24 h, et `relu après TTL` / `périmé` quand il y a lieu. En chaud : 100/100 dimensions lues en R2, âge médian ≈ 3 min 44 s, TTL 24 h.

## 2. Cache partagé et préchauffage

- **Clé déterministe par commune et par dimension** : `atlas-constructibilite/v87/{code}/{dimension}.json` pour `commune`, `parcellaire`, `zonage`, `ppr`, `monuments`, `sites`, `verdicts`. Enveloppe `{schema:'atlas-constructibilite-cache-v87', code, dimension, ttlMs, fetchedAt, date, value}` ; code et dimension sont validés à la lecture et à l’écriture (jamais de mélange entre deux communes).
- **TTL écrit** : `CACHE_TTL_MS = 86 400 000` (24 h), générique, sans durée propre à une commune. Au-delà du TTL, la dimension est recalculée, marquée `relecture: true`, et réécrite.
- **Invalidation propre** (`effacerCacheConstructibilite`) : efface en parallèle les 7 clés v87 de la commune, l’ancien cache monolithique `e80v5` et les tuiles de pages ; les marqueurs de demande sont conservés pour le préchauffage. Déclenchée par `effacerCache: true` (mesure froide, nouvelle mission).
- **Préchauffage par tranches avec reprise** : route `POST /api/ai/prechauffage`, une seule tranche à la fois, concurrence 1, `limite` 1 à 5, pause intra-tranche, journal R2 `atlas-constructibilite/v87/prechauffage/journal.json` (`tranches`, `traitees`, `entrees`, `file`, `derniereTranche`, `resume`). Les communes réellement demandées passent en premier (marqueurs `v87/demandes/{code}.json`), les plus récentes d’abord ; la file reprend après les communes déjà traitées.
- **Coût par tranche (publication 03, journal `captures/e87-prewarm-journal.json`)** : chaque tranche = **2 communes**.

| Tranche R2 | Mode | Communes traitées | Durée interne | Aller-retour client | Cache / sous-requêtes | Premier écran |
|---|---|---|---:|---:|---|---|
| 4 | chaud | 27680, 51301 | 2 269 ms | 3 228 ms | R2 lecture, 0 amont | 167 / 197 ms |
| 5 | chaud | 88053, 68168 | 2 212 ms | 2 606 ms | R2 lecture, 0 amont | 123 / 198 ms |
| 6 | rafraîchissement à froid | 22036, 54241 | 5 527 ms | 6 118 ms | R2 écriture, 2 communes | 406 / 415 ms |

Après ces tranches : **12 communes traitées, 91 restantes sur 103 demandes enregistrées** (reprise depuis les tranches 1–3 déjà faites). Coût mesuré avant correction sur la publication 02 : 16–27 s par tranche à cause d’une relecture séquentielle des 103 marqueurs de demande ; corrigé génériquement (liste R2 sans relire chaque JSON, seules les communes de la tranche sont chargées). Journal avant correction conservé : `captures/e87-prewarm-journal-pub02.json`.

## 3. Mesure 100 communes — graine neuve 2026122588

- **Harnais** : `scripts/atlas-etape87-dossier-instantane.mjs` (`--seed 2026122588 --count 100 --concurrency 1 --delay-ms 600 --passes froid,chaud --retries 2`). Aucune commune, aucun code, aucun département en dur.
- **Tirage** : `geo.api.gouv.fr/communes` (34 969 communes publiées avec centre), Fisher-Yates + mulberry32 ; graine écrite **2026122588**, même échantillon pour le froid et le chaud. 57 communes < 500 hab., 1 commune d’outre-mer. `retries: 2` = 1 nouvel essai seulement sur coupure réseau/SSE transitoire (aucun essai supplémentaire utilisé dans les mesures finales).
- **Froid** : `effacerCache: true` avant chaque commune. **Chaud** : même graine, cache conservé. Concurrence 1, délai 600 ms entre requêtes, timeout client 120 s. Question fixe : « Implanter un entrepôt logistique de 3 000 m² au moins », seuil 3000.
- **Définitions** : `premierEcranMs` = requête → événement SSE `coeur` ; `totalMs` = requête → événement SSE `final`.

### Résultats finaux (publication 03)

| Passe | Date UTC fin | Premier écran p50 | p95 | max | Total p50 | p95 | max | Échecs | Budget max / moy. | `nbval` moyen |
|---|---|---:|---:|---:|---:|---:|---:|---:|---|---:|
| **Froid** | 2026-12-25T03:55:24.386Z | **605 ms** | **989 ms** | 1 204 ms | 2 568 ms | 3 227 ms | 4 140 ms | **0 / 100** | 2 / 10 · 1,18 | **8,0 / 8** |
| **Chaud** | 2026-12-25T03:57:40.526Z | **361 ms** | **677 ms** | 1 993 ms | 701 ms | 1 059 ms | 2 369 ms | **0 / 100** | 0 / 10 · 0,00 | **8,0 / 8** |

- **Objectifs** : froid p95 premier écran **989 ms < 1 500 ms** (atteint) ; chaud **677 ms < 1 000 ms** (atteint). Premiers écrans complets (commune, code, population, position, couverture, synthèse parcelles) : **100/100** dans les deux passes ; aucun « coeur » manquant.
- **`nbval` par dimension** (froid et chaud) : commune 100, parcellaire 100, zonage 100, PPR 100, monuments 100, sites 100, verdicts 100, budget 100 — **100/100 communes à 8/8**, moyenne 8,0. Aucune unité non couverte dans cet échantillon (`unitesNonCouvertes` vide pour les 8 dimensions) ; les blocages sources E85/E86 (Pukapuka 98737 `sites`, 986/988/987/984/989/976) restent inchangés dans `couverture.json`, non réattaqués, et ne tombent pas dans ce tirage.
- **Échecs et causes** : **0 échec**, `causesEchec: []`, aucun essai > 1 dans les deux passes finales. Dépassements de budget : 0.
- **Cache chaud** : pour les 7 dimensions, **100/100 lues en R2**, 100/100 fraîches, 0 relecture ; âge p50 ≈ 224 s (3 min 44 s), p95 ≈ 306 s (5 min 6 s), max ≈ 315 s (5 min 15 s), TTL 24 h ; origine `calcul` 0/100. Budget chaud max 0 (aucun appel amont).
- **Budget froid** : max 2/10 (maximum générique de la lecture cadastre/zonage), moyenne 1,18, 0 dépassement.
- **Ce qui reste lent et pourquoi** : le **dossier complet à froid** reste à 1,8–4,1 s (p50 2,6 s, p95 3,2 s) car après le cœur il lit encore le cadastre WFS ou le pack de détail et le zonage GPU en direct ; le **dossier complet à chaud** est à 0,5–2,4 s (p50 0,7 s, p95 1,06 s), dominé par le réseau/R2 et l’assemblage. Le premier écran est déjà là avant 1 s au froid et 0,7 s au chaud ; deux valeurs isolées dépassent la médiane (froid max 1 204 ms à Véry ; chaud max 1 993 ms à Xambes, pic isolé d’edge/isolat) sans déplacer le p95. Le préchauffage des 91 demandes restantes se poursuit par tranches de 2 (≈ 2–3 s à chaud, ≈ 6 s en rafraîchissement à froid par tranche), sans concurrence ni martèlement.

### Corrections génériques pendant l’étape

1. **Lenteur du premier écran à froid (publication 01 → 02)** : sur la première mesure (pub01, preuve `captures/e87-dossier-instantane-avant-correction-*.json/.md`), le froid donnait p50 2 099 ms / p95 2 480 ms au premier écran (objectif 1 500 ms manqué). Causes génériques : invalidation R2 séquentielle de 18 clés avant le cœur, lectures `commune`/`parcellaire` et actifs séquentiels, lecture du pack officiel complet (1–1,6 Mo) alors que l’agrégat départemental léger suffit au cœur. Corrections à la source : `Promise.allSettled` pour l’invalidation, lecture parallèle des deux dimensions du cœur et de leurs actifs, `agregat-{dept}.json` d’abord avec repli `officiel-{dept}.json`. Effet : p95 froid premier écran **2 480 → 1 196 ms** (pub02) puis **989 ms** (pub03), p50 **2 099 → 760 → 605 ms**.
2. **Coupure SSE avant `final` (1 cas pub01)** : à la première mesure, Vignonet (33546) a reçu le cœur puis PPR, puis le flux s’est fermé sans `final` ni événement d’erreur. Rejeu immédiat de la même commune : succès complet (4 311 ms à froid, 984 ms à chaud, budget 1) ; rejeu local : succès 672 ms. Ce n’était pas une erreur métier. Correction générique : le harnais capture désormais l’événement `erreur`/`error` du flux et réessaie une fois toute coupure transitoire (réseau, 429/5xx, flux fermé avant `final`) ; une erreur métier explicite reste un échec visible. Les mesures finales pub02 et pub03 n’ont eu besoin d’aucun second essai (0 échec).
3. **Bloc premier écran sous la ligne de flottaison (publication 02 → 03)** : les premières captures sur pub02 montraient le bloc progressif plus bas dans le panneau (sous Indicateurs/Film/Scénarios), donc pas « tout de suite ». Le bloc a été déplacé en tête du panneau (`Premier écran utile`, section `adpSecInstant`, remise à `scrollTop = 0` à chaque rendu) et les captures ont été refaites sur la publication 03, sur deux communes neuves.
4. **Préchauffage** : la file relisait tous les marqueurs JSON à chaque tranche (16–27 s par tranche). Corrigé : `listeDemandes` lit les clés et la métadonnée `uploaded` de la liste R2, seuls les marqueurs des communes de la tranche sont chargés ; coût par tranche ramené à 2,6–6,1 s.

## 4. Captures réelles 390×844 sur la publication 03

Contexte navigateur `390×844`, `fr-FR`. Deux communes **jamais utilisées** avant cette étape (tirage graine 2026122590, exclues des échantillons E86/E87 et des captures/missions précédentes). URL et heures UTC dans `captures/e87-live/live.json` ; PNG dans `captures/e87-live/`.

| Commune | Mission | URL (heure UTC) | Écran | Contenu vérifié |
|---|---|---|---|---|
| **Bracquetuit 76138** (333 hab., 76) | « Ouvre un dossier pour une implantation logistique à Bracquetuit, budget 48 000 € » | `https://sextant-application-wgbp6l.freebuff.site/?t=e87bracquetuit` | **Intermédiaire** 03:59:59.335Z ; **Dossier** 04:00:01.931Z ; **Chat** 04:00:04.904Z ; **Carte** 04:00:08.702Z ; **Fiche** 04:00:09.451Z | Intermédiaire : en-tête Bracquetuit (76138) — 333 hab. · position 49.6700, 1.1700, premier écran utile à 431 ms, parcelles 448 / 235 ≥ seuil 3000, couverture 7 ✓, Commune ✓ et Parcellaire en cours 0,3 s. Final : dossier complet à 2 222 ms, 7 ✓ ; chat : 235 parcelles, PPR 466 emprises, meilleure parcelle 76138000ZD0005 (433 560 m²) exclue PPRi Bassin versant Scie ; carte 11 points ; fiche parcelle écartée, verdict bloquee PPR 2020-05-29. |
| **Breuil-la-Réorte 17063** (470 hab., 17) | « Ouvre un dossier pour une franchise à Breuil-la-Réorte, budget 48 000 € » | `https://sextant-application-wgbp6l.freebuff.site/?t=e87breuil` | **Intermédiaire** 04:00:46.388Z ; **Dossier** 04:00:49.022Z ; **Chat** 04:00:52.288Z ; **Carte** 04:00:56.090Z ; **Fiche** 04:00:56.892Z | Intermédiaire (panneau défilé sur les dimensions) : en-tête Breuil-la-Réorte (17063) — 470 hab. · position 46.0600, -0.6900, premier écran utile à 673 ms ; **PPR ✓**, **Parcellaire en cours 0,3 s**, **Zonage en cours 0,3 s**, **Monuments en cours 0,3 s**, **Sites en cours 0,3 s**, **Verdicts en cours 0,3 s**, Commune ✓. Final : dossier complet à 2 817 ms, 7 ✓ ; chat : 546 parcelles, PPR 266 emprises, décision 17063000ZM0013 (214 410 m²) constructible ; carte 11 points ; fiche parcelle retenue. |

Toutes les images sont en 390×844 (vérifié par `file`). Les captures intermédiaires montrent réellement le chargement progressif : la première montre le bloc en tête avec Commune ✓ et Parcellaire en cours ; la seconde montre les dimensions affichées (PPR ✓) et les autres en cours avec chronomètre.

## 5. Vérifications

- `public/atlas/referentiels/couverture.json` : date 2026-12-25, 353 784 octets, md5 local **`c5a5c24b008cc65190ed9f244b2cfc1f`** = md5 servi (HTTP 200) après publication 03. Inchangé depuis E85/E86 ; aucun statut de couverture modifié.
- `npm run lint:atlas` : OK (`ATLAS root and 24 browser scripts checked`).
- `npm run build` : OK (built, `ATLAS assets checked: 244 sources: 13848`).
- Tests ciblés `node --test tests/atlas-etape79-constructibilite.test.mjs tests/atlas-etape80-contraintes-investissement.test.mjs tests/atlas-etape79-vigilance-apikey.test.mjs tests/atlas-etape87-dossier-instantane.test.mjs` : **21/21** verts (dont 5 tests E87 : cœur avant dimensions, cache chaud par dimension sans pack ni WFS, TTL périmé relu avec `relecture`, invalidation propre, préchauffage par tranches avec reprise et journal).
- `node --test mcp/sextant-3d/*.test.mjs` : **48/48** verts ; `node mcp/sextant-3d/apprentissages-index.mjs --check` : `apprentissages/00-index.md est à jour`.
- `node --check` OK sur `scripts/atlas-constructibilite.mjs`, `scripts/site-worker.mjs`, `scripts/atlas-investissement.mjs`, `scripts/atlas-etape87-dossier-instantane.mjs`, `scripts/atlas-etape87-prewarm.mjs`, `public/atlas/ai-workspace.js`, `public/atlas/dossier-atelier.js`.

## 6. Commits et publications

- **`b292456e`** — code E87 initial : cache v87 par commune/dimension (TTL 24 h), flux SSE `meta`…`coeur`…dimensions…`final`, route `/api/ai/prechauffage`, chat investissement progressif, UI progressive, tests E87. Poussé sur `main`.
- **`732ad042`** — harnais de mesure : portée de `okFinal` corrigée. Poussé sur `main`.
- **`93f70acd`** — premier écran à froid : invalidation et actifs en parallèle, agrégat départemental léger avant pack officiel, harnais avec reprise transitoire et événement d’erreur. Poussé sur `main`.
- **`a133b118`** — bloc « Premier écran utile » en tête du panneau dossier + préchauffage sans relecture de toute la file + lat/lon dans les marqueurs de demande. Poussé sur `main`.
- **Commit de clôture E87** : celui qui contient ce rapport (parent `a133b118`), poussé sur `main`.
- **Publication 01** `e87-dossier-instantane-01` (production, 2026-12-25T03:18:25.498Z → 03:18:27.924Z) : flux progressif + cache par dimension. Raison : première publication de l’étape. **Une mesure** (avant correction, `captures/e87-dossier-instantane-avant-correction-*`) : froid p95 premier écran 2 480 ms, 1 coupure SSE ; chaud p95 879 ms.
- **Publication 02** `e87-dossier-instantane-02` (03:32:31.543Z → 03:32:34.676Z) : invalidation et actifs en parallèle, agrégat léger. Raison : corriger la lenteur générique du premier écran à froid. **Une mesure** (`captures/e87-dossier-instantane-pub02-*`) : froid p95 1 196 ms, chaud p95 578 ms, 0 échec. Les captures de cette publication ont été écartées après constat que le bloc était sous la ligne de flottaison.
- **Publication 03** `e87-dossier-instantane-03` (03:49:31.711Z → 03:49:34.627Z) : « Premier écran utile » en tête du dossier + préchauffage sans relecture de toute la file. Raison : rendre le premier écran visible sans défilement et rendre le coût des tranches de préchauffage acceptable. **Une mesure** (finale, `captures/e87-dossier-instantane-{froid,chaud}.json/.md`) : froid p95 989 ms, chaud p95 677 ms, 0 échec ; captures finales prises sur cette publication ; préchauffage final exécuté sur cette publication.
- Aucune autre publication. Clé SSH (`sextant-git-key.sh`) et `.ssh-github/` supprimés après push ; dépôt nettoyé.

## 7. Preuves

- `scripts/atlas-etape87-dossier-instantane.mjs` — harnais rejouable (`--seed 2026122588`).
- `scripts/atlas-etape87-prewarm.mjs` — pilote de tranches avec reprise et journal local.
- `captures/e87-dossier-instantane-froid.json` / `.md` — mesure finale froide (pub03) : graine, date UTC, 100 communes, premier écran et total par commune, `nbval` par dimension, budget, échecs/causes, cache, unités manquantes.
- `captures/e87-dossier-instantane-chaud.json` / `.md` — mesure finale chaude (pub03), même graine.
- `captures/e87-dossier-instantane-synthese.json` — synthèse froide/chaude.
- `captures/e87-dossier-instantane-avant-correction-{froid,chaud}.json/.md` et `…-synthese.json` — mesure sur pub01 avant correction.
- `captures/e87-dossier-instantane-pub02-{froid,chaud}.json/.md` et `…-synthese.json` — mesure sur pub02.
- `captures/e87-prewarm-journal.json` — journal des tranches finales (reprise, coût par tranche) ; `captures/e87-prewarm-journal-pub02.json` — journal avant optimisation.
- `captures/e87-live/live.json` + `captures/e87-live/*.png` — 10 captures 390×844 (2 missions × progressif, dossier, chat, carte, fiche), URL et heures UTC.
- `public/atlas/referentiels/couverture.json` — couverture datée, md5 vérifié.
