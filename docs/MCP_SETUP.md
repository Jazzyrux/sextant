# MCP setup

Use Sextant from Claude and Codex: tools, links, and the live globe
inside the conversation. Agents: follow these steps in order and check each
one before going on.

## 1. Run the app

```sh
npm install
npm run build:panel   # the in-conversation globe; rerun after app changes
npm run dev           # http://localhost:4173, keep it running
```

The MCP server reads from this app.

## 2. Add the server to a client

The server is `server/mcp/stdio.js` in this checkout. Use absolute paths
(clients do not load your shell profile), with each argument as its own entry.

| Client                    | How                                                                                                     |
| ------------------------- | ------------------------------------------------------------------------------------------------------- |
| Claude Code               | `claude mcp add sextant -- node /abs/path/sextant/server/mcp/stdio.js --api-base http://localhost:4173` |
| Codex CLI                 | `codex mcp add sextant -- node /abs/path/sextant/server/mcp/stdio.js --api-base http://localhost:4173`  |
| Codex and ChatGPT desktop | Same `~/.codex/config.toml` as the CLI (block below), or Settings → MCP servers → Add server (STDIO).   |
| Claude Desktop            | Settings → Developer → Edit Config, then add the JSON below.                                            |

```toml
[mcp_servers.sextant]
command = "node"
args = ["/abs/path/sextant/server/mcp/stdio.js", "--api-base", "http://localhost:4173"]
```

```json
{
  "mcpServers": {
    "sextant": {
      "command": "node",
      "args": [
        "/abs/path/sextant/server/mcp/stdio.js",
        "--api-base",
        "http://localhost:4173"
      ]
    }
  }
}
```

**Windows with the checkout in WSL:** use `"command": "wsl.exe"` and put
`"-e"` and the absolute Linux path to `node` first in `args`, for example
`["-e", "/home/you/.local/share/mise/installs/node/24/bin/node", "/home/you/sextant/server/mcp/stdio.js", "--api-base", "http://localhost:4173"]`.

## 3. Restart and try it

Fully quit the client (on Windows, from the tray icon) and reopen it, then
start a new chat; clients keep the server they started with. Ask: _"Show San
Diego in Sextant with military flights on."_

- Claude Desktop (a chat, not the Code tab), Codex and ChatGPT desktop show
  the live globe; the first load takes 10–20 seconds.
- Claude Code and the Codex CLI answer with data and a link.

## Pipeline MCP

`services/pipeline/mcp-stdio.mjs` is the MCP maison. CKAN is one source in its
registry, beside the macro layer, the business book and the pipeline itself.
The old standalone `server/mcp/ckan.js` and the pipeline's CKAN MCP client were
removed: the pipeline is no longer a client of a per-source MCP.

From the checkout, check it with:

```bash
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}' | node services/pipeline/mcp-stdio.mjs
```

Add it to a client (use the absolute path to the checkout):

```json
{
  "mcpServers": {
    "sextant-pipeline": {
      "command": "node",
      "args": ["/absolute/path/sextant/services/pipeline/mcp-stdio.mjs"]
    }
  }
}
```

The house MCP (`mcp/sextant-3d/server.mjs`, the vault and library tools) is also
served on the pipeline, in **HTTP Streamable**, on `POST /mcp`. It is the same
server, not a copy: `node mcp/sextant-3d/server.mjs` stays the stdio mode. Every
call carries the pipeline's secret header `x-sextant-secret`
(`GEV_PIPELINE_SECRET`); with no secret the route answers `503`, with a wrong one
`401`. `GET /mcp` returns a markdown page that lists the tools, the resources and
a `curl` example.

```bash
curl -sS http://localhost:4190/mcp
curl -sS http://localhost:4190/mcp \
  -H "x-sextant-secret: $GEV_PIPELINE_SECRET" \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

The pipeline's own MCP (sources, CKAN, layers) is available over HTTP too:

```bash
# tools, resources and the source registry
curl -s http://localhost:4190/api/pipeline/mcp

