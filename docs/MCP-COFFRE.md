# Le coffre Obsidian dans le MCP `sextant-3d`

Le dépôt a un seul serveur MCP maison : `mcp/sextant-3d/server.mjs`. Il sert le coffre
`obsidian/` en **lecture**, plus **une seule écriture confinée** : `coffre_apprendre`, qui
crée des entrées neuves dans `obsidian/apprentissages/`. `obsidian/volumes/` et les documents
racine du coffre restent en lecture seule pour tout outil.

## Lancer

```sh
node mcp/sextant-3d/server.mjs                 # racine = dépôt, pont Revit par défaut
node mcp/sextant-3d/server.mjs --root /chemin  # si le serveur est lancé hors du dépôt
```

`.mcp.json` (à la racine) déclare déjà le serveur pour un client MCP :

```json
{
  "mcpServers": {
    "sextant-3d": {
      "command": "node",
      "args": ["mcp/sextant-3d/server.mjs"],
      "env": { "SEXTANT_REVIT_MCP_URL": "http://127.0.0.1:4191/mcp" }
    }
  }
}
```

Zéro dépendance npm. JSON-RPC 2.0, une ligne = un message, diagnostics sur stderr.
Le serveur annonce `resources` et `tools` dans `initialize`.

## Point d'entrée : `CONTEXTE.md`

Un agent qui ouvre le serveur le trouve sans le chercher, de trois façons :

1. `initialize` → `instructions` commence par la règle de session du dépôt : « (1) lis d'abord
   la ressource `coffre://CONTEXTE.md`, ou l'outil `coffre_contexte`, puis `coffre://INDEX.md` ;
   (2) cherche dans le coffre par le MCP ; (3) écris avec `coffre_apprendre`, avec sa source ;
   (4) n'écris jamais dans `obsidian/volumes/` à la main » — la même règle est dans `AGENTS.md` ;
2. `resources/list` → `coffre://CONTEXTE.md` est la **première** ressource, décrite
   « À lire en premier » ;
3. `tools/list` → `coffre_contexte` est le **premier** outil.

## Quel outil sert à quoi

| Outil | Usage | Entrée | Sortie |
| --- | --- | --- | --- |
| `coffre_contexte` | reprendre le projet sans ouvrir 112 notes | — | `etat`, `document`, `octets`, `lignes`, `entete`, `texte` |
| `coffre_index` | savoir où une question est traitée, voir les neuf thèmes | — | idem |
| `coffre_chercher` | trouver une note quand on n'a pas le chemin | `requete`, `volume?`, `limite?`, `motEntier?` | `notes_fouillees`, `occurrences`, `notes_touchees`, `volumes_touches`, `resultats[{note, ligne, extrait}]` |
| `coffre_lire_note` | lire une note précise | `note` (chemin relatif, `.md` facultatif) | `entete` YAML + `texte` |
| `coffre_taches_globales` | planifier ou vérifier une action | `theme?` (A–J ou titre) | `themes[{code, titre, actions}]`, `total_actions` |
| `coffre_apprendre` | écrire une décision, une pratique, un piège, un fait vérifié | `sujet`, `contenu`, `type`, `session`, `notes[]`, `source?`, `date?` | `etat: ok`, `ecrit: true`, `fichier`, `index`, `notes` |
| `coffre_apprentissages` | relire les entrées d'une session ou d'une période | `type?`, `depuis?`, `jusqua?`, `limite?` | `total`, `entrees[{date, session, sujet, type, notes, source, extrait}]`, `index_a_jour`, `ignorees` |

Ressources (lecture directe, même contenu que les outils) :

- `coffre://CONTEXTE.md` — à lire en premier ;
- `coffre://INDEX.md` ;
- `coffre://TACHES-GLOBALES.md` ;
- `coffre://apprentissages/00-index.md` — l'index des apprentissages ;
- `coffre://notes/<chemin>` — par exemple
  `coffre://notes/volumes/vol-05/08-commercialisation-evolue-produit.md`.

Statuts rendus : `ok`, `absente` (document ou coffre manquant), `inconnu` (note ou thème
inconnu, avec `suggestions`), `refus` (chemin hors du coffre, requête vide, entrée vide,
type inconnu, session absente).

## Écrire un apprentissage

`coffre_apprendre` n'écrit que sous `obsidian/apprentissages/`. Il crée un fichier neuf, avec
un bloc YAML obligatoire (`date`, `session`, `sujet`, `type`, `notes`, plus `source` si elle
est donnée) et un corps libre. Il refuse une entrée vide, un type hors liste
(`decision`, `best_practice`, `piege`, `fait_verifie`, `fait_non_verifie`), une session
absente, aucune note liée et tout chemin qui sort du dossier, `..` compris.

