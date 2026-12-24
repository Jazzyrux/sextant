# Étape 70 — preuves prod 390×844 (24 décembre 2026)

Site : https://sextant-application-wgbp6l.freebuff.site (déploiement `pub13` à 04:34 UTC pour implantation/relance, `pub14` à 04:37 UTC pour santé ; publié, `deployed_at` 2026-12-24T04:37:34Z).
Toutes les captures sont en 390×844 sur la prod, panneau IA ouvert sur la conversation.

## Tableau tour / réponse / temps / changement / ce qui reste cassé

| Tour | Réponse (ce qui sort) | Temps | Ce qui a changé | Ce qui reste cassé (montré tel quel) |
|---|---|---|---|---|
| 1 — Implantation boulangerie, 3 communes du 28 (Châteaudun, Mainvilliers, Saint-Lubin-des-Joncherets) | Équipe de 8 agents (santé allumée par le tour 2 du modèle), **2/2 appels modèle réussis** (Token Harbor `deepseek-v4.1-flash`), 11/12 sous-requêtes équipe. 7 questions nées des chiffres réels au tour 1, confrontation au tour 2. Rapprochement : 3 désaccords montrés (Mainvilliers population −2,9 % ; Mainvilliers DVF 3,2 % ; Saint-Lubin DVF 10,6 %). 9 articles Bing News RSS datés du 2026-12-24 (3 au tableau : actu.fr 2026-11-25, msn.com 2026-04-01, yahoo 2025-01-30). 3 scénarios S1/S2/S3 avec [H], [R], [C], incertitudes. Simulation activée automatiquement : zoom 16 000, 2 541 bâtiments BD TOPO dessinés (3 052 chargés, LOD proche), couches live 0, `#liveWorld` et `#edgeLayers` masqués, 17 points (site + 16 concurrents), 2 flux, bandeau MODE SIMULATION. | **18 s** | Dossier métier + équipe d'agents + action simulation sur la carte. | Google News RSS : délai dépassé (HTTP 503/Timeout). GDELT DOC 2.0 : non interrogé (RSS suffisants). Recherche ciblée projets/permis/chantiers : échec (Google, Bing, GDELT n'ont pas répondu). Santé RPPS : 0 généraliste pour ces 3 communes (table locale) — affiché, pas inventé. Le site est le centre de commune, pas une parcelle géocodée. |
| 2 — Relance même conversation : « Et avec 3 concurrents maximum ? » | Plafond concurrents porté à 3 ; équipe complète relancée avec le précédent du dossier : **2/2 appels modèle réussis**, **0/12 sous-requête réseau** (actualités, IRIS, DVF, RPPS, OSRM repris du dossier), 3 scénarios recalculés (S1/S2/S3), simulation réactivée. | ≈ 10 s | Seuil concurrents ≤ 3 ; aucun nouvel appel réseau ; scénarios recalculés. | Recherche ciblée projets non relancée (relance sans réseau, écrit). Aucun échec modèle sur cette relance. |
| 3 — Cas santé : maison de santé autour de Sedan (08) | Équipe de 8 agents (santé d'office), tour 1 **réussi avec le modèle** (8 questions), 6/12 sous-requêtes équipe. RPPS : Sedan 19 généralistes = 114 /100 000 hab. ; Wadelincourt 0 ; Glaire 0 ; Floing 1 (44,1). Scénarios S1 (+2 généralistes → 126 /100 000), S2 (−10 % → 103), S3 (65+ +2 pts → 3 937 → 4 270 seniors). Simulation activée. | **17 s** | Agent santé conditionnel + scénarios chiffrés RPPS/âge IRIS. | **Tour 2 du modèle en échec** : « Too many subrequests by single Worker invocation » (limite du Worker atteinte par le dossier santé ; repli déterministe sur les confrontations, écrit). Google News RSS : délai dépassé. GDELT : non interrogé. Seuil de sous-dotation non fourni → aucun statut « sous-doté » déclaré. |

## Captures

- Conversation implantation, haut de réponse : [e70-10-implantation-390.png](e70-10-implantation-390.png)
- Tour 1 / questions nées des résultats et début de confrontation : [e70-13-tour1-390.png](e70-13-tour1-390.png)
- Tour 2 — confrontation : [e70-14-tour2-390.png](e70-14-tour2-390.png)
- Rapprochement des sources : [e70-15-rapprochement-390.png](e70-15-rapprochement-390.png)
- Scénarios proposés : [e70-16-scenarios-390.png](e70-16-scenarios-390.png)
- **Vue simulation terrain** (autres couches éteintes, relief + bâtiments BD TOPO réels, site, concurrents, flux, bandeau et bouton Quitter) : [e70-20-simulation-terrain-390.png](e70-20-simulation-terrain-390.png)
- Sortie de la simulation (couches et panneaux restaurés, caméra revenue au cadrage dossier) : [e70-21-sortie-simulation-390.png](e70-21-sortie-simulation-390.png)
- Relance « 3 concurrents maximum » : [e70-30-relance-390.png](e70-30-relance-390.png), tour 1 [e70-31-relance-tour1-390.png](e70-31-relance-tour1-390.png), tour 2 [e70-32-relance-tour2-390.png](e70-32-relance-tour2-390.png)
- Cas santé Sedan : [e70-40-sante-390.png](e70-40-sante-390.png), scénarios santé [e70-41-sante-scenarios-390.png](e70-41-sante-scenarios-390.png)

## Mesures vérifiées dans la page (prod)

- Mode simulation : `body.atlas-simulation-mode = true`, bandeau `#atlasSimBanner = true`, `ATLAS_LIVE.enabledIds() = []`, `#liveWorld = none`, `#edgeLayers = none`, `ATLAS_BUILDINGS.isEnabled() = true`, `stats = {status: "2541 bâtiments", drawn: 2541, loaded: 3052, lod: "proche"}`, caméra `lat 48.0718, lon 1.3207, zoom 16000, lens Globe`, overlay `{points: 17, lines: 2, simulation: true}`.
- Sortie : `isSimulationMode() = false`, bandeau retiré, `#liveWorld` et `#edgeLayers` de nouveau visibles, caméra restaurée (`lat 48.07, lon 1.32, zoom 16000`).
- Santé : `Généralistes RPPS — Sedan : 19 (114,0 /100 000 hab.)`, Wadelincourt 0, Glaire 0, Floing 1 (44,1), source Annuaire Santé RPPS millésime 2026-12-23.

## Limites connues montrées

1. Google News RSS et GDELT DOC 2.0 échouent depuis le Worker (délai dépassé / 503, quota) : les actualités retenues viennent de Bing News RSS (date + URL réelle décodée). La recherche ciblée projets échoue souvent et l'échec est écrit.
2. Le tour 2 du modèle peut échouer par limite de sous-requêtes du Worker sur les dossiers lourds (santé) : repli déterministe écrit.
3. Le site de simulation est le centre de commune (pas une parcelle géocodée) ; les concurrents sans coordonnées sont placés au centre de leur commune ou non affichés ; le bâti réel vient de BD TOPO IGN (TMS z15-19), le relief du DEM ATLAS.
4. Les scénarios sont des calculs sur chiffres réels lus avec hypothèses écrites [H] ; ni panier moyen ni chiffre d'affaires commercial ne sont mesurés, DVF porte sur les logements.
