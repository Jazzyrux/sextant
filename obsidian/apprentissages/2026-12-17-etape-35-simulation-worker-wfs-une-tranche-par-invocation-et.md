---
date: 2026-12-17
session: "freebuff/5220083374105c0ee33de59c"
sujet: "Étape 35 — simulation Worker WFS : une tranche par invocation et mode wfsOnly"
type: fait_verifie
notes: "[[INDEX]], [[CONTEXTE]]"
source: "scripts/atlas-simulation.mjs ; tests/atlas-etape35-simulation-worker-tranches.test.mjs ; preuves Node ATL-02352 et ATL-08682 ; docs/france/FLUX-WFS.md ; docs/ATLAS-SIMULATIONS.md"
statut: apprentissage
---

# Étape 35 — simulation Worker WFS : une tranche par invocation et mode wfsOnly

Le mode tranche de /api/atlas/simulation est activé par wfsOnly=1 ou wfsStartIndex. Il exige un cas/type avec couche WFS brute et une bbox (ou zone) ; wfsLayer est optionnel si une seule couche, sinon requis. Réponse 200 : ok, wfsOnly, statut tranche, wfsLayer, wfsLayers, startIndex, nextStartIndex, done, matched, objects, pages, bytes, latencyMs, chunked, complete, features. Erreur de tranche : 503 nommé source_bloquee wfs-zone:<couche> avec chiffres ; index/layer/bbox invalides : 400 nommé.
En runtime Worker (WebSocketPair ou navigator.userAgent Cloudflare), une simulation parente utilise creerTransportTranchesWfsWorker : chaque tranche est un sous-appel HTTP vers /api/atlas/simulation?...&wfsOnly=1, donc une invocation Worker séparée avec son propre quota de 50 sous-requêtes ; le parent boucle nextStartIndex jusqu’à done, assemble les features et finalise dans le moteur. Aucun état serveur, aucun hardcode, aucun plafond de données ; Node garde l’enchaînement en processus complet et inchangé.
Test de coupure : 12 objets, pageSize=2, slicePages=2, quota 6 sous-requêtes/invocation. Un appel unique coupe à la 2e tranche (Tranche WFS 2 en échec) ; 3 invocations wfsOnly (5 sous-requêtes chacune) assemblent 12/12 features, 6 pages, 3 tranches, compteurs et ordre identiques au mode direct sans quota. Autres cas : curseur non progressif bloqué et nommé (nextStartIndex=0), tranche en échec testée.
Preuves Node : Landes ATL-02352 HTTP 200 resultat score 52,8 0 blocage, wfs:roads objets=objetsLus=145923, pages=30, bytes=124261010, 5 hits (5 tranches), 52,4 s, numberMatched=145923 ; Oise ATL-08682 HTTP 200 resultat score 31,2 0 blocage, objets=objetsLus=180005, pages=37, bytes=138716063, 7 hits (7 tranches), 53,5 s.
Aucune modification de scripts/site-worker.mjs, public/atlas/, site-deploy.json ni src/services/aiProviders.js. Tests : etape35 3/3, etape33 3/3, etape32 3/3, etape30+simulations 9/9 = 18/18 (23/23 avec simulations-engine) ; lint, lint:atlas (21 scripts), boundaries, build (244 assets / 13848 sources), MCP 46/46, index --check 0. Reste : publier le commit et valider en production le sous-appel Worker à soi-même, le quota parent, la mémoire et le CPU.
