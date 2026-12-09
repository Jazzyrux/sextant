---
date: 2026-12-09
session: "audit direction ATLAS P000 — demande de Jules du 9 décembre 2026"
sujet: "Audit runtime a2e47ab : des échecs produisent de faux succès et des clôtures obsolètes"
type: fait_verifie
notes: "[[execution/conception/etat-reel]], [[execution/05-etat-et-preuves]]"
source: "SHA a2e47abd984a15f0dc46bf48549992433dce1eb5 ; docs/cadrage/2026-12-09/preuves/reproduire-runtime.mjs et audit-runtime-resultats.json ; annexe audit-runtime.md"
statut: apprentissage
---

# Audit runtime a2e47ab : des échecs produisent de faux succès et des clôtures obsolètes

Audit ciblé du SHA a2e47abd984a15f0dc46bf48549992433dce1eb5. Reproductions locales conservées : exit 7 donne done/succeeded ; timeout 1 s résout code 0 ; après reprise un ancien worker peut clôturer le job du nouveau ; POST city/rate retourne 405 avant le handler. 32 tests runtime existants restent verts. La boucle d'évolution nomme gain le manque de lignes, sans avant/après ; driveCity produit une fiche sans outils. Les recettes ouvertes ne prouvent pas le démarrage complet scheduler/harness/services. Les autres limites (health, enveloppe, gardes) sont qualifiées dans docs/cadrage/2026-12-09/annexes/audit-runtime.md. Ce constat ne certifie pas l'état d'une instance distante.
