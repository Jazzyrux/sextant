# Layers first

Every new way to look at the world is **a layer**. The application already has a
catalog, a lifecycle, persistence rules, names, voice policy and tests for that;
adding a capability means adding one more entry, not a second engine beside the
first.

This is the rule the market views follow. It exists because the opposite was
tried: a billing layer, an intelligence engine and a console were built beside
the layer system, and the result was two registries describing the same product.

## The anatomy of a layer

```
src/layers/<name>/
  policy.js     pure constants and arithmetic (no Cesium, no DOM) — testable
  index.js      create<Name>Layer({ overlayHost, fetchImpl }) returning the
                lifecycle: id, name, icon, source, updateInterval,
                getSourceAvailability, init, enable, disable, update, destroy,
                getStats, getAnalystRecords
src/app/layers/<name>.js   adapter: injects the application overlay host
```

Then, in the same change:

1. **Catalog** — `src/app/constructCatalog.js`: import the adapter and add the
   instance to the layer list.
2. **State** — `APPLICATION_LAYER_METADATA`: a `LAYER_STATE_REGISTRY` entry when
   the layer's content is shareable, `LOCAL_ONLY_LAYER_METADATA` when it belongs
   to this machine (a receiver, an agent book, a computation over that book).
3. **Names** — `src/ui/layerNames.js`: the English display name. Everything
   user-facing goes through `msg()` / `t()`; new strings need the 13 catalogs and
   `same-as-english.json`.
4. **Voice** — `src/voice/layerManifest.js`: a voice entry, or an explicit
   `VOICE_OFF_LAYERS` reason. The prompt has a budget; silence is a decision.
5. **Boundaries** — `scripts/package-boundaries.json`: the three files belong to
   `application`, `application-components` and `application-layer-construction`.
6. **Platform registry** — `services/starnet/platform/builtins.js`: an entry of kind
   `layer` with the same `layerId`. The console lists capabilities from there, so
   anything a subscriber can use exists once, in one registry.
7. **Policy tests** — `policy.test.mjs` next to the policy. Geometry, colours,
   thresholds and labels are pure functions; pin them.

## What a layer does not do

- It does **not** recompute what the server computed. `market-cells` draws the
  cells `/api/intel/territory` returned; if it recomputed them, the map and the
  answer would drift apart.
- It does **not** own a second data store. It reads a same-origin route (or the
  published snapshot) and shows the failure state honestly.
- It does **not** invent a missing value: a city without coordinates is not
  drawn, and the layer's `getStats()` says so.

## Capabilities that are not map views

Not everything belongs on the globe. The same "declare once" rule applies, with
the other kinds of the platform registry:

| Kind        | For                             | Where it lives                             |
| ----------- | ------------------------------- | ------------------------------------------ |
| `connector` | an external registry or dataset | `services/starnet/platform/builtins.js` + an adapter |
| `agent`     | a continuous loop               | `services/starnet/agents/*` + a registry entry       |
| `skill`     | a callable computation          | a plugin or builtins, with `run()`         |
| `use-case`  | a packaged commercial scenario  | a plugin declaring the skills it chains    |

Billing is none of these: it is the commercial envelope around all of them
(`server/billing/*`), with its own plans and quotas. It was deliberately not
turned into a layer — there is nothing to see on the map — but it is still
declared once, and the site is generated from the same table.

## Checklist before adding anything

- Could this be an entry in the layer catalog? Then it is a layer.
- Does it need its own panel? Only if the layer panel cannot express it; the
  console reads the catalog, so a new layer appears without a new screen.
- Is its content shareable? If it comes from this machine's book, mark it
  `local-only`, or a share link will promise data the recipient does not have.
- Does it need a new string? Then it needs the 13 catalogs in the same commit.
