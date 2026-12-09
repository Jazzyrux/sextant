# Règles de session — Sextant / ATLAS

Ces règles valent pour **toute session** de ce dépôt, humaine ou agent, et pour tout chat
d'étude comme pour tout chat de code. Elles ne dépendent pas du modèle ni du client. Le
serveur MCP `mcp/sextant-3d/server.mjs` les rappelle dans ses `instructions` d'initialisation.

## 1. Lire `obsidian/CONTEXTE.md` en premier

Ouvrir `obsidian/CONTEXTE.md` avant tout autre fichier du coffre. C'est le point d'entrée :
projet en dix lignes, état des six volumes, décisions déjà écrites, points bloquants,
engagements à ne pas reprendre, règles de lecture (deux paginations, `statut: proposition`).

Par le MCP : la ressource `coffre://CONTEXTE.md`, ou l'outil `coffre_contexte`. Puis
`coffre://INDEX.md` / `coffre_index` pour savoir où une question est traitée.

## 2. Chercher dans le coffre par le MCP

Ne pas ouvrir les notes au hasard, et ne pas conclure sur le coffre depuis un `grep` :

- `coffre_chercher` — une chaîne, avec `volume` et `motEntier` ; rend la note, la ligne, un
  extrait, le nombre de notes et de volumes touchés.
- `coffre_lire_note` — une note précise par son chemin (`volumes/vol-05/…`), avec son YAML.
- `coffre_taches_globales` — les 52 actions par thème A–J.
- `coffre_apprentissages` — ce que les sessions précédentes ont appris, filtré par type et
  par période.

## 3. Écrire ce qu'on apprend, avec `coffre_apprendre`

Toute **décision**, **bonne pratique**, **piège** ou **fait vérifié** s'écrit dans le coffre
avec `coffre_apprendre`, dans la même session où il est établi. Pas dans un fichier
temporaire, pas dans un commentaire de code, pas seulement dans le message final.

Chaque entrée porte obligatoirement :

- `sujet` — une phrase courte ;
- `contenu` — le fait, la décision ou le piège, en clair ;
- `type` — `decision`, `best_practice`, `piege`, `fait_verifie` ou `fait_non_verifie` ;
- `session` — le chat ou la session d'origine ;
- `notes` — les wikilinks des notes concernées (au moins un).

Et, dès qu'une source existe, `source` : note et page du coffre (`V02 §1, p. 3`), commit,
ou commande lancée avec son résultat. Une entrée sans source reste un fait non vérifié.

L'outil refuse une entrée vide et un type inconnu. Il n'écrase jamais un fichier : un second
appel crée un second fichier. Il met `obsidian/apprentissages/00-index.md` à jour.

## 4. Ne jamais écrire dans `volumes/` à la main

`obsidian/volumes/` est en lecture seule pour tout agent. Il en va de même pour
`obsidian/RUNLOG-*.md`, `obsidian/INDEX.md`, `obsidian/TACHES-GLOBALES.md` et
`obsidian/CONTEXTE.md`. Une note de volume se révise par une passe d'étude dédiée, pas par une
retouche de session.

La seule écriture autorisée dans le coffre est `obsidian/apprentissages/`, par
`coffre_apprendre`. `obsidian/GLOSSAIRE.md` se met à jour avec la note de profondeur qui
introduit le terme, selon `docs/COFFRE-PROFONDEUR.md`.

## 5. Vérifier avant de conclure

- `node --test mcp/sextant-3d/*.test.mjs` — les tests du MCP, anciens et nouveaux.
- `node mcp/sextant-3d/apprentissages-index.mjs --check` — l'index des apprentissages est à
  jour (code 1 sinon).
- `node mcp/sextant-3d/profondeur.mjs obsidian/apprentissages/<note>.md` — une note de
  profondeur a la structure version 2.

Une affirmation sans commande, sans résultat ou sans fichier réel n'est pas une preuve.
