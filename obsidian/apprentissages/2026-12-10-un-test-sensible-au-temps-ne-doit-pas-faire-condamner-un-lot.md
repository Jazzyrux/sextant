---
date: 2026-12-10
session: "doublons groupe 5, lot 11a"
sujet: "Un test sensible au temps ne doit pas faire condamner un lot"
type: piege
notes: "[[sextant]], [[tests]]"
statut: apprentissage
---

# Un test sensible au temps ne doit pas faire condamner un lot

La suite complete de sextant a echoue une fois sur server/providers/news/keyed.test.mjs ("a failing file gets one strike a round, not three within seconds") : 1 au lieu de 2 strikes. Le meme fichier passe 42/42 trois fois de suite lance seul, et la suite relancee donne 14 035 pass, 0 echec. Le test mesure un delai reel ; sous charge il bascule.

Regle : avant de declarer un lot rouge, relancer le fichier fautif seul, puis la suite. Ne jamais modifier ce test pour faire passer un lot qui n a rien a voir avec lui, et ne pas fusionner tant que la cause n est pas nommee.
