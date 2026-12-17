# The model behind the product

The app's model endpoint (`/api/ai/*`) is **open-compatible on purpose**: any
runtime that speaks the OpenAI chat-completions schema works. What changed is the
default.

## Why not Freebuff's free models

Freebuff's free inference is not a public API. Its terms forbid using it except
through its own products:

> You may not call the underlying servers or endpoints directly or through
> scripts, custom clients, wrappers, integrations, or third-party software.

Wiring this app to that inference would break those terms, so it is not done.
Freebuff's **paid** API remains a legitimate hosted option through
`GEV_AI_BASE_URL=https://freebuff.com/api/v1/paid` and the owner's key.

## What "free" means here

The model is DeepSeek 4.1 Flash, served in the cloud on a provider's free tier —
nothing is downloaded and nothing runs on this machine.

**Token Harbor is the priority route when `TOKENHARBOR_API_KEY` is set.** It is
OpenAI-compatible (`https://tokenharbor.ai/v1`, chat completions, streaming,
tools). Its free model is discovered dynamically from `GET /v1/models`: only
ids ending in `:free` (or whose `input_usd_per_1m` and `output_usd_per_1m` are
both zero) are kept; the DeepSeek V4.1 Flash family is preferred, otherwise
the first free id. A paid id is never selected or called. The discovery is
cached for 10 minutes per instance; a first 400/404 `model_not_found` clears
the cache, re-reads `/v1/models` and retries once with the new free id.

The Worker (`scripts/site-worker.mjs`) and the local proxy
(`server/providers/ai.js`) share one registry and one call policy in
`src/services/aiProviders.js`: `/api/ai/chat`, `/api/ai/insight`, `/api/ai`,
AI enrichment, geocoding analysis, agents and every reader of `aiConfig` /
aiKeyedConfig use the same order and the same free-model selection.

| Priority | Route | Model id | Key |
| ---: | --- | --- | --- |
| 1 | **Token Harbor (free)** | `:free` chosen dynamically (`deepseek-v4.1-flash:free` preferred) | `TOKENHARBOR_API_KEY` |
| 2 | Freebuff (owner paid) | `deepseek-v4.1-flash` (or `FREEBUFF_MODEL`) | `FREEBUFF_API_KEY` |
| 3 | NVIDIA NIM (free, probed) | `deepseek-ai/deepseek-v4.1-flash` | `NVIDIA_API_KEY` |
| 4 | OrcaRouter (free tier) | `deepseek/deepseek-v4.1-flash-free` | `ORCAROUTER_API_KEY` |
| 5 | OpenRouter | `deepseek/deepseek-chat` | `OPENROUTER_API_KEY` |
| 6 | DeepSeek API (billed) | `deepseek-chat` | `DEEPSEEK_API_KEY` |

The first usable keyed provider wins; `GEV_AI_BASE_URL` overrides every key.
If Token Harbor's free list is empty (or `/v1/models` fails), the next keyed
provider is tried; in the Worker the keyless fallback stays behind. A paid
model id is never sent, even if `GEV_AI_MODEL` is set: Token Harbor always uses
its discovered `:free` id.

**NVIDIA NIM** served `deepseek-ai/deepseek-v4.1-flash` until 2026-11-16 and
then retired it (HTTP 410). A key still configures the route and
`GET /api/ai/status` probes `/v1/models`; it is only used when its key is the
first present and the catalogue answers. Without any key the Worker uses the
declared keyless fallback; the local server reports no model instead of
running inference locally. `GET /api/ai/status` never contains the key.

With `TOKENHARBOR_API_KEY` set, `GET /api/ai/status` answers:

```json
{
  "provider": "tokenharbor",
  "providerId": "tokenharbor",
  "model": "deepseek-v4.1-flash:free",
  "free": true,
  "configured": true,
  "reachable": true,
  "models": ["mimo-v2.5:free", "deepseek-v4-flash:free", "deepseek-v4.1-flash:free", "mimo-v2.6-flash:free"],
  "tokenharbor": {
    "configured": true,
    "free": true,
    "model": "deepseek-v4.1-flash:free",
    "models": ["mimo-v2.5:free", "deepseek-v4-flash:free", "deepseek-v4.1-flash:free", "mimo-v2.6-flash:free"],
    "error": null
  }
}
```

