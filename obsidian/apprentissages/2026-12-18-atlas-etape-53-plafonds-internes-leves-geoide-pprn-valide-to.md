---
date: 2026-12-18
session: "freebuff/5220083374105c0ee33de59c"
sujet: "ATLAS étape 53 : plafonds internes levés, GeoIDE PPRN valide, Token Harbor réel"
type: fait_verifie
notes: "[[INDEX]], [[CONTEXTE]]"
source: "docs/sources/ETAPE52-CONNEXIONS-PLAFONDS.md §Étape 53 ; tests ciblés 158/158 ; MCP 48/48 ; mesures réelles 18/12/2026"
statut: apprentissage
---

# ATLAS étape 53 : plafonds internes levés, GeoIDE PPRN valide, Token Harbor réel

Les plafonds internes de src/layers/franceIgn sont levés par défaut (BAN index 10k/8 pages/16 Mo supprimés, Melodi 30 req/min conservée comme limite fournisseur INSEE surchargeable par melodiMinIntervalMs, WFS_STREAM_MAX_PAGES 18 sans Math.min, FLUX_MAX_OBJECTS/PAGES/BYTES et DEFAULT_MAX_GEOCODE/entreprises/permis à Number.MAX_SAFE_INTEGER) ; les lectures complètes BAN Paris 26 656 objets et curseurs BAN/WFS fonctionnent (tests 158/158). GeoIDE PPRN répond 200 avec map encodé et URLSearchParams (381/502 entrées 200 avec wfs:member ; Normandie 45 834 o, 10 entités réelles) : le 500 venait d'une URL mal encodée, pas du serveur. Anglet data.gouv reste bloqué nommé (4 ressources ODS 404 Huwise) ; Planespotters rétabli 200 avec User-Agent applicatif (et Origin/Referer navigateur) ; Token Harbor testé réel avec clé locale (models 200 100 modèles 4 free, chat 200 OK) ; AISStream non testé, aucune clé locale. Sources lentes mesurées : franceseisme 6,7 s, annuaire éducation 8,8 s, ODS santé 4,9 s, RES 141,3 s (354 Mo), Oùra 64,0 s (110 Mo).
