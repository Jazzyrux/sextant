# Le coffre Obsidian dans le MCP `sextant-3d`

Le dépôt a un seul serveur MCP maison : `mcp/sextant-3d/server.mjs`. Il sert maintenant
aussi le coffre `obsidian/` en **lecture seule**. Le coffre est figé : aucun outil n'écrit
dedans, et ce document ne le modifie pas.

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

1. `initialize` → `instructions` commence par « ouvre d'abord la ressource
   `coffre://CONTEXTE.md` (ou l'outil `coffre_contexte`) » ;
2. `resources/list` → `coffre://CONTEXTE.md` est la **première** ressource, décrite
   « À lire en premier » ;
3. `tools/list` → `coffre_contexte` est le **premier** outil.

## Quel outil sert à quoi

| Outil | Usage | Entrée | Sortie |
| --- | --- | --- | --- |
| `coffre_contexte` | reprendre le projet sans ouvrir 112 notes | — | `etat`, `document`, `octets`, `lignes`, `entete`, `texte` |
| `coffre_index` | savoir où une question est traitée, voir les neuf thèmes | — | idem |
| `coffre_chercher` | trouver une note quand on n'a pas le chemin | `requete`, `volume?`, `limite?`, `motEntier?` | `notes_fouillees`, `occurrences`, `resultats[{note, ligne, extrait}]` |
| `coffre_lire_note` | lire une note précise | `note` (chemin relatif, `.md` facultatif) | `entete` YAML + `texte` |
| `coffre_taches_globales` | planifier ou vérifier une action | `theme?` (A–J ou titre) | `themes[{code, titre, actions}]`, `total_actions` |

Ressources (lecture directe, même contenu que les outils) :

- `coffre://CONTEXTE.md` — à lire en premier ;
- `coffre://INDEX.md` ;
- `coffre://TACHES-GLOBALES.md` ;
- `coffre://notes/<chemin>` — par exemple
  `coffre://notes/volumes/vol-05/08-commercialisation-evolue-produit.md`.

Statuts rendus : `ok`, `absente` (document ou coffre manquant), `inconnu` (note ou thème
inconnu, avec `suggestions`), `refus` (chemin hors du coffre, requête vide).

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

## Vérifier

```sh
node --test mcp/sextant-3d/*.test.mjs
```

18 tests passent : le module du coffre (lecture, suggestions, refus, recherche accentuée,
mots entiers, thèmes), le handshake, `tools/list`, `resources/list`, `resources/read`,
les erreurs JSON-RPC et les tests Revit d'origine.

## Ce qui reste à faire

- **Vérification sur le coffre complet** : la session ci-dessus a tourné sur `vol-05` et les
  trois documents racine (26 notes) copiés localement, pas sur les 112 notes. Les comptes
  `notes_fouillees` valent 26 ou 23 selon le filtre ; à rejouer sur le dépôt complet.
- **Sigle « GUE »** : absent des notes présentes. Si le sigle est défini ailleurs, la
  recherche `motEntier: true` le trouvera ; sinon, la question reste ouverte.
- **Rien n'est déployé** : le serveur tourne en stdio, lancé par le client. Pas d'auth, pas
  de transport HTTP, pas de service.
- **Écriture interdite** : le coffre est une proposition figée. Un futur outil d'écriture
  demanderait une décision produit, pas un ajout de code.
- **Pont Revit** : `revit_geometrie_lire` et `revit_rendre_3d` n'ont pas été testés ici
  (aucun pont à `127.0.0.1:4191`).
