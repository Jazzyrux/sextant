---
date: 2026-12-17
session: "freebuff/7313222726db7432d79f4b14"
sujet: "ATLAS étape 28 : plafond CPU Worker WFS, relais brut EPCI/communes, qualité 977/23"
type: fait_verifie
notes: "[[INDEX]], [[CONTEXTE]]"
source: "Mesures live 2026-12-17 : curl data.geopf.fr count=6000 (numberReturned=5000), benchmarks Node queryZoneStream/queryZoneRaw, fichiers docs/france/FLUX-WFS.md, docs/ATLAS-SIMULATIONS.md, src/layers/atlas/simulationQualiteSnapshot.js."
statut: apprentissage
---

# ATLAS étape 28 : plafond CPU Worker WFS, relais brut EPCI/communes, qualité 977/23

Le WFS admin France complet (régions 37,979,970 o en 8,2 s ; départements 44,564,294 o en 6,9 s ; EPCI 694 objets ~100,3 Mo ; communes 17 464 objets ~337 Mo en 4 pages de 5 000) échoue dans le Worker Cloudflare non par mémoire mais par CPU (~2–3 s par invocation, mesuré avec /__loop et /__streamloop). Géoplateforme plafonne aussi count/maxFeatures à 5 000 objets par requête (vérifié : count=6000 et maxFeatures=6000 renvoient numberReturned=5000, numberMatched=17464). Solution : queryZoneRaw streame les GeoJSON bruts paginés (comptage resultType=hits, reprise suffixe ],"totalFeatures", sortie tamponnée 512 Kio) et le client public/atlas/wfs-flux.js normalise les géométries brutes ; queryZoneDirect relaie sans copie JS le corps brut EPCI (une page, 694 objets). En Node, le chemin transformé queryZoneStream reste complet. Qualité 1 000 cas : 977 réels, 23 bloqués (14 DVF absents, 6 permis étrangers sans source spatiale, 3 routes au-delà de 50 000 objets), 0 erreur, 97,7 %. Accueil : coût réel load 666 ms, FCP 368 ms, responseEnd 135 ms (~260 Ko) ; les 4,57 s venaient de networkidle et des requêtes IA différées. tests/atlas-receipts.test.mjs réparé (copies complètes).
