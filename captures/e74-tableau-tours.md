# Étape 74 — tableau des tours (prod, 24/12/2026)

Site : `https://sextant-application-wgbp6l.freebuff.site` — build `?v=20261224f`, production `atlas-etape74-prod-20261224b` (`published: true`). Navigateur mobile 390×844, sessions neuves. Chaque tour se fait en **deux invocations Worker séparées** : moteur (`POST /api/ai/chat`, `sansEquipe: true`) puis équipe (`POST /api/ai/dossier-suite`, rappelée par le client). Plafond appliqué à chacune : **10 sous-requêtes comptées**.

## Avant / après

| | Étape 73 (avant) | Étape 74 (après) |
|---|---|---|
| Invocations par tour | 1 seule (moteur + équipe) | 2 séparées (moteur ≤10, équipe ≤10) |
| Sous-requêtes comptées par tour | **16 à 18** | **0 à 12** mesurées en prod (max 10 par invocation) |
| Mur observé | vers **18 appels comptés** : `Too many subrequests` au tour 2 modèle, BODACC `[BUDGET]`, lectures d'équipe coupées | aucun `Too many subrequests` ni `[BUDGET]` sur les 6 tours ci-dessous |
| Lectures partagées | refaites par agent | une seule lecture, cache partagé dans l'invocation ; comptes par agent affichés (0 = lecture partagée) |
| Agrégats statiques | IRIS `ranges.json` + `index.json` lus à chaque fois | ranges et date IRIS embarqués dans le code ; découpage COG 2026 statique par département |
| Cache lieu/jour/source | actualité seulement (même requête) | actualité, recherches par métier, BODACC, découpage et référentiels : mémoire Worker + R2 `AI_SESSIONS` ; relance le même jour = 0 réseau |
| Google News en échec | 429/503 réessayé à chaque requête du tour | disjoncteur 15 min par source : 1 seul appel Google, Bing/ICI en repli ; 1 sous-requête réservée au BODACC |
| Chrono | OSRM seulement | tour complet client **envoi → texte affiché**, moteur + équipe, affiché à chaque tour |

## Dossier implantation — Balan (08), boulangerie, 3 tours

| Tour | Question | Moteur | Équipe | Total | Temps réel (envoi → texte affiché) | Erreur budget |
|---|---|---|---|---|---|---|
| 1 | « Je veux ouvrir une boulangerie à Balan (08). » | 5 / 10 | 1 / 10 | **6** | **15,24 s** (moteur 3,96 s + équipe 10,99 s) | aucune |
| 2 | « Et avec 3 concurrents maximum dans un rayon de 300 m ? » | 0 / 10 | 0 / 10 | **0** | **12,40 s** (0,00 s + 12,26 s) | aucune |
| 3 | « Et quelle clientèle potentielle annuelle avec 10 % de captation ? » | 0 / 10 | 9 / 10 | **9** | **20,70 s** (0,00 s + 20,48 s) | aucune |

Comptes affichés au tour 1 (équipe) : `Bing News RSS — 1 appel(s), 254 ms` ; `Google News RSS — 0 appel(s), cache : source en échec récent (HTTP_503) — non rappelée` ; `cache BODACC lieu/jour — 0 appel(s)` ; `cache mémoire actualités — 0 appel(s)` ; `decoupage/communes-08.json — 0 appel(s), cache mémoire du Worker (jour)` ; DVF 2024/2025, INSEE séries, IRIS, RPPS, zonage ARS — 0 appel (cache jour). Au tour 3 (autre isolate Worker) : `Bing News RSS — 1`, `Google News RSS — 1 (HTTP_503)`, `decoupage — 1`, DVF 2024 `1`, DVF 2025 `1`, INSEE séries `1`, IRIS `1`, RPPS `1`, zonage ARS `1` = 9 ; `cache BODACC` et `cache R2 actualités` à 0.

## Dossier santé — Sedan (08), maison de santé, 3 tours

| Tour | Question | Moteur | Équipe | Total | Temps réel (envoi → texte affiché) | Erreur budget |
|---|---|---|---|---|---|---|
| 1 | « Je cherche une maison de santé autour de Sedan (08). » | 9 / 10 | 3 / 10 | **12** | **13,70 s** (moteur 2,01 s + équipe 10,95 s) | aucune |
| 2 | « Et quel est le zonage ARS de Sedan ? » | 0 / 10 | 0 / 10 | **0** | **7,72 s** (0,00 s + 7,51 s) | aucune |
| 3 | « Et combien de généralistes pour 1 000 habitants à Sedan ? » | 0 / 10 | 4 / 10 | **4** | **19,80 s** (0,00 s + 19,63 s) | aucune |

Comptes du tour 2 (équipe) : `Budget réseau 0 / 10` ; toutes les sources à 0 appel, cache mémoire/R2 (actualités, BODACC, INSEE séries, IRIS, zonage ARS, RPPS 0 cache jour). Tour 3 : `Bing News RSS — 1`, `BODACC — 1`, `Google News RSS — 1 (HTTP_503, 6 282 ms)`, `decoupage/communes-08.json — 1`, le reste 0 (cache mémoire) ; total équipe 4 / 10, BODACC servi malgré le 503 grâce au disjoncteur et à la réserve.

## Comparatif avant/après du tour santé 3 (même question, 24/12)

