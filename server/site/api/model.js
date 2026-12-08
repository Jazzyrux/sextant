// The house models, served by the published Worker.
//
// Two artifacts were trained in this repository on the Norwegian
// Enhetsregisteret dump — a general sector classifier and ten one-vs-rest
// vertical detectors — and both are plain JSON scored by the same multinomial
// Naive Bayes in `modelInference.js`. Nothing here calls a model server, an API
// key or the network: the artifact is bundled, the arithmetic is local, so the
// published edition classifies exactly like the desktop one.
//
// The measured metrics travel with every answer. They are what the catalogue is
// allowed to sell, and they are not flattering: the general model is right about
// half the time on names alone (macro-F1 0.42 against a 0.29 majority baseline),
// and only five of the ten verticals clear the production F1 bar.
import sectorArtifact from '../../../services/starnet/agents/models/sector-model.json' with { type: 'json' };
import specialistArtifact from '../../../services/starnet/agents/models/specialists.json' with { type: 'json' };
import {
  SPECIALIST_PRODUCTION_F1,
  classifySectorName,
  classifySpecialistModel,
  sectorSummary,
  specialistsSummary,
} from '../../../services/starnet/agents/modelInference.js';

const PREFIX = '/api/model';

export const routes = Object.freeze([
  { path: PREFIX, methods: ['GET'] },
  { path: `${PREFIX}/*`, methods: ['GET'] },
]);

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...headers,
    },
  });
}

/** Both artifacts, as the API and the panel describe them. */
export function modelPayload() {
  const sector = sectorSummary(sectorArtifact);
  const specialists = specialistsSummary(specialistArtifact);
  return {
    edition: 'published',
    inference: {
      family: 'multinomial-naive-bayes',
      features: 'company-name tokens (words of 3+ letters, plus bigrams)',
      runtime: 'in-process, no key, no network',
      productionF1: SPECIALIST_PRODUCTION_F1,
    },
    sector,
    specialists,
    classes: sector.classes || 0,
    productionVerticals: specialists.production || 0,
    api: { classify: `${PREFIX}/classify?name=…` },
    provenance: {
      source: sector.source || specialists.source || null,
      licence: sector.licence || specialists.licence || null,
      note: 'Entraînés depuis le registre norvégien (Brreg, NLOD 2.0). Les métriques sont mesurées sur un dixième du corpus mis de côté, jamais sur l’entraînement.',
    },
  };
}

/** One name, classified by the general model and every vertical detector. */
export function classifyPayload(name, { limit = 5 } = {}) {
  const sector = classifySectorName(sectorArtifact, name);
  const specialists = classifySpecialistModel(specialistArtifact, name);
  const top = specialists.slice(
    0,
    Math.max(1, Math.min(10, Number(limit) || 5)),
  );
  return {
    edition: 'published',
    name: String(name),
    sector,
    specialists: top,
    // A detector below the production bar is shown with its status, never
    // promoted to a recommendation the metrics do not support.
    specialistModelVersion: specialistArtifact.version || null,
    sectorModelVersion: sectorArtifact.version || null,
  };
}

/** Handle one `/api/model...` request, or return null for another route. */
export async function handle(request, url) {
  if (url.pathname !== PREFIX && !url.pathname.startsWith(`${PREFIX}/`))
    return null;
  if (request.method !== 'GET')
    return json({ error: 'method_not_allowed' }, 405, { Allow: 'GET' });

  if (url.pathname === PREFIX) return json(modelPayload());

  if (url.pathname === `${PREFIX}/classify`) {
    const name = (url.searchParams.get('name') || '').trim();
    if (!name) return json({ error: 'missing_name' }, 400);
    if (name.length > 200) return json({ error: 'name_too_long' }, 400);
    return json(
      classifyPayload(name, { limit: url.searchParams.get('limit') }),
    );
  }

  return json({ error: 'unknown_model_route' }, 404);
}
