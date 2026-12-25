---
date: 2026-12-25
session: "freebuff/876f666a964d520857e624b4"
sujet: "ATLAS étape 87 — dossier instantané : cache v87 par dimension, coeur SSE précoce, invalidation et actifs en parallèle"
type: best_practice
notes: "[[INDEX]], [[CONTEXTE]]"
source: "commits b292456e, 93f70acd, a133b118 ; captures/e87-dossier-instantane-froid.json et -chaud.json (graine 2026122588, 2026-12-25T03:55:24Z / 03:57:40Z) ; captures/e87-etape87.md ; tests ciblés 21/21, build et lint:atlas OK"
statut: apprentissage
---

# ATLAS étape 87 — dossier instantané : cache v87 par dimension, coeur SSE précoce, invalidation et actifs en parallèle

Le dossier constructibilité répond en SSE : événement coeur (commune, code, population, position, couverture, synthèse parcellaire) avant le détail lourd, puis une dimension à la fois jusqu'à final. Cache R2 v87 par commune et par dimension (commune, parcellaire, zonage, ppr, monuments, sites, verdicts), TTL 24 h, lecture datée, relecture après TTL, invalidation propre en parallèle. Mesure 100 communes graine 2026122588 sur publication 03 : froid p95 premier écran 989 ms (p50 605 ms), total p95 3 227 ms ; chaud p95 premier écran 677 ms (p50 361 ms), total p95 1 059 ms ; 0 échec, 0 dépassement de budget, 100/100 à 8/8 dimensions. Piège générique : invalider 18 clés R2 en séquentiel avant le coeur ajoutait ~1,5 s à froid ; passer en Promise.allSettled, lire commune et parcellaire en parallèle, et lire l'agrégat départemental léger avant le pack officiel a fait passer le p95 froid de 2 480 à 989 ms. Piège préchauffage : relire chaque marqueur de demande en JSON coûtait 16–27 s par tranche ; lister les clés et la métadonnée uploaded, puis ne charger que les marqueurs de la tranche, ramène la tranche de 2 communes à 2,6–6,1 s.