# one tool, without JSON-RPC ceremony
curl -s -X POST http://localhost:4190/api/pipeline/mcp \
  -H 'Content-Type: application/json' \
  -d '{"tool":"pipeline_points","arguments":{"source":"ckan","limit":2}}'

# or a JSON-RPC message
curl -s -X POST http://localhost:4190/api/pipeline/mcp \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"pipeline_sources","arguments":{}}}'
```

Generic tools: `pipeline_status`, `pipeline_sources`, `pipeline_source`,
`pipeline_catalog`, `pipeline_inspect`, `pipeline_survey`, `pipeline_analyze`,
`pipeline_query`, `pipeline_records`, `pipeline_points`, `pipeline_extract`,
`pipeline_datastore`, `pipeline_services`, `pipeline_gdp`,
`pipeline_defibrillators`, `pipeline_places`, `pipeline_atlas`,
`pipeline_layers`, `pipeline_inventory`, `pipeline_reconnect`.

`pipeline_inventory` lit l’inventaire unifié des sources — les dix familles,
dont la famille `revit` — avec le statut réel de chaque entrée, le fichier qui
la possède et sa dernière sonde. `family`, `status` et `limit` la bornent, et un
appel renvoie `truncated` quand il n’a pas tout rendu.

`pipeline_reconnect` lance le recensement : chaque endpoint public est sondé, et
les serveurs MCP configurés sont réellement ouverts pour compter les lignes
reçues. `{"all": true}` balaie tout l’inventaire au lieu du tournant de six
entrées ; une source à compte ou sous licence garde son statut.

```bash
curl -s -X POST http://localhost:4190/api/pipeline/mcp \
  -H 'Content-Type: application/json' \
  -d '{"tool":"pipeline_inventory","arguments":{"family":"revit"}}'

curl -s -X POST http://localhost:4190/api/pipeline/mcp \
  -H 'Content-Type: application/json' \
  -d '{"tool":"pipeline_reconnect","arguments":{"all":true}}'
```
`pipeline_query` is the extension point: a new source declares operations and
the MCP protocol does not change.

`pipeline_survey` visits the CKAN portals of the registry and the DataPortals
candidates. It reports how many portals are reachable, how many datasets they
announce, their resource formats, organisations and licences, and names each
portal that failed instead of counting it. It reads the catalogue only: no
resource file is downloaded.

`pipeline_gdp` returns the consolidated GDP snapshot as `layer-point/1`
points. Each point carries its measure, year, unit, level and source; a missing
value stays missing. It accepts `level` (`country`, `province`, `city`),
`country`, `bbox`, `limit` and `force`. The same snapshot is exposed at
`/api/pipeline/gdp/status` and `/api/pipeline/gdp/points`.

`pipeline_defibrillators` returns the themed “Défibrillateurs” layer built
from three real CKAN publications: Trafford Data Lab (185 points), Calderdale
Council (9) and Basel-Stadt (235), 429 points in total. Each point keeps its
source, dataset, locality, address, postcode and published access (`public`,
`restricted` or `unknown`). A missing coordinate is counted, never placed at
(0, 0). It accepts `country`, `source`, `bbox`, `limit` and `force`. The same
snapshot is exposed at `/api/pipeline/defibrillators/status` and
`/api/pipeline/defibrillators/points`, and as the `pipeline://defibrillators`
resource.

`pipeline_places` returns the two Trafford place layers as `layer-point/1`
points. `theme` is `libraries` (13 points, three library types) or
`pharmacies` (57 points, 21 wards). Each point keeps its source, category,
locality, address and postcode; a missing coordinate is counted, never placed
at (0, 0). It accepts `category`, `bbox`, `limit` and `force`. The same
snapshots are exposed at `/api/pipeline/libraries/status|points` and
`/api/pipeline/pharmacies/status|points`, and as the `pipeline://places`
resource.