| Version | Moteur | Équipe | Total | Temps | Erreur |
|---|---|---|---|---|---|
| Avant correctif (premier déploiement 74) | 2 | **10 / 10** | 12 | 37,12 s | **BODACC `[BUDGET]`, Bing `[BUDGET]`**, Google 503 rappelé 4 fois (25 s) |
| Après disjoncteur + réserve BODACC | 0 | **4 / 10** | 4 | 19,80 s | aucune ; Google appelé 1 fois puis Bing et BODACC passent |

## Descente presse prouvée en prod — Balan (08043), sans article à son nom

Tour implantation 1 ci-dessus, requête communale « Balan Ardennes » :

- **commune** « Balan Ardennes » : **0 article**, Bing News RSS, lu le 2026-12-24 → aucun article ne cite Balan ;
- **canton** « Sedan-3 Ardennes actualité locale » : **article trouvé — 6 articles**, Bing News RSS, lu le 2026-12-24, source de découpage INSEE COG 2026 (`communes-08.json`, millésime COG INSEE 2026) ;
  - **2026-12-21** — https://www.lunion.fr/834/locations/sedan-ardennes
  - **2025-12-12** — https://www.observatoiredelafranchise.fr/indiscretions-actualite/LITRIMARCHE-litrimarche-renforce-sa-presence-dans-les-ardennes-avec-un-nouveau-magasin-a-sedan-83012.htm
  - **2025-11-21** — https://www.20minutes.fr/faits_divers/4187023-20251121-ardennes-femme-tuee-chez-sedan-conjoint-suspecte-arrete
- La descente s'arrête au **premier niveau qui trouve** : ici le **canton Sedan-3**, avec date et URL affichées. Si le canton n'avait rien, le code essaie l'arrondissement « Sedan », puis le département « Ardennes » ; la chaîne complète commune → canton → arrondissement → département (dates + URL à chaque niveau) est couverte par le test `étape 74 — descente presse complète` (Balan : canton Sedan-3 vide, arrondissement Sedan vide, département Ardennes trouvé le 2026-12-22, URL citée).

## Outre-mer — trous dits par territoire (audit statique `scripts/atlas-outre-mer-audit.mjs`, 2026-12-24)

Aucun chiffre inventé. Source publiée, statut dans les agrégats ATLAS, forme.

| Territoire | DVF | IRIS (RP) | FiLoSoFi / revenu | Population / séries | RPPS, zonage ARS, FINESS |
|---|---|---|---|---|---|
| **971 Guadeloupe** | branché (DGFiP, 2024-2025) | branché (INSEE RP 2022, iris-27/28) | **non publié** par FiLoSoFi fiscal ; couvert par l'Enquête Budget de Famille 2017 (extension DOM) pour 2021, pas de base communale diffusée | branché (Melodi PMUN 2017-2024) | branchés |
| **972 Martinique** | branché | branché | **branché le 24/12** : FiLoSoFi 2021 base communale (diffusé Martinique, La Réunion, Métropole), 34 communes, revenu médian 2017-2021 | branché | branchés |
| **973 Guyane** | branché | branché | **non publié** par FiLoSoFi fiscal (même situation 971 : Enquête Budget de Famille 2017) | branché | branchés |
| **974 La Réunion** | branché | branché | **branché le 24/12** : FiLoSoFi 2021, 24 communes, revenu médian 2017-2021 | branché | branchés |
| **976 Mayotte** | **non publié** : la DGFiP ne dispose pas des mutations de Mayotte (DVF couvre métropole + DOM sauf Alsace, Moselle, Mayotte) | **non publié** : RP à l'IRIS diffusé « France hors Mayotte » ; contours IRIS existants, données absentes | **non publié** : FiLoSoFi ne diffuse pas Mayotte (appariement fiscal insuffisant) ; 2021 via Enquête Budget de Famille 2017 | série historique **non branchée** : Melodi ne renvoie rien pour 976 ; recensement Mayotte dernier général 2017, premier millésime 2023 diffusé en juin 2026 ; population légale lue sur geo.api.gouv.fr | branchés (RPPS 13 communes, zonage ARS 17 communes, FINESS 151 points) |

Ces lignes sont affichées dans la synthèse et l'écran du dossier (« Outre-mer — trous par source »).

## Ce qui reste bloqué et pourquoi

- **Plafond plateforme** : 50 sous-requêtes par invocation; le budget interne est borné à 10 par invocation (moteur et équipe séparés). Un tour qui touche actualité + 3 niveaux de descente + recherches métier + BODACC peut encore plafonner côté équipe à 10 : les appels non faits sont écrits (« non tenté », « quota atteint ») sans `[BUDGET]` sur BODACC grâce à la réserve ; mesuré au pire à 9/10 en prod.
- **Google News RSS** : 503 persistant côté prod ; le disjoncteur évite de brûler le budget (1 appel max par 15 min), Bing News RSS sert de repli. Le 503 reste écrit.
- **Département / arrondissement en prod** : Bing renvoie des articles dès la requête canton pour la plupart des noms, donc la descente s'arrête au canton ; la chaîne complète jusqu'au département est prouvée par test unitaire, pas par une capture prod à ce jour.
- **Mayotte** : DVF, IRIS RP et FiLoSoFi ne sont pas publiés par les producteurs (DGFiP, INSEE) ; aucune estimation n'est produite. Série historique non branchée : Melodi ne renvoie aucune observation 976.
- **FiLoSoFi 971/973** : pas de base communale diffusée (Enquête Budget de Famille 2017 seulement).