Il **n'écrase jamais rien** : le fichier est ouvert avec `flag: 'wx'`, et un second appel sur
le même sujet le même jour crée `…-2.md`. Il régénère ensuite
`obsidian/apprentissages/00-index.md`.

```sh
printf '%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"coffre_apprendre","arguments":{"sujet":"Un mandat ne s’étend pas par un texte Internet","contenu":"Un mandat versionné reste la seule source d’autorité.","type":"decision","session":"chat étude vol-05","notes":["volumes/vol-05/04-agents-permanents-mandats"],"source":"V05 §4, p. 83"}}}' \
  '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"coffre_apprentissages","arguments":{"type":"decision","depuis":"2026-12-01"}}}' \
  | node mcp/sextant-3d/server.mjs
```

L'index se refait aussi sans passer par le MCP :

```sh
node mcp/sextant-3d/apprentissages-index.mjs          # réécrit 00-index.md
node mcp/sextant-3d/apprentissages-index.mjs --check  # code 1 si l'index est périmé
```

## Un exemple d'appel par outil

Session réelle, une requête JSON-RPC par ligne sur stdin :

```sh
printf '%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"coffre_contexte","arguments":{}}}' \
  '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"coffre_index","arguments":{}}}' \
  '{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"coffre_chercher","arguments":{"requete":"commercialisation","volume":"vol-05","limite":3}}}' \
  '{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"coffre_lire_note","arguments":{"note":"volumes/vol-05/08-commercialisation-evolue-produit"}}}' \
  '{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"coffre_taches_globales","arguments":{"theme":"H"}}}' \
  | node mcp/sextant-3d/server.mjs
```

Résultats observés le 2026-12-09 :

- `coffre_contexte` → `etat: ok`, 9 942 octets, 137 lignes, en-tête `statut: proposition`.
- `coffre_index` → `etat: ok`, 6 586 octets, 105 lignes.
- `coffre_chercher` `{"requete":"GUE","motEntier":true}` → `occurrences: 0` sur les notes
  présentes. Sans `motEntier`, « GUE » est une sous-chaîne de mots comme « distinguer » :
  21 occurrences, aucune ne porte le sigle.
- `coffre_chercher` `{"requete":"commercialisation","volume":"vol-05"}` → 13 occurrences
  dans 23 notes.
- `coffre_lire_note` `volumes/vol-05/08-commercialisation-evolue-produit` → `etat: ok`,
  4 021 octets, 53 lignes, section « 8 — Une commercialisation qui fait évoluer le produit »,
  pages 86-87.
- `coffre_lire_note` `volumes/vol-05/inexistante` → `etat: inconnu`, `isError: true`.
- `coffre_taches_globales` → 52 actions, 10 thèmes (A:5 B:4 C:6 D:4 E:6 F:5 G:4 H:6 I:6 J:6) ;
  `{"theme":"H"}` → 6 actions, `H1` en tête.

## En HTTP Streamable

Le même serveur répond en HTTP, servi par le service `pipeline` (route `/mcp`).
Rien n'est dupliqué : `services/pipeline/controllers/mcpHttp.mjs` appelle
`handle()` de `mcp/sextant-3d/server.mjs`. Le mode stdio reste inchangé et
reste le mode local.

- transport : HTTP Streamable ; un `POST` porte un message JSON-RPC ou un
tableau, la réponse est un corps JSON, une notification reçoit `202` sans corps,
`initialize` rend un `Mcp-Session-Id` ;
- auth : en-tête `x-sextant-secret` (ou `Authorization: Bearer`), valeur lue dans
`GEV_PIPELINE_SECRET` ; sans secret la route répond `503`, avec un secret faux
`401` ;
- `GET /mcp` rend une page markdown qui liste les outils, les ressources, les
en-têtes et un exemple `curl` : c'est ce qu'un agent lit avant d'appeler ;
- `GET /mcp` avec `Accept: text/event-stream` répond `405` : ce serveur ne pousse
rien de lui-même.

```sh
PORT=4190 GEV_PIPELINE_SECRET=... node services/pipeline/server.mjs
curl -sS http://127.0.0.1:4190/mcp
curl -sS http://127.0.0.1:4190/mcp \
  -H "x-sextant-secret: $GEV_PIPELINE_SECRET" \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"coffre_contexte","arguments":{}}}'
```

## Vérifier

```sh
node --test mcp/sextant-3d/*.test.mjs
```

46 tests passent, 0 échec : module du coffre 12, handshake et outils 8, apprentissages 8,
profondeur 6, Revit 5, projection 5, rasteriseur 2. Les tests d'écriture travaillent sur des
dossiers temporaires ; aucun ne touche le coffre du dépôt.

## Essai sur le coffre complet (2026-12-09)

