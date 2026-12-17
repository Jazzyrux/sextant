---
date: 2026-12-17
session: "freebuff/5220083374105c0ee33de59c"
sujet: "ATLAS étape 29 : Token Harbor prioritaire, modèle :free dynamique et 429 avec Retry-After"
type: fait_verifie
notes: "[[INDEX]], [[CONTEXTE]]"
source: "node scripts/atlas-ai-check.mjs (appel réel court, 2026-12-17) ; node --test server/providers/ai.test.mjs tests/atlas-ai-chat.test.mjs tests/atlas-worker-flux.test.mjs tests/atlas-etape29-tokenharbor.test.mjs (44/44) ; lint, lint:atlas, check:boundaries, build, MCP 46/46 et apprentissages-index --check verts."
statut: apprentissage
---

# ATLAS étape 29 : Token Harbor prioritaire, modèle :free dynamique et 429 avec Retry-After

Le registre partagé src/services/aiProviders.js place Token Harbor (https://tokenharbor.ai/v1, clé TOKENHARBOR_API_KEY) avant Freebuff, NVIDIA, OrcaRouter, OpenRouter et DeepSeek dans le Worker scripts/site-worker.mjs et le proxy serveur server/providers/ai.js. Le modèle est découvert par GET /v1/models : seuls les ids :free ou aux deux prix input_usd_per_1m/output_usd_per_1m à 0 sont gardés, DeepSeek V4.1 Flash est préféré sinon premier gratuit ; aucun id payant n’est choisi ni appelé. Cache 10 min par instance (échec 60 s, 32 entrées max), un seul nouvel essai sur 400/404 model_not_found, et HTTP 429 rendu avec code RATE_LIMITED, message clair et Retry-After sans boucle de retry. /api/ai/status annonce provider tokenharbor, modèle :free, free true et la liste gratuite sans jamais exposer la clé ; liste gratuite vide = repli sur le fournisseur suivant/keyless. Preuve réelle courte du 2026-12-17 via scripts/atlas-ai-check.mjs : 4 modèles gratuits annoncés (mimo-v2.5:free, deepseek-v4-flash:free, deepseek-v4.1-flash:free, mimo-v2.6-flash:free), requête envoyée sur requestedModel deepseek-v4.1-flash:free, réponse upstream model deepseek-v4.1-flash et texte OK ATLAS ; aucune copie de la clé conservée. Piège corrigé : aiWorkerKeyedConfig doit propager dynamicFreeModel, sinon le retry model_not_found ne part pas et le repli keyless masque l’échec. Tests simulés 44/44, MCP 46/46, lint/lint:atlas/boundaries/build verts. Aucun site publié et aucun secret posé sur le Worker : 91c05484 doit poser TOKENHARBOR_API_KEY en secret Worker après son étape 28.
