# Catalogue — Nautique, Australie (pays #6)

Premier domaine livré par la vague W01, étendu par W02 (dates, origines,
historique, corrections). Il répond à une seule question bornée : **ce navire
est-il lié à une société australienne enregistrée, et que dit le registre ?**

Le catalogue dit ce qui est prouvé, ce qui reste une idée, et ce qui n'est pas
traité. Un statut vient de `05-etat-et-preuves.md` : `idee_a_qualifier`,
`a_qualifier`, `prete`, `en_cours`, `bloquee`, `a_revoir`, `terminee`,
`abandonnee`.

## Périmètre

**Traite**

- Identifier une épave ou un navire dans les eaux australiennes, à partir des
  données ouvertes déjà servies par `/api/shipwrecks`.
- Dire si un lien avec une société australienne enregistrée est établi, et par
  quelle preuve.
- Dire « inconnu » quand la donnée manque, et nommer ce qu'il faudrait pour la
  connaître.
- Répondre sur la position enregistrée d'une épave.
- Montrer la date de la donnée et la date de la réponse, séparément.
- Comparer deux versions datées de l'extrait et nommer la correction.
- Refuser une question hors du périmètre, sans la présenter comme validée.

**Ne traite pas**

- Les sociétés australiennes réelles : `chain/AU` documente le registre ASIC,
  mais le jeu de données n'est pas installé dans cette instance.
- La propriété actuelle d'un navire, sa cargaison, son assurance, ses litiges.
- L'histoire du navire : construction, découverte, renflouement, équipage.
- Les navires hors des eaux australiennes.
- La météo, les vols, les marchés financiers, la population, la cuisine.

## Capacités et statuts

Base de preuve : `main` en `40faca6f7c722a76e842adbc6bf80c4bbdaea794`
(2026-12-09). `ci` : run 48267478589. `qa-front` : run 48267478614.

| Capacité | Statut | Preuve datée | Limites |
| --- | --- | --- | --- |
| Question bornée en langage naturel | `terminee` | `src/nautique/engine.js`, `src/nautique/questions.js` ; `ci` et `qa-front` verts sur `40faca6` (2026-12-09) ; rejeu local 29/29 (`rapport-W02.md`) | Tournures déterministes ; une question libre sans nom de navire n'est pas comprise |
| Fiche de preuve par affirmation décisive | `terminee` | `obsidian/execution/catalogue/contrat-W01.md`, rendu `src/nautique/page.js` ; `ci` vert sur `40faca6` (2026-12-09) ; rapport du vérificateur W01 | Une donnée réelle ou la fixture ; l'IMO est inconnu, les enregistrements n'en portent pas |
| Périmètre affiché et refus hors domaine | `terminee` | `src/nautique/states.js`, questions Q12 à Q16 et Q20 à Q21 ; `qa-front` vert sur `40faca6`, garde-fous 0/0/0 | Refus lexical : un sujet non prévu qui nomme un navire peut passer pour une question du domaine |
| Identifier une épave réelle australienne | `terminee` | `data/nautique/australia-wrecks.json` : 67 enregistrements Wikidata, CC0, extrait du 2026-12-09T07:47:19.877Z, présent sur `40faca6` ; `--check` rend `ok` | Seulement les épaves qui ont un article Wikipédia ; EMODnet ne couvre pas l'Australie |
| Lien avec une société australienne réelle | `idee_a_qualifier` | Aucune. **Preuve manquante** : un jeu ASIC installé et une règle de rapprochement vérifiée sur des cas connus | Le lien réel n'est ni établi ni exclu ; la fixture ne prouve qu'un affichage |
| Registre ASIC réel (`Corporations Act 2001` s 1274) | `prete` | `chain/AU/dossier/AU-dossier.md` : opérateur ASIC, loi s 1274, ACN 9 chiffres mod 10, ABN 11 chiffres mod 89, jeu CC BY 3.0 AU, 4 468 610 lignes, 15 colonnes. **Preuve manquante** : le fichier CSV/ZIP lui-même | Jeu non installé : aucune société n'est interrogée ; les ACN affichés sont une fixture |
| Rejouer le jeu de questions annoté | `terminee` | `src/nautique/questions.js` (29 questions) ; passe locale du 2026-12-09 : 29/29, preuve dans `obsidian/execution/preuves/W01/replay-questions.json` puis `rapport-W02.md`. Preuve locale, pas une étape de `ci` | Le rejeu lit l'extrait daté, pas `/api/shipwrecks` en direct ; la route a été contrôlée à part (200, 3,6 Mo, 7 979 enregistrements) |
| Séparer accès public, redistribution, apprentissage | `a_revoir` | `src/nautique/states.js` (`RIGHTS`), trois champs par affirmation, test de masquage sur `40faca6`. **Preuve manquante** : une source non redistribuable branchée | Aucune source réelle non redistribuable n'est branchée : le masquage est vérifié par test |

