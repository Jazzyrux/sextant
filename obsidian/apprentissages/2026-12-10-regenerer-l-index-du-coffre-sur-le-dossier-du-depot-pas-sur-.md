---
date: 2026-12-10
session: "doublons groupe 5, lot 11b"
sujet: "Regenerer l index du coffre sur le dossier du depot, pas sur le poste"
type: piege
notes: "[[sextant]], [[coffre]]"
source: "PR 52, commit e8f1b4d4"
statut: apprentissage
---

# Regenerer l index du coffre sur le dossier du depot, pas sur le poste

L index des apprentissages a ete regenere et pousse avec une note qui n etait pas dans le depot. L index annoncait 44 entrees, dont une absente du depot.

Consequence : le test coffre_apprentissages relit le dossier et filtre par type (mcp/sextant-3d/server.test.mjs, ligne 217) rend index_a_jour false sur un clone propre, et le job build - tests - lint echoue trois fois de suite.

Regle : avant de pousser obsidian/apprentissages/00-index.md, regenerer l index dans un dossier qui contient exactement les notes du depot. Verifier avec node mcp/sextant-3d/apprentissages-index.mjs --check dans un clone propre, pas seulement dans le dossier de travail.