If the free list is empty, `tokenharbor.free` is `false`, `tokenharbor.error`
says `aucun modèle gratuit annoncé`, and the status falls back to the next
provider. Without any key the local server reports `provider: "none"` and
names every missing key in `missing`.

### Real limits and data use

Token Harbor's free account enforces **60 requests/minute and 1,800/hour per
account** (100/minute and 3,000/hour per IP), plus an unpublished rolling
7-day value quota. On HTTP 429 the response carries `code: "RATE_LIMITED"`, a
clear message and `Retry-After` (seconds); the Worker `/api/ai/chat`,
`/api/ai/insight` and `/api/ai`, and the server `/insight` return HTTP 429
with the `Retry-After` header and **do not loop retries**. When the quota is
reached, wait for the announced delay or use the declared fallback.

**Privacy:** free requests are used to improve the models. Do not send
confidential customer data, personal data, private documents or secrets in a
Token Harbor prompt. The system prompt already pins answers to the supplied
JSON and forbids inventing figures.

## Configuration

| Variable                            | Default                             | Meaning                        |
| ----------------------------------- | ----------------------------------- | ------------------------------ |
| `TOKENHARBOR_API_KEY`               | none                                | Token Harbor key, tried first  |
| `FREEBUFF_API_KEY`                  | none                                | Owner prepaid key              |
| `NVIDIA_API_KEY`                    | none                                | NVIDIA NIM key, probed         |
| `ORCAROUTER_API_KEY`                | none                                | Free-tier key                  |
| `OPENROUTER_API_KEY`                | none                                | OpenRouter key                 |
| `DEEPSEEK_API_KEY`                  | none                                | Vendor key, billed             |
| `GEV_AI_BASE_URL`                   | the chosen provider's URL           | Any OpenAI-compatible endpoint |
| `GEV_AI_MODEL`                      | the chosen provider's model id      | Model id sent upstream (ignored by Token Harbor: always `:free`) |
| `GEV_AI_API_KEY`                    | none                                | Key for `GEV_AI_BASE_URL`      |
| `GEV_AI_TIMEOUT_MS`                 | `45000`                             | Upstream timeout               |

An explicit URL wins over every key, so an existing hosted setup is never
rerouted. The key must be set as a Worker secret (`TOKENHARBOR_API_KEY`) or a
local environment variable, never committed in a tracked file.

## Real proof from Node

`scripts/atlas-ai-check.mjs` reads `TOKENHARBOR_API_KEY` from the environment,
discovers the free model via `GET /v1/models`, sends one short chat completion
and prints the provider, selected model, `free: true` and the reply. It never
prints or writes the key:

```bash
TOKENHARBOR_API_KEY=... node scripts/atlas-ai-check.mjs
```

Expected shape: `{"provider":"tokenharbor","model":"deepseek-v4.1-flash:free","free":true}` then a reply containing `OK ATLAS`. In the real call of 2026-12-17, the free list was `mimo-v2.5:free`, `deepseek-v4-flash:free`, `deepseek-v4.1-flash:free`, `mimo-v2.6-flash:free`; the request used `requestedModel: "deepseek-v4.1-flash:free"` and the upstream response named its served model `deepseek-v4.1-flash` with `text: "OK ATLAS"`.

## Training from agent traces and skills

The model is text-only in the useful sense: it can read and reason over text,
structured records and the agents' own reports, but it cannot see images,
screenshots, video, maps or charts, and it cannot hear audio. Do not describe
it as multimodal just because the app has a globe.

`npm run train:agent-corpus` builds the inspectable side of that training path:

- `agent_log` traces: what the harvester, enricher, scouts and country army
  actually reported, including errors;
- completed `harvest_tasks`: source, status, number found, bounded error;
- `.agents/skills/*/SKILL.md`: the operational skills the coding agents use;
- the platform skill registry: the commercial skills the product exposes.

