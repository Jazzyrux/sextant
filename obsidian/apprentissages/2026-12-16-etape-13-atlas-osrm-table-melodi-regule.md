---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "Étape 13 ATLAS : OSRM table public et régulation Melodi à 30 requêtes/minute"
type: methode
notes: "[[INDEX]], [[CONTEXTE]]"
source: "src/layers/franceIgn/zoneBusiness.js ; mesures live 2026-12-16"
statut: apprentissage
---

# Étape 13 ATLAS : OSRM table public et régulation Melodi à 30 requêtes/minute

La matrice de trajet tente d’abord l’opération publique OSRM `table` (`router.project-osrm.org` puis `routing.openstreetmap.de/routed-car`) avec un seul appel pour n×n distances/durées ; mesure live 3 points : 1 page, 1 384 o, 526 ms, 6 paires, 0 appel itinéraire. En cas d’échec ou de réponse invalide, le repli sur les paires Géoplateforme reste chiffré (`tableAttempts`, `tableProbe`). Chaque base OSRM publique est régulée à 1 requête/seconde (horloge et `sleep` injectables) et le plafond de 6 points reste affiché (`limit.maxPoints`). Melodi est régulé à 30 requêtes/minute (intervalle minimal 2 000 ms avant chaque requête, y compris les essais de préfixes) : la zone de 9 communes passe de 5,9 s à 20,1 s réels mais sans rafale, et `melodi {minIntervalMs, maxRequestsPerMinute, requests}` est visible dans la preuve. Les tests utilisent une horloge et un `sleep` simulés pour vérifier l’espacement sans attente réelle.
