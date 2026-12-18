---
date: 2026-12-18
session: "freebuff/5220083374105c0ee33de59c"
sujet: "Modèle personnel ATLAS : classifieur linéaire compact entraîné sur CPU, branché MCP et chat avec repli"
type: best_practice
notes: "[[INDEX]], [[CONTEXTE]]"
source: "docs/ATLAS-MODELE-PERSONNEL.md ; public/data/atlas-policy/training-report.json ; node scripts/train-atlas-policy.mjs ; commandes lint/build/MCP"
statut: apprentissage
---

# Modèle personnel ATLAS : classifieur linéaire compact entraîné sur CPU, branché MCP et chat avec repli

Audit : pas de GPU, ni numpy/PyTorch/ONNX, 4 vCPU, 15 Gio de RAM, Node 24 pur retenu. scripts/atlas-modele-dataset.mjs génère 21 469 exemples réels (18 327 train / 3 142 validation, graine 20261218) depuis 207 couches, 10 000 cas, 52 sources cas, 239 skills et 90 sources live échantillonnées (6 shards sur 70) ; aucun identifiant de couche/cas en dur. scripts/train-atlas-policy.mjs entraîne en ~47 s un modèle à 5 têtes softmax linéaires (traits creux hachés dimension 384, 2 080 classes), SGD 30 époques lr 0,8, poids public/data/atlas-policy/policy-model.json (6,31 Mo) + training-report.json. Validation séparée : outil 15,75 % → 99,94 %, couche 0,22 % → 99,34 %, paramètres exacts 0,03 % → 99,27 %, combiné 0 % → 99,27 % ; familles faibles : skill 74,24 %, lecture-couche 91,30 %, action-carte 98,51 %, liste-couches et référentiels 1 exemple chacun. Branchement : outil MCP atlas_modele_personnel + ressource atlas://modele-personnel (mcp/sextant-3d/modelePersonnel.mjs, override ATLAS_POLICY_MODEL), outil chat atlas_modele_personnel dans scripts/site-worker.mjs lisant l’asset /data/atlas-policy/policy-model.json sans fs ; repli propre ok:true disponible:false/repli:true avec conseil si modèle absent ou confiance < 0,45. Limite vérifiée : une paraphrase libre (« Affiche les routes du département des Landes ») donne la bonne couche mais confiance 0,2812 → repli:true ; ce n’est pas un LLM, les 99,9 % valent pour des exemples i.i.d. du générateur. Le corpus du chat 96ab2fe4 était absent de main ; il sera détecté automatiquement sous public/atlas/ au prochain entraînement. Tests : tests/atlas-modele-personnel.test.mjs (4 tests), MCP 48/48, lint, lint:atlas, check:boundaries, build verts.
