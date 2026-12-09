# Catalogue — Nautique, Australie (pays #6)

Premier domaine livré par la vague W01. Il répond à une seule question bornée :
**ce navire est-il lié à une société australienne enregistrée, et que dit le
registre ?**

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
- Refuser une question hors du périmètre, sans la présenter comme validée.

**Ne traite pas**

- Les sociétés australiennes réelles : `chain/AU` documente le registre ASIC,
  mais le jeu de données n'est pas installé dans cette instance.
- La propriété actuelle d'un navire, sa cargaison, son assurance, ses litiges.
- L'histoire du navire : construction, découverte, renflouement, équipage.
- Les navires hors des eaux australiennes.
- La météo, les vols, les marchés financiers, la population, la cuisine.

## Capacités et statuts

| Capacité | Statut | Preuve | Limites |
| --- | --- | --- | --- |
| Question bornée en langage naturel | `terminee` | `src/nautique/engine.js`, `src/nautique/questions.js` ; `node scripts/replay-questions-nautique.mjs` → 21/21 le 2026-12-09 ; `obsidian/execution/catalogue/rapport-verification-W01.md` | Tournures déterministes ; une question libre sans nom de navire n'est pas comprise |
| Fiche de preuve par affirmation décisive | `terminee` | `obsidian/execution/catalogue/contrat-W01.md`, rendu `src/nautique/page.js`, rapport du vérificateur | Une donnée réelle ou la fixture ; l'IMO est inconnu, les enregistrements n'en portent pas |
| Périmètre affiché et refus hors domaine | `terminee` | `src/nautique/states.js`, questions Q12 à Q16 et Q20 à Q21 ; deux passes du vérificateur, deux écarts corrigés | Refus lexical : un sujet non prévu qui nomme un navire peut passer pour une question du domaine |
| Identifier une épave réelle australienne | `terminee` | `data/nautique/australia-wrecks.json` : 67 enregistrements Wikidata, CC0, extrait du 2026-12-09T07:47:19.877Z ; `node scripts/nautique-extract.mjs --check` rend `ok` | Seulement les épaves qui ont un article Wikipédia ; EMODnet ne couvre pas l'Australie |
| Lien avec une société australienne réelle | `idee_a_qualifier` | Aucune pièce réelle : `chain/AU` documente le registre, mais aucun jeu ASIC n'est installé et `services/hub` n'en sert aucun | Le lien réel n'est ni établi ni exclu ; la fixture ne prouve qu'un affichage |
| Registre ASIC réel (`Corporations Act 2001` s 1274) | `prete` | `chain/AU/dossier/AU-dossier.md` : opérateur ASIC, loi s 1274, ACN 9 chiffres mod 10, ABN 11 chiffres mod 89, jeu CC BY 3.0 AU, 4 468 610 lignes, 15 colonnes, hebdomadaire le mardi | Jeu non installé : aucune société n'est interrogée ; les ACN affichés sont une fixture |
| Rejouer le jeu de questions annoté | `terminee` | `src/nautique/questions.js` (21 questions), `scripts/replay-questions-nautique.mjs` ; passe du 2026-12-09 : 21/21, `obsidian/execution/preuves/W01/replay-questions.json` | Le rejeu lit l'extrait daté, pas `/api/shipwrecks` en direct ; la route en direct a été contrôlée à part (200, 3,6 Mo) |
| Séparer accès public, redistribution, apprentissage | `terminee` | `src/nautique/states.js` (`RIGHTS`), trois champs par affirmation, rejeu qui refuse une valeur non redistribuable ; 13 affirmations contrôlées par le vérificateur | Aucune source réelle non redistribuable n'est branchée : le masquage est vérifié par test, pas sur une source réelle |

## Ce qui n'est pas prouvé

- **Le jeu ASIC n'est pas installé, mais le dossier existe.** `chain/AU` —
  opérateur ASIC, `Corporations Act 2001` s 1274, ACN 9 chiffres mod 10, ABN
  11 chiffres mod 89, CSV CC BY 3.0 AU de 4 468 610 lignes — est présent sous
  forme documentaire. Aucun CSV/ZIP ASIC n'est dans le dépôt ni dans
  `services/hub` : aucune société réelle n'est lue.
- **La fixture est une fixture.** `src/nautique/register-fixture.js` contient
  deux sociétés fictives. Leurs ACN passent le contrôle mod 10 réel, mais ils ne
  désignent aucune entité. L'interface le dit à l'écran, pas seulement ici.
- **Le lien avec une société réelle reste une `idee_a_qualifier`.** Le parcours affiche un
  lien de fixture pour prouver le comportement. Il ne convertit pas cette idée
  en fonctionnalité validée.
- **Les données de navire sont réelles mais partielles.** L'extrait contient 67
  épaves Wikidata des eaux australiennes, avec l'identifiant source
  (`wikidata:Q…`) et parfois l'année. Une valeur absente s'affiche « inconnu ».
  Aucun IMO n'est présent.
- **Aucun chiffre n'est inventé.** Une donnée manquante s'écrit « inconnu », avec
  ce qu'il faudrait pour la connaître.
- **Les droits sont trois questions séparées.** Accès public, redistribution et
  apprentissage ne sont jamais fusionnés. Une source dont la redistribution n'est
  pas établie garde sa provenance visible et cache sa valeur.
- **Les garde-fous vivent dans le dépôt réel.** `ci`, `qa-front` et
  `scripts/qa-front-guards.mjs` sont présents sur `main` (8888a9c). Leur passage
  sur la branche W01 est la preuve qui manque dans ce fichier ; elle est donnée
  par l'exécution GitHub Actions de la PR, pas par une exécution locale.

## Preuve de ce catalogue

- `node scripts/nautique-extract.mjs --check` — l'extrait est réel, complet et
  daté.
- `node scripts/replay-questions-nautique.mjs` — rejoue les 21 questions sur
  l'extrait. Passe du 2026-12-09 : 21/21 (14 dans le domaine, 7 hors domaine),
  code de sortie 0 ; `--write` a écrit
  `obsidian/execution/preuves/W01/replay-questions.json`.
- `node --test src/nautique/engine.test.mjs` — 19 tests, 0 échec.
- `obsidian/execution/catalogue/rapport-verification-W01.md` — rapport du
  vérificateur indépendant, deux passes sur la vraie base. Première passe :
  21/21, 19/19 tests, mais 2 échecs de sujet trouvés en falsifiant le
  périmètre ; ils sont corrigés et couverts par deux tests. Seconde passe :
  21/21, 19/19, aucune erreur de sujet restante ; une formulation imprécise sur
  le comptage des navires de l'extrait.
- `/nautique.html` servi par `services/web/server.mjs` : page 200, route
  `/api/shipwrecks` 200 (3,6 Mo), parcours vérifié dans un navigateur.
