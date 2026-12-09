/* Couche 4 — contrôleurs des points et du proxy fournisseur. */

import { sendJson } from '../http/json.mjs';
import { limitParam } from '../http/query.mjs';
import { proxyProvider } from '../http/proxy.mjs';
import { pipelineLayers, pipelinePoints } from '../services/points.mjs';
import { providerSource } from '../services/providers.mjs';

export function provider(req, res, url, pathname) {
  const tail = pathname.slice('/api/pipeline/provider/'.length);
  const slash = tail.indexOf('/');
  const id = slash === -1 ? tail : tail.slice(0, slash);
  const rest = slash === -1 ? '' : tail.slice(slash);
  const source = providerSource(id);
  if (!source)
    return sendJson(res, 404, {
      error: `Fournisseur inconnu : ${id}`,
      code: 'PROVIDER_UNKNOWN',
    });
  return proxyProvider(req, res, source, rest, url.search);
}

export async function layers(req, res, url) {
  try {
    return sendJson(
      res,
      200,
      await pipelineLayers({
        source: url.searchParams.get('source') || undefined,
        portal: url.searchParams.get('portal') || undefined,
        analyze:
          url.searchParams.get('analyze') === '1' ||
          url.searchParams.get('analyze') === 'true',
        query: url.searchParams.get('q') || undefined,
        maxPages: limitParam(url, 'maxPages', 3),
        maxPackages: limitParam(url, 'maxPackages', 300),
      }),
    );
  } catch (error) {
    return sendJson(res, 502, {
      error: String(error?.message || error).slice(0, 300),
      code: 'PIPELINE_LAYERS_FAILED',
    });
  }
}

export async function macroPoints(req, res, url) {
  try {
    return sendJson(
      res,
      200,
      await pipelinePoints({
        source: 'macro',
        bbox: url.searchParams.get('bbox') || undefined,
        limit: Number(url.searchParams.get('limit')) || 20_000,
      }),
    );
  } catch (error) {
    return sendJson(res, 503, {
      error: String(error?.message || error).slice(0, 300),
      code: 'MACRO_POINTS_UNAVAILABLE',
    });
  }
}

export async function businessPoints(req, res, url) {
  try {
    return sendJson(
      res,
      200,
      await pipelinePoints({
        source: 'businesses',
        query: url.searchParams.get('q') || undefined,
        bbox: url.searchParams.get('bbox') || undefined,
        limit: Number(url.searchParams.get('limit')) || 5000,
      }),
    );
  } catch (error) {
    return sendJson(res, 503, {
      error: String(error?.message || error).slice(0, 300),
      code: 'BUSINESS_POINTS_UNAVAILABLE',
    });
  }
}