## Dates, origines, historique

Voir [rapport-W02](rapport-W02.md). En bref :

- Chaque réponse porte la date de la donnée et la date de la réponse, jamais
  fondues.
- Deux versions datées de l'extrait : 67 enregistrements (2026-12-09 07:47 UTC)
  et 7 979 (2026-12-09 07:54 UTC, route en direct). Même origine Wikidata : la
  seconde est une copie, pas une confirmation indépendante.
- Une réponse décisive compte 0, 1 ou 2 origines. Une seule origine n'est jamais
  présentée comme un consensus.
- Deux corrections réelles, datées, avec l'ancienne valeur conservée :
  propriété actuelle (fixture → inconnu) et état de `chain/AU` (absent → dossier
  présent, jeu absent).

## Ce qui n'est pas prouvé

- **Aucune reconstruction du passé de l'utilisateur.** L'historique compare deux
  versions datées d'un extrait ; il ne dit pas ce qu'un modèle savait.
- **Pas de poids de modèle.** Le rejeu documentaire ne prouve rien sur
  l'apprentissage.
- **Le jeu ASIC n'est pas installé, mais le dossier existe.** Aucun CSV/ZIP
  ASIC n'est dans le dépôt ni dans `services/hub` : aucune société réelle n'est
  lue.
- **La fixture est une fixture.** Deux sociétés fictives. Leurs ACN passent le
  contrôle mod 10 réel, mais ils ne désignent aucune entité. L'interface le dit
  à l'écran.
- **Les données de navire sont réelles mais partielles.** 67 épaves Wikidata,
  avec l'identifiant source (`wikidata:Q…`) et parfois l'année. Aucun IMO.
- **Aucun chiffre n'est inventé.** Une donnée manquante s'écrit « inconnu ».
- **Les droits sont trois questions séparées.** Une source dont la
  redistribution n'est pas établie garde sa provenance visible et cache sa
  valeur.
- **Les garde-fous vivent dans le dépôt réel.** `ci`, `qa-front` et
  `scripts/qa-front-guards.mjs` sont présents sur `main`. Leur passage vert sur
  `40faca6` est la preuve ; le rapport W01 la cite.

## Preuve de ce catalogue

- `node scripts/nautique-extract.mjs --check` — l'extrait est réel, complet et
  daté.
- `node scripts/replay-questions-nautique.mjs` — rejoue les 29 questions sur
  l'extrait. Passe du 2026-12-09 : 29/29 (20 dans le domaine, 9 hors domaine),
  code de sortie 0.
- `node --test src/nautique/engine.test.mjs` — 28 tests, 0 échec.
- `obsidian/execution/catalogue/rapport-verification-W01.md` — rapport du
  vérificateur indépendant de W01, deux passes.
- `obsidian/execution/catalogue/rapport-W02.md` — ce que W02 ajoute et ce qu'il
  ne prouve pas.
- `/nautique.html` servi par `services/web/server.mjs` : page 200, route
  `/api/shipwrecks` 200 (3,6 Mo).
