---
date: 2026-12-09
session: "audit direction ATLAS P000 — demande de Jules du 9 décembre 2026"
sujet: "Audit données a2e47ab : provenance historique et masquage exigent des corrections"
type: fait_verifie
notes: "[[execution/conception/etat-reel]], [[execution/05-etat-et-preuves]], [[execution/volumes/02-conception/taches/V02-E04-T01]]"
source: "SHA a2e47abd984a15f0dc46bf48549992433dce1eb5 ; docs/cadrage/2026-12-09/preuves/reproduire-donnees.mjs et audit-donnees-resultats.json ; annexe audit-donnees.md"
statut: apprentissage
---

# Audit données a2e47ab : provenance historique et masquage exigent des corrections

Reproductions synthétiques : une entrée EMODnet hors Australie est comptée comme australienne et attribuée à Wikidata ; historyFor qualifie inchangé sans comparer d'ancien record ; applyRights masque value mais laisse coordonnées dans answer, claim.text et vessel. Une mesure vide ancienne devient zéro ; des requêtes commencent après budget expiré. MCP entreprises renomme dates techniques ; helper de changements dormant non raccordé échoue avec contrat SQL et assimile absence à fermeture. Catalogue : 13 848 entrées dont 12 712 boîtes, 43 couches ; sonde historique 150 boîtes ne prouve pas chacune. Les chiffres entreprises restent ceux du rapport du 29 novembre. Les détails, preuves et recettes sont dans l'annexe audit-donnees. Aucune fuite privée ni panne générale de production ne sont alléguées.
