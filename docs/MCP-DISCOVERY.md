# Découverte MCP

L’écosystème God Eye ne se limite pas aux registres d’entreprises. Un agent
interroge le **registre MCP officiel** et conserve les serveurs qu’il y trouve
comme **candidats**, avec leurs métadonnées publiques.

## Ce que l’agent fait

- lit `GET https://registry.modelcontextprotocol.io/v0.1/servers` ;
- demande `version=latest` pour éviter une ligne par version ;
- suit le curseur `metadata.nextCursor` sur plusieurs pages bornées ;
- normalise le nom, la description, le type (`remote`, `package`), les
  transports, le dépôt, le site et les variables d’environnement déclarées ;
- déduplique par nom et conserve la version la plus récemment mise à jour ;
- persiste le curseur et le catalogue dans `.gev/discovery/mcp-state.json` ;
- journalise les erreurs sans supprimer le catalogue précédent.

Le passage de fond utilise deux pages de 100 serveurs toutes les six heures,
puis une recherche ciblée tournante (`database`, `companies`, `open data`) pour
rendre visibles les serveurs qui seraient loin dans l’ordre alphabétique. Les
pays sont déduits des métadonnées de chaque serveur, pas d’un flux séparé : les
serveurs découverts sont versés par l’**armée d’intégration** dans une équipe
par pays. L’API interne accepte jusqu’à dix pages par requête ; le bouton admin
force une passe générique de l’agent sans créer de traitement pays à part. Le
registre peut donc être parcouru progressivement sans transformer une requête
HTTP en crawl illimité.

## Ce que l’agent ne fait pas

- il n’installe aucun serveur MCP ;
- il n’appelle aucun serveur découvert ;
- il n’envoie aucun secret et n’ajoute pas de serveur au catalogue approuvé ;
- il ne confond pas une variable d’environnement déclarée avec une valeur ;
- il ne garantit ni la licence, ni la qualité, ni la sécurité d’un serveur.

Un serveur découvert est une **piste**. Son intégration demande une revue de
licence, de sécurité et de pertinence, puis un connecteur explicite.

## API

```bash
# État et premiers serveurs
curl -s localhost:3001/api/businesses/sources/mcp

# Filtrer par tag (france, database, companies, geo, finance, open-data)
curl -s 'localhost:3001/api/businesses/sources/mcp?tag=database&limit=50'

```

## Où le voir

**ADMIN · CONNEXIONS → ÉCOSYSTÈME** affiche le nombre de serveurs, les
serveurs liés aux bases/SQL, les remotes et les packages. L’inventaire unifié
expose aussi la famille `mcp` avec les 200 serveurs les plus récents. Les
candidats sont ensuite affectés par l’armée d’intégration : une équipe par pays,
décrite dans [INTEGRATION-ARMY.md](INTEGRATION-ARMY.md). L’admin permet aussi
d’ajouter une API HTTP/SQLite manuellement, sans passer par un flux pays.

## Variables

| Variable                | Défaut                              | Effet                                      |
| ----------------------- | ----------------------------------- | ------------------------------------------ |
| `GEV_MCP_DISCOVERY`     | actif                               | `0` désactive le démarrage automatique     |
| `GEV_MCP_DISCOVERY_STATE` | `.gev/discovery/mcp-state.json`   | chemin du catalogue persistant             |
| `GEV_MCP_INTERVAL_MS`   | `21600000` (6 h)                    | intervalle du passage de fond              |
| `GEV_MCP_DELAY_MS`      | `20000`                             | délai du premier passage                   |

## Vérifier

```bash
node --test services/starnet/agents/mcpDiscovery.test.mjs
```