L'arbre de `obsidian/` sur `main` a été récupéré par l'accès GitHub — `git clone` est
impossible, le dépôt est privé — dans un dossier de travail, puis la session stdio a tourné
dessus : `node mcp/sextant-3d/server.mjs --root <dossier>`. Le dossier contient
**139 fichiers `.md`** : 129 fichiers de volume (112 notes comptées par `INDEX.md`, dont le
`00-index` du vol-01, six `COUVERTURE`, six `TACHES`), 3 documents racine et 7 `RUNLOG`.

| Appel | Résultat sur le coffre complet |
| --- | --- |
| `coffre_contexte` | `ok`, 9 942 octets, 137 lignes |
| `coffre_index` | `ok`, 6 586 octets, 105 lignes |
| `coffre_lire_note`, une note par volume | `ok` ; vol-01 3 342 o / 71 l., vol-02 16 522 o / 120 l., vol-03 4 545 o / 59 l., vol-04 4 931 o / 55 l., vol-05 4 021 o / 53 l., vol-06 5 929 o / 87 l. |
| `coffre_chercher` « mandat » | 253 occurrences, 73 notes, 6 volumes |
| `coffre_chercher` « mandat », `volume: vol-05` | 50 occurrences, 25 notes, aucun résultat hors du volume |
| `coffre_chercher` « registre » | 122 occurrences, 53 notes, 6 volumes |
| `coffre_chercher` « GUE », `motEntier: true` | 0 occurrence, 0 note |
| `coffre_chercher` « zzqxv », `motEntier: true` | 0 occurrence |
| `coffre_taches_globales` | 52 actions, 10 thèmes A–J ; thème H : 6 actions, `H1` en tête |
| `coffre_lire_note` inexistante | `isError: true`, `etat: inconnu`, `suggestions: []` |
| `resources/read` inexistante | erreur `-32602`, « ressource inconnue » |

Détail :

- **YAML et pages entiers.** Les six notes d'échantillon rendent leur en-tête (5 à 7 clés :
  `volume`, `section`, `pages_source`, `statut`, `theme`, parfois `titre`, `pages_pdf`,
  `pages_internes`) et leur texte complet, y compris le détail page par page : 17 lignes de
  pages pour la note vol-01, 12 pour vol-03, 11 pour vol-05, 2 pour vol-04, 1 pour vol-06.
  La note vol-02 ne contient aucune ligne « p. N » et rend donc sa plage de pages entière.
  Pour les six, le texte rendu est égal, octet pour octet, au fichier sur disque.
- **139 fichiers sur 139** lus à l'identique par `coffre_lire_note`. 132 portent un YAML ;
  les 7 autres (les `RUNLOG` et deux `COUVERTURE`/`TACHES`) n'en ont pas : le serveur rend
  `entete: null` et le texte entier, ce qui est le comportement attendu.
- **Filtre par volume.** « mandat » donne 218 occurrences dans les six volumes (20, 39, 35,
  20, 50, 54) et « registre » 115 (8, 22, 21, 24, 23, 17). Le reste — 35 et 7 occurrences —
  vient des 3 documents racine et des 7 `RUNLOG`, que la recherche globale couvre aussi.
  Aucun résultat filtré ne sort de son volume.
- **Pas de faux positif.** « GUE » en mot entier ne trouve rien ; en sous-chaîne il trouve
  143 occurrences dans 69 notes (« distinguer », « catalogue », « obliger »…), aucune ne
  porte le sigle. Le sigle est le Guiché Único da Empresa (Angola, `chain/AO/`) : hors du
  coffre. Le coffre n'a pas été modifié.

Ce qui a cassé : rien, mais la recherche ne permettait pas de répondre à « combien de notes
et de volumes ». Elle ne rendait que `notes_fouillees`, `occurrences` et une liste
plafonnée. `coffre_chercher` rend maintenant `notes_touchees` et `volumes_touches` (commit
`82be326`) ; ces comptes ne dépendent pas de `limite`. Deux tests couvrent ces champs et
`node --test mcp/sextant-3d/*.test.mjs` passe 46/46 depuis l'ajout des apprentissages.

## Ce qui reste à faire

- **Deux transports, un seul serveur** : le stdio reste le mode local, lancé par le client.
  Le service `pipeline` sert le même serveur en HTTP Streamable sur `/mcp`, sous l'en-tête
  `x-sextant-secret` (`GEV_PIPELINE_SECRET`). Les images et les variables sont décrites
  dans `docs/DEPLOIEMENT.md`.
- **Écriture limitée aux apprentissages** : seule `obsidian/apprentissages/` est inscriptible.
  Réviser une note de volume reste une passe d'étude, pas un appel d'outil.
- **Pas de verrou** : deux sessions simultanées peuvent écrire le même jour ; elles créent
  deux fichiers, jamais un conflit d'écrasement. L'index, lui, est réécrit en entier.
- **Pont Revit** : `revit_geometrie_lire` et `revit_rendre_3d` n'ont pas été testés ici
  (aucun pont à `127.0.0.1:4191`).
