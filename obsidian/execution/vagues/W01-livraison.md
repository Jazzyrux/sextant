# W01 — Montrer une réponse utile et son périmètre

- Date : 2026-12-09
- Branche poussée : `freebuff/w01-nautique`, PR #30 sur `Jazzyrux/sextant`.
- Base réelle : `main` à `8888a9c0d7b8793da0d22a7d85c9971ca474844b`, lue par
  l'application GitHub du chat (`Jazzyrux/sextant`). La tête locale `b782f1a`
  était un arbre faux : elle ne portait ni `obsidian/execution/`, ni les
  workflows, ni `chain/AU`.
- Domaine : nautique, ancré sur l'Australie comme pays #6.

## Entrées réelles

Sur le vrai `main` (8888a9c) : `obsidian/execution/vagues/W01.md`, les workflows
`ci` et `qa-front`, `scripts/qa-front-guards.mjs` et `chain/AU/` sont présents.
`chain/AU` est un dossier documentaire (loi, format, sources) ; il ne contient
ni CSV ni ZIP ASIC, et `services/hub` ne sert aucun jeu australien.
Le vocabulaire d'état vient de `05-etat-et-preuves.md` : `idee_a_qualifier`,
`a_qualifier`, `prete`, `en_cours`, `bloquee`, `a_revoir`, `terminee`,
`abandonnee`. Chaque affirmation non prouvée est écrite « inconnu ».

## Ce que la vague livre

| Exigence | Où |
| --- | --- |
| 1. Question bornée, réponse courte, provenance | `/nautique.html#parcours`, `src/nautique/engine.js` |
| 2. Fiche de preuve par affirmation | `src/nautique/page.js`, contrat `obsidian/execution/catalogue/contrat-W01.md` |
| 3. Périmètre affiché et refus explicite | `src/nautique/states.js`, vues `#perimetre` et parcours |
| 4. Catalogue du premier domaine | `obsidian/execution/catalogue/nautique.md`, vue `#catalogue` |
| 5. Jeu de questions annoté et rejeu | `src/nautique/questions.js` (21 questions, 7 hors domaine), `scripts/replay-questions-nautique.mjs` |
| Vérificateur distinct | `obsidian/execution/catalogue/rapport-verification-W01.md` (2 passes sur cette base) |

## Affirmations et preuves

| Affirmation | Preuve | État |
| --- | --- | --- |
| Les épaves australiennes de l'extrait sont réelles | `data/nautique/australia-wrecks.json`, Wikidata CC0, 67 enregistrements, relevé du 2026-12-09T07:47:19.877Z ; `node scripts/nautique-extract.mjs --check` → `ok` | `terminee` |
| La route `/api/shipwrecks` sert les données | `curl` sur `services/web/server.mjs` : 200, 3 629 878 octets, 13,4 s ; 7 979 enregistrements au relevé du 2026-12-09 07:54 | `terminee` |
| Le parcours répond et affiche la preuve | Navigateur : Batavia → « lien par fixture — non prouvé », 4 fiches, bandeau fixture | `terminee` |
| Le lien avec une société australienne réelle est établi | `chain/AU` documente le registre, mais aucun jeu ASIC n'est installé ; la fixture reste la seule source | `a_qualifier` |
| Le registre ASIC réel est lisible | `chain/AU/dossier/AU-dossier.md` : ASIC, `Corporations Act 2001` (Cth) s 1274, CSV 4 468 610 lignes, CC BY 3.0 AU ; jeu non installé | `prete` |
| Le refus hors domaine est explicite | 7 questions hors domaine (Q12–Q16, Q20–Q21) ; 0 affirmation ; panneau de refus | `terminee` |
| Les droits sont séparés | Trois champs par affirmation ; masquage testé ; 13 affirmations contrôlées par le vérificateur | `terminee` |
| Le jeu de questions passe | `node scripts/replay-questions-nautique.mjs` → 21/21 | `terminee` |
| Le moteur est testé | `node --test src/nautique/engine.test.mjs` → 19/19 | `terminee` |

## Écarts trouvés et corrigés

Le vérificateur a falsifié le périmètre à chaque passe. Six défauts de
comportement ont été corrigés, et chacun a une question dédiée :

1. Un navire absent avec préfixe (`SS Koombana`) était refusé comme hors
   domaine → Q19.
2. Une question de position recevait la réponse de registre → Q17.
3. Une question sur l'existence d'une société contenant « Batavia » était
   routée vers l'épave → Q18.
4. Une question de découverte ou de construction recevait la réponse de lien →
   Q20, Q21.
5. « Quelle société possède le navire aujourd'hui ? » recevait le lien de
   fixture → propriétaire actuel `inconnu`, valeur nulle.
6. « Combien de sociétés sont enregistrées en Australie ? » était refusée comme
   hors domaine → `inconnu`, avec le jeu ASIC cité.

## Ce qui reste faux ou non prouvé

- Aucun lien réel navire ↔ société australienne n'est prouvé. La fixture ne
  prouve qu'un comportement d'affichage, et l'écran le dit.
- Aucune donnée ASIC réelle, aucun ACN réel, aucun ABN réel.
- Le masquage pour redistribution non établie est prouvé par test et par le
  rejeu, pas sur une source réelle non redistribuable branchée.
- Le rejeu porte sur l'extrait daté, pas sur `/api/shipwrecks` en direct.
- `ci`, `qa-front` et `scripts/qa-front-guards.mjs` : présents sur `main` et
  rejoués sur la branche par GitHub Actions. Le lien et le sha d'après fusion
  sont dans la réponse de livraison, pas dans ce fichier.
- Le moteur est lexical : il ne comprend pas une question libre sans nom de
  navire, et un sujet non prévu qui nomme un navire peut passer pour une
  question du domaine. Cette limite est écrite dans le catalogue.
