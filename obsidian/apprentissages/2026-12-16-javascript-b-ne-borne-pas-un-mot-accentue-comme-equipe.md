---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "JavaScript — \b ne borne pas un mot accentué comme équipe"
type: piege
notes: "[[INDEX]], [[CONTEXTE]]"
source: "public/atlas/place-sheet.js teamQueries et fetchTrainingNews"
statut: apprentissage
---

# JavaScript — \b ne borne pas un mot accentué comme équipe

En RegExp JavaScript sans option u, \b se définit sur les caractères ASCII word (A-Za-z0-9_) : /\b(équipe|sélection)\b/ ne reconnaît ni le début de « équipe » ni « sélection » avec accents, car é est non-word. Conséquence observée : la requête ESPN simplifiée « équipe de France de football » devenait « équipe France » et ne trouvait aucune équipe. Utiliser des lookarounds Unicode /(?<![\p{L}\p{N}])(équipe|sélection|...)(?![\p{L}\p{N}])/giu pour retirer les mots accentués.