It writes `.gev/training/agent-corpus.jsonl` and a report to
`.gev/training/agent-corpus-report.json`. Every record carries
`modality: "text"`; the system card declares `vision: false` and `audio: false`.
Credentials, bearer tokens and `data:image/...;base64` payloads are redacted.
No media URL is fetched.

This is a **training-data builder**, not a GPU trainer and not a claim that an
8B model can replace a visual verification step. A text model can reason about
the trace and decide what remains unverified; a human or an explicitly separate
vision/audio tool must supply that evidence.

```bash
npm run train:agent-corpus
# or: npm run train:agent-corpus -- --db .gev/business-norway.sqlite
```

### Fine-tuning dataset and quality gate

`npm run prepare:agent-finetune` reads that corpus and writes a deterministic
train/validation split plus `quality-report.json` and `quality-report.md`. The
records are text documents, not invented prompt/answer pairs. The report checks
JSONL validity, text-only modality, system-card presence, group leakage,
duplicate ids, unsafe media/credentials and split size; it does not measure
model accuracy. Use the files for continued pre-training, or add human-reviewed
targets before chat SFT.

```bash
npm run prepare:agent-finetune
```

### LoRA / QLoRA

There is no LoRA trainer in this repository: `training/finetune_lora.py` does not
exist, and the `train:agent-lora` entry has been removed rather than left as a
command that cannot run. The pipeline stops at the prepared dataset above
(`npm run prepare:agent-finetune`), which is a real output with a quality report.
Writing a trainer that nobody can launch would be one more file, not a capability.

## Plans and metering

The free-tier model is **included in every plan**, including Démo: it costs the
operator nothing, and `checkModel` accepts it before consulting the plan's hosted
model list. Hosted models stay gated per plan — that is what the paid tiers sell.

Calls and tokens are still metered, for two reasons: a subscriber's ceiling must
mean something, and a runaway loop must be visible. Démo gets 25 calls and 25 000
tokens; paid tiers keep their larger budgets. When a provider omits `usage`, the
response marks its token counts `estimated: true` instead of writing a zero.

## Agent tools (étape 39)

The chat endpoint is now a real agent loop: OpenAI-compatible `tools`,
`tool_calls` and `role: tool` messages, streamed live over SSE (`tool_call`,
`tool`, `action`, `delta`, `done`, `error`). Tools discover layers and sources
dynamically from the published catalogues (148 inventory layers, 142 indexed
layers, 13 848 live sources by 200-entry shards, native connectors, MCP,
case catalogue), read a layer/zone/place, geocode, run a simulation, and emit
map actions (`showLayer`, `frameZone`, `loadDataset`) instead of touching the
map directly. Every tool result carries its `source` and `path`. See
`docs/AI-AGENT.md` for the tool list, the exact SSE contract, the map action
contract and the front wiring.

Real proof from production on 2026-12-17: `POST /api/ai/chat` against the
published Worker with `enabledTools: ["atlas_list_layers"]` returned HTTP 200
`text/event-stream` with `event: tool` (`atlas_list_layers` result: 7 zone
layers, 7 WFS layers), `event: delta` and `event: done` in 3 798 ms, served by
Token Harbor's free model (requested `deepseek-v4.1-flash:free`, served
`deepseek-v4.1-flash`). Token Harbor therefore accepts `tools` on the `:free`
model. `scripts/atlas-ai-tools-check.mjs` repeats this short test directly
when `TOKENHARBOR_API_KEY` is set; without the key it prints `skipped: true`.
If a provider refuses `tools` with HTTP 400/422, the Worker retries once
without `tools` and reports `toolsSupported: false` plus
`toolsRefused: {status, error, model}` in the SSE `meta`/`done` events.

## Limits

- The system prompt forbids inventing figures and identifiers. The chat can
  now call read-only ATLAS tools (catalogue search, layer/zone/place read,
  geocode, simulation, MCP) and must cite the `source` and `path` returned by
  each tool; it still does not write data or send messages. For a different
  model, set `GEV_AI_MODEL` (or `GEV_AI_BASE_URL`).
- The probe answers "does this endpoint serve that model id", not "is the model
  good". Those are different claims.
- A free tier can withdraw a model. Check `GET /v1/models` when calls start
  failing with HTTP 404 or 410; the response names the id that was asked for.
