---
date: 2026-12-14
session: "chat 684d07bfe1dffee2d7bff236 (globe iPhone / fond lisible)"
sujet: "ATLAS — retirer une couche de points par le dessin, sans toucher aux données"
type: best_practice
notes: "[[volumes/vol-01/11-une-interface]]"
source: "commits 560df64e et 7cc6685d · public/atlas/live-layers.js · src/atlasDvfHeat.test.mjs (6 tests)"
statut: apprentissage
---

# ATLAS — retirer une couche de points par le dessin, sans toucher aux données

Une couche de points réels qui recouvre l imagerie se corrige dans la seule peinture : opacité continue en échelle logarithmique du zoom (celle du zoom, pas linéaire), retrait complet dès que la couche de détail de la fenêtre est dessinée, état retenu pour ne pas revenir en arrière, et case de couche qui la rallume. Deux pièges : (1) l activation automatique au zoom doit être distinguée d un clic, sinon rien ne se retire jamais ; (2) le retrait ne doit pas dépendre seulement d un appel réseau, sinon une requête qui traîne laisse la couche allumée et elle revient en zoomant.
