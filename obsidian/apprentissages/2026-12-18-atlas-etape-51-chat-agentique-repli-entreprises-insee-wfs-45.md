---
date: 2026-12-18
session: "freebuff/7313222726db7432d79f4b14"
sujet: "ATLAS étape 51 chat agentique : repli entreprises INSEE, WFS 45 s, tuiles sans 404, publication unique"
type: fait_verifie
notes: "[[obsidian/apprentissages/2026-12-18-atlas-etape-50-chat-agentique-en-ligne-plan-visible-passes-v]]"
source: "tête main 6af0eca0e28c027dfb60dc78446eb8e9d8286d07 (déploiement req-atlas-etape51-20261218-1, published:true) ; SSE Token Harbor et captures 390x844 du 2026-12-18"
statut: apprentissage
---

# ATLAS étape 51 chat agentique : repli entreprises INSEE, WFS 45 s, tuiles sans 404, publication unique

Étape 51 exécutée sur main à partir de d973353b, commit 6af0eca0e28c027dfb60dc78446eb8e9d8286d07 poussé sans force, une seule publication production (req-atlas-etape51-20261218-1, opération d21649e3, succeeded, published:true, deployed_at 2026-12-18T09:09:31Z). Aucune autre publication ensuite.

Corrections livrées : (1) repli entreprises dans scripts/site-worker.mjs : si atlas_zone_flux couche entreprises reçoit 429/5xx/transitoire, bascule dans la même invocation vers ouv-fr-entreprises-sirene via /api/atlas/zones?zoom=500 (INSEE SIRENE géolocalisé, maille 0,04°, somme exacte), résultat ok:true/fallback:true/code SOURCE_ALTERNATIVE, 1 action frameZone ouv-fr-entreprises-sirene, avertissement de population distincte ; (2) timeout outil WFS 45 s (toolTimeoutMsWfs dans meta.agent) borné par 90 s et 12 passes ; (3) manifeste local public/atlas/terrain-tiles.json (18 125 octets, 45 tuiles z7 + 527 z9 + 1 130 z11, généré depuis la branche terrain-data cf3b49e6) : terrain-dem.js ignore sans requête toute tuile hors manifeste ; (4) suite complète : --test-force-exit ajouté aux probes GC de scripts/run-unit-tests.mjs, total final imprimé.

Mesures locales : tests ciblés 13/13 ; suite complète [unit] total tests 15113 pass 15108 fail 0 skipped 5 todo 0 — 0/36 lot(s) en échec ; lint 0, lint:atlas 0, check:boundaries 0, build OK (244 assets, 13 848 sources, dist/atlas/terrain-tiles.json 18K) ; MCP 48/48.

Mesure unique d’accueil fraîche mobile 390×844 après publication : load 296 ms, loadEventEnd 272 ms, FCP 328 ms, transfert 9 945 octets, document 390/390 sans débordement, 0 réponse >=400, 0 erreur console, 0 erreur page. Modèle v5 en ligne /data/atlas-policy/policy-model.json : HTTP 200, 12 915 544 octets, sha256 e6c5f54d27c761b7d9586f5c681ba0cd2d139f9fa96e400f55eff8ecc479061c identique ; MCP atlas_modele_personnel non-repli (disponible true, repli false, version atlas-policy-1.2.0, proposition atlas_wfs_zone / lignes-france-roads confiance 0,9841) ; manifeste terrain-tiles 200 (3 zooms).

Preuves réelles Token Harbor SSE séquentielles sur le déploiement final :
(a) routes Landes « affiche les routes du département des Landes » : 42 179 ms, 3 passes, plan 3 étapes, 3 outils (atlas_plan, atlas_search_layers, atlas_wfs_zone), atlas_wfs_zone a réussi en 4 pages avec 20 000 objets lus / 352 716 correspondants (fini le timeout 20 s), 1 action frameZone lignes-france-roads, 3 vérifications 0 échec, done.ok true, 0 doublon.
(b) mission Oise « Prépare une mission de prospection des entreprises de l’Oise… » : 19 983 ms, 4 passes, plan 4 étapes, 5 outils ; l’API Recherche d’Entreprises a répondu directement cette fois (pas de 429) : 25 objets lus / 50 placés / 10 000 correspondants plafond / 1 page / 14 cellules / 205 473 octets, 1 action frameZone fr-entreprises, 5 vérifications dont 1 échec (atlas_zone_referentials NAF en WORKER_BUDGET), done.ok true ; conclusion donne les compteurs réels, la source et les blocages. Le repli INSEE SIRENE (544 717 établissements géolocalisés sur la bbox Oise, 666 zones / 5 976 cellules, prod HTTP 200) reste couvert par test unitaire et déployé pour les moments de saturation.
(c) « département de la Lune » : deux essais (24 960 ms puis 15 789 ms), 4 passes, le modèle appelle atlas_wfs_zone sans passer par atlas_geocode ; le résolveur de zone accepte l’homonyme géocodé « Rue du Département 75018 Paris » (bbox 2.31686,48.85639,2.40811,48.91639), lit 17 339 tronçons réels et émet 1 action frameZone Paris 18e ; la conclusion refuse explicitement la demande, dit que la zone n’existe pas, signale l’homonyme et que l’action est hors zone demandée. Le refus est donc textuellement propre mais une action carte parasite subsiste.
(d) « bonjour » : 2 770 ms, 1 passe, 0 plan, 0 outil, 0 action, 0 vérification, done.ok true.

Contrôle visuel réel mobile 390×844 par 4 captures (qa-fiches/etape51-mobile-390-plan.png, -passes.png, -verifs.png, -conclusion.png et -390.png) avec rejeu SSE réel de (b) dans le front publié : plan 4 étapes et passe 4/12 lisibles, 5 étapes d’outils avec vérifications « Vérifié · outil ok » et compteurs, conclusion avec titre/tableaux/zone lisibles, aucun débordement horizontal (document 390/390, messages 390/390, message 370 px). Lors de l’action carte frameZone, 0 requête 404 et 0 requête raw.githubusercontent en 404 : tuiles terrain demandées via le manifeste et servies en 200 ; une requête /api/atlas/zone-flux?layer=entreprises du front a répondu 503 (API amont saturée par intermittence), sans rapport avec les tuiles.

Faiblesses restantes : la source amont entreprises reste intermittente (le front peut recevoir 503 sur fr-entreprises ; la conclusion de (c) émet encore une action frameZone sur l’homonyme Paris 18e quand le modèle appelle atlas_wfs_zone directement au lieu d’atlas_geocode) ; la mission Oise s’arrête à 25 objets lus / 1 page (curseur partiel) et atlas_zone_referentials échoue en WORKER_BUDGET dans la même invocation ; le contrôle visuel ne porte que sur le rejeu SSE réel de (b), pas sur une capture d’un flux en direct.
