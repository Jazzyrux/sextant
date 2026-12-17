---
date: 2026-12-17
session: "freebuff/5220083374105c0ee33de59c"
sujet: "Étape 33 — la simulation serveur consomme le curseur WFS par tranches"
type: fait_verifie
notes: "[[INDEX]], [[CONTEXTE]]"
source: "scripts/atlas-simulation.mjs ; tests/atlas-etape33-simulation-wfs-curseur.test.mjs ; preuve Node ATL-02352 ; docs/france/FLUX-WFS.md ; docs/ATLAS-SIMULATIONS.md"
statut: apprentissage
---

# Étape 33 — la simulation serveur consomme le curseur WFS par tranches

La simulation serveur (scripts/atlas-simulation.mjs) n’appelle plus /api/atlas/wfs-zone en un seul appel pour les couches brutes : le helper exporté chargerWfsZoneComplet demande startIndex=0 puis enchaîne nextStartIndex jusqu’à done, concatène les features et additionne pages, bytes, latencyMs et chunks. Même logique en Node et dans le Worker ; la route sans startIndex et les couches stream/direct gardent leur comportement.
Contrôles : une tranche en échec renvoie « Tranche WFS N en échec : … » avec compteurs cumulés (objectsRead = max(features déjà assemblées, objectsRead absolu de la route), matched, pages, bytes, latencyMs, responseStatus) ; un curseur non progressif, un matched qui change entre tranches ou features.length !== matched produisent des blocages nommés (Curseur WFS non progressif, Pagination WFS incohérente, Pagination WFS incomplète). Piège : en mode curseur, blocked.objectsRead de la route est déjà absolu (pageIndex*size) ; ne pas l’additionner aux features déjà lues.
Preuve Node Landes ATL-02352 : HTTP 200, ok:true, statut resultat, score 52,8, 0 blocage ; wfs:roads ok, objets=objetsLus=145923, pages=30, bytes=124261010, fallback:false ; hits WFS indépendant numberMatched=145923 ; réseau 5 requêtes hits (5 tranches) + 30 pages GetFeature, durée 38,9 s — mêmes 145923 objets et 124261010 octets qu’à l’étape 30.
Tests : tests/atlas-etape33-simulation-wfs-curseur.test.mjs 3/3, tests/atlas-etape32-wfs-curseur.test.mjs 3/3, etape30 + simulations + simulations-engine = 20/20 ; lint, lint:atlas (21 scripts), check:boundaries, build (244 assets / 13848 sources), MCP 46/46, index --check 0.
Contrôle court France --sample=100 --seed=20261217 --scope=metropole : 34 cas, 31 réels (91,2 %), 3 bloqués zone-flux:entreprises (amont momentané), 0 erreur, aucun blocage WFS. Limite plateforme : si toutes les tranches sont appelées dans une même invocation Worker, le quota de 50 sous-requêtes subsiste ; la preuve fournie est Node.
