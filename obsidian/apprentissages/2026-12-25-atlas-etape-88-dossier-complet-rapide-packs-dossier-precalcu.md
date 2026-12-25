---
date: 2026-12-25
session: "freebuff/876f666a964d520857e624b4"
sujet: "ATLAS étape 88 — dossier complet rapide : packs dossier précalculés hors requête, repli daté, lectures R2 parallèles"
type: best_practice
notes: "[[INDEX]], [[CONTEXTE]]"
source: "commit e57f5bbf ; captures/e88-etape88.md ; captures/e88-local-dossier-{froid,chaud}.json ; captures/e88-profil-{avant,apres}.json ; captures/e88-packs-journal.json ; tests ciblés 26/26 ; build et lint:atlas OK ; quota Sites dailyR2ClassA 5337/5000 le 2026-12-25"
statut: apprentissage
---

# ATLAS étape 88 — dossier complet rapide : packs dossier précalculés hors requête, repli daté, lectures R2 parallèles

La requête normale du dossier constructibilité ne fait plus aucun appel lourd : ni WFS cadastre, ni archive Etalab, ni WFS GPU zone_urba, ni lecture de detail-XX.json (2 Mo). Elle lit un index de packs par département + un pack dossier compact par commune (dossier complet précalculé hors requête : parcelles, contraintes, classement, verdicts, carte, fiche) et, si la commune n'a pas de pack, un repli daté qui écrit source absente, URL, code HTTP, raison et date sans bloquer ni appeler le réseau. Les 7 dimensions du cache sont demandées en parallèle avant l'émission de l'événement coeur. Profil mesuré localement (actifs publics, R2 80 ms simulé), 4 communes avant/après : total 703–1447 ms → 243–271 ms ; cadastre WFS 150–842 ms → 0 ; pack de détail 12–37 ms → 0 ; GPU 247 ms → 0. Mesure locale 100 communes graine 2026122591 : froid p95 premier écran 189 ms, dossier complet p50 327 / p95 361 / max 421 ms ; chaud p95 premier 85 ms, dossier p95 191 ms ; 0 échec, nbval 8/8, budget 0. Piège d'exploitation : le quota Sites gratuit dailyR2ClassA (5000 écritures/listages R2 par jour) a été atteint (5337) le 2026-12-25 et a suspendu le site en HTTP 429 ; aucune publication, mesure publiée, capture ni tranche de préchauffage n'a pu être faite avant la remise à zéro du 2026-12-26T00:00Z. Limite produit : une commune sans pack obtient un verdicts en blocage daté (pas de candidat) ; le préchauffage des 91 demandes restantes et leur précalcul sont la suite prioritaire.
