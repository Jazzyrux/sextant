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

| Route                     | Model id                            | Key                   |
| ------------------------- | ----------------------------------- | --------------------- |
| OrcaRouter (free tier)    | `deepseek/deepseek-v4.1-flash-free` | `ORCAROUTER_API_KEY`  |
| DeepSeek API (billed)     | `deepseek-chat`                     | `DEEPSEEK_API_KEY`    |

The first key present wins; `GEV_AI_BASE_URL` overrides both.

**NVIDIA NIM is no longer a route.** It served `deepseek-ai/deepseek-v4.1-flash`
until 2026-11-16 and then retired it: the endpoint answers HTTP 410 Gone for
that id, and `GET https://integrate.api.nvidia.com/v1/models` lists 32 models
with no DeepSeek among them. `NVIDIA_API_KEY` alone therefore leaves the AI
unconfigured, and `GET /api/ai/status` says so with that reason instead of
sending a call that cannot succeed.

Without any key there is no model: the actions refuse and name the keys they
need. `GET /api/ai/status` answers:

```json
{
  "provider": "none",
  "free": false,
  "model": "deepseek/deepseek-v4.1-flash-free",
  "reachable": false,
  "configured": false,
  "missing": ["ORCAROUTER_API_KEY", "DEEPSEEK_API_KEY"]
}
```

## Configuration

| Variable                            | Default                             | Meaning                        |
| ----------------------------------- | ----------------------------------- | ------------------------------ |
| `ORCAROUTER_API_KEY`                | none                                | Free-tier key, tried first     |
| `DEEPSEEK_API_KEY`                  | none                                | Vendor key, billed             |
| `GEV_AI_BASE_URL`                   | the chosen provider's URL           | Any OpenAI-compatible endpoint |
| `GEV_AI_MODEL`                      | the chosen provider's model id      | Model id sent upstream         |
| `GEV_AI_API_KEY`                    | none                                | Key for `GEV_AI_BASE_URL`      |
| `GEV_AI_TIMEOUT_MS`                 | `45000`                             | Upstream timeout               |

An explicit URL wins over every key, so an existing hosted setup is never
rerouted.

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

`training/finetune_lora.py` trains a PEFT adapter on the prepared `text` field.
It supports plain LoRA and 4-bit QLoRA, requires the quality report to pass,
and writes the adapter, trainer log and a training report. QLoRA needs a CUDA
GPU and `bitsandbytes`; the trainer fails clearly instead of falling back to
CPU. Plain LoRA can run on CPU for a small smoke test.

```bash
python3 -m pip install -r training/requirements-lora.txt
python3 training/finetune_lora.py --dry-run
python3 training/finetune_lora.py --method qlora
```

This is continued text training over the corpus, not a chat SFT recipe: the
corpus has no human-reviewed assistant targets, and eval loss is not a claim of
business-answer accuracy. The adapter does not add vision or audio capability.

## Plans and metering

The free-tier model is **included in every plan**, including Démo: it costs the
operator nothing, and `checkModel` accepts it before consulting the plan's hosted
model list. Hosted models stay gated per plan — that is what the paid tiers sell.

Calls and tokens are still metered, for two reasons: a subscriber's ceiling must
mean something, and a runaway loop must be visible. Démo gets 25 calls and 25 000
tokens; paid tiers keep their larger budgets. When a provider omits `usage`, the
response marks its token counts `estimated: true` instead of writing a zero.

## Limits

- The system prompt pins the answer to the supplied JSON and forbids inventing
  figures: the endpoint summarises what the app computed, it does not go and
  find facts. For a different model, set `GEV_AI_MODEL` (or `GEV_AI_BASE_URL`).
- The probe answers "does this endpoint serve that model id", not "is the model
  good". Those are different claims.
- A free tier can withdraw a model. Check `GET /v1/models` when calls start
  failing with HTTP 404 or 410; the response names the id that was asked for.