`pipeline_atlas` expose l’atlas thématique : `catalog` (une entrée par couche,
avec sa route), `countries` (analyse par pays : volumes annoncés, capacité géo,
couches et points publiés), `status` et `points` (une couche nommée), `discover`
(mesure des ressources GeoJSON d’un portail, points réellement lisibles). Chaque
couche garde son pays, sa zone, sa source, sa licence et sa géométrie ; un
polygone est réduit à un centroïde signalé `positionEstimated`, et une
coordonnée absente n’est jamais placée à (0, 0). Voir
[ATLAS-CKAN.md](ATLAS-CKAN.md) pour l’inventaire mesuré et le registre.

`pipeline_layers` is a catalog of distinct readings, not one aggregate: the
PIB layer, the Défibrillateurs layer, the Bibliothèques and Pharmacies layers,
the atlas themes, macro points and the business book. Sextant registers the thematic `gdp`
layer ("PIB"), `defibrillators` ("Défibrillateurs"), `libraries`
("Bibliothèques") and `pharmacies` ("Pharmacies"), one Sextant layer per
atlas theme, plus `macro` and `business-intel`; it no longer registers the four generic format layers
`ckan`, `ckan-services`, `ckan-geojson` and `pipeline`, and the CKAN layer
descriptors `ckan-points`, `ckan-services` and `ckan-geojson` are no longer
published by `pipeline_layers`. The raw CKAN routes stay available for
analysis, but they are not drawn as map layers. The macro and business layers
call `/api/pipeline/macro/*` and `/api/pipeline/businesses/*` instead of
StarNet directly. See [CKAN-SILO.md](CKAN-SILO.md) for the PIB,
Défibrillateurs, Bibliothèques and Pharmacies sources, counts and limits.

The source registry also exposes the other Sextant provider families. They are
served by one allowlisted gateway, `GET /api/pipeline/provider/<id>/...`, which
streams JSON, images, tiles and server-sent events from Sextant or StarNet.
`pipeline_sources` names all of them; `pipeline_query` reads one with
`{"source":"news","operation":"read","params":{"path":"/hotspots"}}`.
The gateway has no wildcard: a family absent from
`services/pipeline/providers.mjs` returns `PROVIDER_UNKNOWN`, and encoded `..`
is refused.

When Sextant runs somewhere other than `http://127.0.0.1:4173`, start the
pipeline with `GEV_SEXTANT_URL` set to that origin. The stdio transport accepts
`--sextant <origin>` as well.

Example extraction, with a country fallback for rows that do not carry one:

```json
{
  "name": "pipeline_extract",
  "arguments": {
    "portal": "https://data.gov.uk",
    "query": "companies",
    "country": "GB",
    "maxPackages": 1,
    "maxRecords": 500
  }
}
```

Omit `maxRecords`/`maxPackages` (or set `0`) to read everything. For the
read-only CKAN catalog analysis, an absent limit is intentionally bounded:
`pipeline_catalog` and `pipeline_services` stop after 3 pages / 500 packages,
`pipeline_analyze` after 3 pages / 1000 packages, and `pipeline_layers` after
3 pages / 300 packages. `0` remains the explicit "no page cap" value. The
counters are measured and unknown totals stay `null`. See
[CKAN-SILO.md](CKAN-SILO.md) for the CKAN source, the silo schema and what is
deliberately skipped.

## Troubleshooting

- **The server does not appear:** run the command from step 2 in a terminal;
  it should print `Sextant MCP server reading http://localhost:4173`
  and wait. A path or `args` mistake fails here.
- **The panel says it could not load:** `npm run build:panel` was not run, or
  the dev server is down.
- **Logs:** the server writes each call, and why one failed, to stderr. Claude
  Desktop keeps it in its logs folder as `mcp-server-sextant.log`; in
  Codex, right-click the panel → DevTools for the panel's console.

See [tools and the MCP server](TOOLS.md) for what the tools do.
