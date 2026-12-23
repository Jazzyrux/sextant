---
date: 2026-12-23
session: "ATLAS étape 63 — cas métier au bout 7313222726db7432d79f4b14"
sujet: "ATLAS étape 63 — dossier métier déterministe dans le chat IA : 6 cas, budget 20 appels, cache RAE, OSRM table, RPPS non catégorisé"
type: piege
notes: "[[INDEX]]"
source: "commits a454d85b..0df95b86 ; prod atlas-etape63-20261223-11 ; captures/e63-cas1..6"
statut: apprentissage
---

# ATLAS étape 63 — dossier métier déterministe dans le chat IA : 6 cas, budget 20 appels, cache RAE, OSRM table, RPPS non catégorisé

Mesuré en prod (390×844) : un moteur dédié « dossier métier » intercepté dans aiChatRoute avant tout catalogue/assets répond aux 6 cas en 3-13 s sans aucune erreur technique visible. Points appris : (1) l'API Recherche d'Entreprises renvoie HTTP 429 depuis le Worker (IP egress partagée) et même via les miroirs translate.goog/r.jina.ai/microlink par intermittence -> cache local JSON par département et NAF (public/atlas/referentiels/entreprises-cache/<dept>-<NAF>.json, 293 fichiers, 14 Mo) avec matching_etablissements pour compter les établissements en commune et département du siège déduit du code commune (l'API département filtre sur les établissements, pas le siège : NET'UREL siège 14 remontait dans le 76). (2) Les filtres NAF/effectif/département sont appliqués à la source (tranches INSEE 11-12 = 10-49, 21-22 = 50-199) puis en flux (siège dans le département, création, nb établissements). (3) Tournée : une seule requête matrice OSRM table (osrm-table) pour 5 segments réels, repli routeLeg. (4) Santé : RPPS local n'a pas de spécialité par point -> généralistes/10 000 non mesurable, dit explicitement ; FINESS + CNAM + officines fournis à la place ; fichier FINESS 08 manquant reconstruit depuis open-finess enrichi. (5) zone_sources(Sedan) listait 0 source : ajout des 7 sources locales ATLAS avec millésimes. (6) Géocodage commune : geo.api.gouv.fr par département + contours (pas d'intercommunalité), Villemandeur résolu, jamais de donnée écartée faute de géocodage. (7) Budget borné (BUDGET_MAX=20), conclusion partielle avec ce qui est déjà lu si épuisé, message 503 public neutre. Limites : concurrents « <5 min » approchés par la commune ; totaux prospection limités à l'échantillon API ; surfaces foncières non mesurées.
