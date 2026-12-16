---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "Actualités d’un lieu : preuve mesurée et désambiguïsation par le contexte du point"
type: best_practice
notes: "[[INDEX]], [[CONTEXTE]]"
source: "public/atlas/place-sheet.js (newsArticleProofs, newsKeptProofs, newsExactNameProof, resolveNewsContext, renderNews) ; tests/atlas-place-sheet.test.mjs (3 tests ajoutés, 35/35) ; recette 20 points graine 20261217 du 16/12/2026"
statut: apprentissage
---

# Actualités d’un lieu : preuve mesurée et désambiguïsation par le contexte du point

Dans public/atlas/place-sheet.js, un article n’est retenu que par une preuve mesurée sur le texte lu : occurrence autonome du nom exact (pas dans un toponyme composé comme Loguivy-Plougras, pas après un prénom ou un mot capitalisé comme Louis BEUTIN, pas suivi d’un qualificatif comme Saint Julien l’Hospitalier ou Nordheim (Québec)), code postal/INSEE, toponyme voisin d’une couche déjà lue, ou coordonnées du point citées. Pour un nom ambigu (plusieurs résultats du géocodeur par nom), la requête part sur le nom + contexte déduit du géocodage inverse (code postal d’abord, sinon département/région/INSEE/toponyme voisin), et l’article doit joindre une preuve de contexte au nom exact. Un code postal seul est refusé si le texte nomme une autre commune du même code postal (paires lues dans geo.api.gouv.fr/communes?codePostal=). Sans article retenu, la fiche affiche « aucun article pertinent trouvé pour ce lieu » avec la date et le nombre d’articles lus/rejetés. Aucune liste de communes, de mots ni de fournisseurs d’actualités n’est écrite dans le code.
