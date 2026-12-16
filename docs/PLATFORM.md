# Platform extensions

Everything the deployment can do is declared once, in a registry, and read from
there by the API and the console. That is what lets connectors, agents, skills
and commercial use cases keep arriving without editing the same five tables.

```
services/starnet/platform/
  registry.js   kinds, validation, readiness from env, catalog description
  builtins.js   the capabilities that ship: layer, agents, connectors, skills, use cases
  plugins.js    loads the plugin manifest, isolates a failing plugin
  requests.js   "demandes d'ajouts": durable queue with a status pipeline
  index.js      one platform instance: catalog, connector probes, skill executor
server/extensions/
  index.js      the plugin manifest (static imports)
  franchise-network.js   example plugin: territorial coverage + a use case
services/starnet/providers/platform.js   /api/platform/*
```

## The five kinds

| Kind        | What it declares                                            | Read by                     |
| ----------- | ----------------------------------------------------------- | --------------------------- |
| `layer`     | a globe layer (`layerId` points at the application layer)   | console, catalog            |
| `agent`     | a continuous loop (`endpoint`, `intervalMs`)                | console, catalog, status    |
| `connector` | a real data source with `requires` env vars and a `probe()` | console, `/connectors`      |
| `skill`     | a callable capability with an input schema and `run()`      | `/skills/:id`, chat, agents |
| `use-case`  | a packaged commercial scenario chaining `skills`            | console                     |

Readiness is derived, never guessed: a declaration with `requires: ['X_KEY']`
reports `needs-config` until `X_KEY` is set, and a connector in that state is
**not** probed (an empty key would report a refusal that never happened).

## Add a capability

1. Create `server/extensions/<name>.js`:
   ```js
   export default {
     id: 'my-extension',
     setup(registry, { getStore, getAgents }) {
       registry.register({
         id: 'network.my-skill',
         kind: 'skill',
         label: 'My skill',
         input: { sector: { type: 'string', required: true } },
         async run(input) {
           return { rows: getStore().search({ sector: input.sector }).length };
         },
       });
     },
   };
   ```
2. Import it in `server/extensions/index.js` and add it to `EXTENSION_PLUGINS`.
3. That is all: it appears in `GET /api/platform/catalog`, in the console's
   Extensions panel, and at `POST /api/platform/skills/network.my-skill`.

Plugins are statically imported on purpose. This repository forbids computed
module imports in runtime code, so the manifest is the discovery mechanism — one
file plus one line, with every dependency visible to the boundary checks.

Adding a connector for a new national registry is the same shape: declare it in
`services/starnet/platform/builtins.js` (or in a plugin) with its `requires` and a
`probe()` that performs a real, tiny request, then add the adapter in
`services/starnet/agents/registries.js` so the harvest queue can use it.

## Requests for additions

`extension_requests` is the queue of what should exist next — a layer, a
connector, a registry, a skill or a whole use case.

| Route                                    | Purpose                                       |
| ---------------------------------------- | --------------------------------------------- |
| `GET /api/platform/requests`             | list + `stats` + allowed `kinds`/`statuses`   |
| `POST /api/platform/requests`            | `{ kind, title, detail, requester, useCase }` |
| `POST /api/platform/requests/:id/vote`   | one more vote                                 |
| `POST /api/platform/requests/:id/status` | `{ status, note }`                            |

The pipeline is enforced, not cosmetic: `new → triaged → planned → building →
shipped`, with `declined` reachable from the first three. An illegal jump is
refused with `BAD_TRANSITION` and the state it came from, so a client cannot
silently skip a step. Votes are a plain integer: the platform has no accounts,
and pretending to measure unique demand would be inventing data.

## API

| Route                                      | Purpose                                               |
| ------------------------------------------ | ----------------------------------------------------- |
| `GET /api/platform/catalog`                | kinds, entries with readiness, loaded plugins         |
| `GET /api/platform/connectors[?refresh=1]` | live probe of every configured connector (60 s cache, parallel, 6 s per probe) |
| `GET /api/platform/summary`                | counts, plugin list, request stats, declared connector readiness and cached health (no probe) |
| `POST /api/platform/skills/:id`            | `{ input }` → `{ skill, ms, result }`                 |

## Environment

| Variable          | Default                | Effect            |
| ----------------- | ---------------------- | ----------------- |
| `GEV_PLATFORM_DB` | `.gev/platform.sqlite` | requests database |

Connector credentials were listed in [BUSINESS-INTELLIGENCE.md](./BUSINESS-INTELLIGENCE.md);
they are the same variables the connectors declare in `requires`.

## The console shows the model too

The Extensions panel opens with the AI endpoint's state: local or hosted, the
model id, whether the model server answered, the calls used this period and, when
it is down, the command that fixes it. That block is read from `/api/ai/status`,
so it cannot claim a model is ready when the probe failed.
