---
date: 2026-12-23
session: "ATLAS étape 61 — chat 7313222726db7432d79f4b14"
sujet: "Chat IA ATLAS : isoler la simulation via le binding de service, limite réelle ~20 sous-requêtes"
type: piege
notes: "[[INDEX]]"
source: "commits e98246eb et 07c7aaf1 ; sonde node /api/ai/chat « Lance la simulation ATL-00310 » 9,7 s score 35,9 ; rafale /tmp/e61-after-burst.txt"
statut: apprentissage
---

# Chat IA ATLAS : isoler la simulation via le binding de service, limite réelle ~20 sous-requêtes

Dans le chat IA du Worker ATLAS, exécuter la simulation ATL-00310 directement dans l'invocation (11 fetchs amont + assets + 3 appels fournisseur) dépasse la limite plateforme de sous-requêtes : score faux 0 puis « Too many subrequests ». Correctif : appeler /api/atlas/simulation via le binding de service AtlasSiteLoopback (compté 1 dans le budget du chat, invocation distincte avec son propre quota). Résultat mesuré : 9,7 s, score 35,9/100, 30 mailles, 0 conforme. Le 502 nu « Site unavailable » de l'hébergeur reste visible sur une requête brute (2/10 en rafale) : seule la reprise client (resilience.js) le masque.
