---
date: 2026-12-17
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "Étape 14 ATLAS : référentiel NAF vivant, cadastre Etalab pour les permis et suite complète verte"
type: methode
notes: "[[INDEX]], [[CONTEXTE]]"
source: "src/layers/franceIgn/zoneBusiness.js ; src/layers/franceIgn/zoneFlux.js ; mesures live 2026-12-17"
statut: apprentissage
---

# Étape 14 ATLAS : référentiel NAF vivant, cadastre Etalab pour les permis et suite complète verte

Le référentiel NAF ne dépend plus de `data.grandlyon.com` (404/timeout). La découverte interroge data.gouv.fr avec deux requêtes (`codes NAF INSEE` et `naf`, 50 résultats), classe les ressources CSV/JSON par pertinence et n’accepte qu’un référentiel d’au moins 732 catégories : le jeu Sirene « Établissements actifs par code NAF et par département (base Sirene, octobre 2026) », ressource `sirene-etablissements-par-code-naf.csv`, fournit les 732 catégories (440 283 o, 2 960 ms, 0 blocage). Les référentiels incomplets (730 codes APE 2027) et les sources mortes sont écartés et comptés ; si aucune source ne répond, `ZoneFluxError` « Référentiel NAF introuvable » porte `blockages` nommés et chiffrés (source, HTTP, octets, latence, raison).

Pour les permis ruraux, le Cadastre Etalab est découvert via `dataservices/?q=cadastre` (base `cadastre.data.gouv.fr/bundler/cadastre-etalab`) et lu par commune (`/geojson/parcelles`, `/geojson/lieux_dits`). La parcelle du dossier (`SEC_CADASTRE1/2` + `NUM_CADASTRE1/2`) est rapprochée de `section` + `numero` ; le point publié est un point intérieur au polygone (centroïde ou point de surface), jamais le centre de la commune. Repli lieu-dit par nom normalisé exact. Sur la zone dense `[0,44.75,0.03,44.78]`, le taux passe de 136/151 (90,07 %) à 149/151 (98,68 %) : cadastre=124, géocodage=25, 7 placés, 142 hors bbox, 2 non localisés (Ruch `ZO 298` et `ZO 302`, parcelles absentes du cadastre, aucun lieu-dit, géocodage introuvable). Aucun point inventé.

`tests/atlas-receipts.test.mjs` copie désormais tous les modules importés par `site-worker.mjs` et `atlas-zone-flux.mjs` ; le doublon `readAt` de `server/providers/worldFeeds.js` est supprimé. La suite complète `npm test` est verte, ainsi que lint, boundaries, build et MCP 46/46.
