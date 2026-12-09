---
date: 2026-12-09
session: "audit direction ATLAS P000 — demande de Jules du 9 décembre 2026"
sujet: "Une preuve de livraison relie code environnement et usage avec leurs versions"
type: best_practice
notes: "[[execution/05-etat-et-preuves]], [[execution/conception/architecture-incrementale]]"
source: "docs/cadrage/2026-12-09/10-preuves.md, 07-livraison-et-recette.md, preuves/github-snapshot.json, preuves/pages-etat.json ; build local code 0 ; diagnostics conservés"
statut: apprentissage
---

# Une preuve de livraison relie code environnement et usage avec leurs versions

L'audit a compilé main et lu ses contrôles GitHub verts, puis reproduit des défauts malgré 126 tests ciblés verts. Pages sert le SHA audité et un état de workflows figé au build ; la tête main n'est pas la preuve du commit servi. deploy-image construit/teste sans déployer ; l'état de Render n'a pas été observé. Main était non protégée et rulesets vide au contrôle. PR32 utilise un sous-projet front sans lockfile : corriger la reproductibilité avant son intégration. Chaque livraison doit distinguer recette du code, de l'environnement et de l'utilisateur, conserver le SHA/versions/commandes, et faire relire la preuve par un rôle distinct. Le pilotage ne remplace pas ces niveaux par compte de couches, cellules, skills ou tests.
