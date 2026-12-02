/**
 * AI enrichment of imported rows.
 *
 * A register gives a name, a town and a legal identifier; it rarely gives a
 * usable sector or a one-line description. This asks the model configured for
 * the app (`aiConfig()`: DeepSeek 4.1 Flash on a free cloud tier) to do exactly
 * that, and nothing else: no invented numbers, no website, no phone.
 * The endpoint is probed first, so a key or a model that is not there is
 * reported as such instead of looking like a failed import.
 */

import { AI_CLOUD_KEYS, aiConfig, probeModelServer } from '../../../server/providers/ai.js';
import { SECTOR_IDS } from './sectors.js';

const SYSTEM = [
  'Tu classes des entreprises dans un référentiel de secteurs.',
  'Réponds uniquement en JSON: {"results":[{"id":"...","sector":"...","description":"..."}]}.',
  'sector doit être un identifiant de la liste fournie.',
  'description: une phrase factuelle tirée du nom et de la ville, sans chiffre inventé, sans site web, sans téléphone.',
].join(' ');

function probeReason(probe, config) {
  const http = /^HTTP (\d{3})$/.exec(String(probe?.error || ''));
  if (http) return httpReason(Number(http[1]));
  return `modèle injoignable (${probe?.error || 'hors ligne'}) sur ${config.baseUrl}`;
}

function httpReason(status) {
  if (status === 401 || status === 403)
    return `clé IA absente ou invalide (${AI_CLOUD_KEYS.join(' / ')}) — HTTP ${status}`;
  if (status === 410)
    return 'le fournisseur a retiré ce modèle (HTTP 410) — compare l’identifiant avec GET /v1/models';
  return `HTTP ${status}`;
}

/** The refusal reason, with a retired key explained when one is still present. */
function missingKeyReason(config) {
  const base = `aucune clé cloud — renseigne ${config.missing.join(' ou ')} (modèle attendu : ${config.model})`;
  return config.note ? `${base} · ${config.note}` : base;
}

function parseJson(text) {
  const trimmed = String(text || '')
    .trim()
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/, '')
    .trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

/**
 * Classify the distinct activity labels of a source — not every row.
 *
 * A register repeats the same sentence thousands of times (68 000 Mexican
 * rows hold a few thousand distinct activities). Asking the model once per
 * label, then applying the answer to every row that carries it, turns a
 * vocabulary problem into a handful of calls.
 */
export async function classifyIndustriesWithAi({
  store,
  source,
  limit = 40,
  batchSize = 15,
  fetchImpl = (...args) => fetch(...args),
  timeoutMs = 120_000,
} = {}) {
  if (!store?.query || !source)
    return { ok: false, updated: 0, industries: 0, model: null, reason: 'source absente' };
  const rows = await store.query(
    `SELECT industry, COUNT(*) AS count FROM companies
     WHERE source = ? AND industry IS NOT NULL AND (sector = 'other' OR sector IS NULL)
     GROUP BY industry ORDER BY count DESC LIMIT ?`,
    [source, Math.max(1, Math.min(Number(limit) || 40, 200))],
  );
  if (!rows.length)
    return { ok: true, updated: 0, industries: 0, model: null, reason: null };

  const loadId = `ai:industries:${source}`;
  await store.startLoad({
    id: loadId,
    source: 'ai',
    label: `IA · secteurs de ${source}`,
    unit: 'industries',
    total: rows.length,
    reset: true,
  });
  const config = aiConfig();
  // No key, no model: say which keys unlock the cloud model instead of running
  // anything on the operator's machine.
  if (!config.configured) {
    const reason = missingKeyReason(config);
    await       await store.failLoad(loadId, reason);
    return {
      ok: false,
      updated: 0,
      industries: 0,
      model: config.model,
      reason,
    };
  }
  const probe = await probeModelServer(config, { fetchImpl, timeoutMs: 1500 });
  if (!probe.reachable) {
    const reason = probeReason(probe, config);
    await       await store.failLoad(loadId, reason);
    return {
      ok: false,
      updated: 0,
      industries: 0,
      model: config.model,
      reason,
    };
  }
  // Only the configured model: silently running the job on whatever is
  // installed would hide a missing download and report another model's work.
  if (probe.models.length && !probe.models.includes(config.model)) {
    const reason = `modèle ${config.model} absent de ce fournisseur (annoncés : ${probe.models.slice(0, 8).join(', ')}) — vérifie GET /v1/models`;
    await       await store.failLoad(loadId, reason);
    return {
      ok: false,
      updated: 0,
      industries: 0,
      model: config.model,
      reason,
    };
  }
  const model = config.model;

  const sectors = new Set(SECTOR_IDS);
  let updated = 0;
  let classified = 0;
  const size = Math.max(1, Math.min(Number(batchSize) || 15, 40));
  for (let offset = 0; offset < rows.length; offset += size) {
    const chunk = rows.slice(offset, offset + size);
    let response;
    try {
      response = await fetchImpl(`${config.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(config.key ? { Authorization: `Bearer ${config.key}` } : {}),
        },
        body: JSON.stringify({
          model,
          temperature: 0,
          messages: [
            {
              role: 'system',
              content: `Classe chaque activité dans un seul secteur de cette liste: ${SECTOR_IDS.join(
                ', ',
              )}. Réponds uniquement en JSON: {"results":[{"industry":"<copie exacte>","sector":"<secteur>"}]}. Ne modifie jamais le texte industry.`,
            },
            {
              role: 'user',
              content: JSON.stringify(chunk.map((row) => row.industry)),
            },
          ],
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const reason = `appel impossible : ${String(error?.message || error).slice(0, 120)}`;
      await       await store.failLoad(loadId, reason);
      return { ok: updated > 0, updated, industries: classified, model, reason };
    }
    if (!response.ok) {
      const reason = httpReason(response.status);
      await       await store.failLoad(loadId, reason);
      return { ok: updated > 0, updated, industries: classified, model, reason };
    }
    const body = await response.json().catch(() => ({}));
    const parsed = parseJson(body?.choices?.[0]?.message?.content) || {};
    const results = Array.isArray(parsed) ? parsed : parsed.results || [];
        let landed = 0;
    for (const row of results) {
      if (!sectors.has(row?.sector) || typeof row.industry !== 'string') continue;
      const changes = await store.classifyIndustry(source, row.industry, row.sector);
      if (changes > 0) {
        classified += 1;
        updated += changes;
        landed += 1;
      }
    }
    await store.addLoad(loadId, {
      extracted: landed,
      total: rows.length,
      unit: 'industries',
      status: 'running',
    });
  }
  if (updated > 0) {
    await store.addLoad(loadId, { total: rows.length, unit: 'industries', status: 'done' });
  } else {
    await store.failLoad(loadId, 'aucune activité classée');
  }
  return {
    ok: updated > 0,
    updated,
    industries: classified,
    model,
    reason: updated > 0 ? null : 'aucune activité classée',
  };
}

function parseResults(text) {
  const trimmed = String(text || '')
    .trim()
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/, '')
    .trim();
  if (!trimmed) return [];
  try {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) return parsed;
    return Array.isArray(parsed?.results) ? parsed.results : [];
  } catch {
    return [];
  }
}

/**
 * @returns {Promise<{ok: boolean, enriched: number, model: string|null,
 *   reason: string|null}>}
 */
export async function enrichCompaniesWithAi({
  store,
  companies = [],
  limit = 12,
  fetchImpl = (...args) => fetch(...args),
  timeoutMs = 20_000,
} = {}) {
  const batch = companies
    .filter((company) => company?.id && company?.name)
    .slice(0, Math.max(1, Math.min(Number(limit) || 12, 50)));
  if (!store || !batch.length)
    return { ok: true, enriched: 0, model: null, reason: null };

  const config = aiConfig();
  if (!config.configured)
    return {
      ok: false,
      enriched: 0,
      model: config.model,
      reason: missingKeyReason(config),
    };
  const probe = await probeModelServer(config, { fetchImpl, timeoutMs: 1500 });
  if (!probe.reachable)
    return {
      ok: false,
      enriched: 0,
      model: config.model,
      reason: probeReason(probe, config),
    };
  // Only the configured model: substituting an installed one would report
  // another model's work under the name of the one that was asked for.
  if (probe.models.length && !probe.models.includes(config.model))
    return {
      ok: false,
      enriched: 0,
      model: config.model,
      reason: `modèle ${config.model} absent de ce fournisseur (annoncés : ${probe.models.slice(0, 8).join(', ')}) — vérifie GET /v1/models`,
    };
  const model = config.model;

  let response;
  try {
    response = await fetchImpl(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(config.key ? { Authorization: `Bearer ${config.key}` } : {}),
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        messages: [
          {
            role: 'system',
            content: `${SYSTEM} Secteurs: ${SECTOR_IDS.join(', ')}.`,
          },
          {
            role: 'user',
            content: JSON.stringify(
              batch.map((company) => ({
                id: company.id,
                name: company.name,
                city: company.city,
                country: company.country,
              })),
            ),
          },
        ],
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    return {
      ok: false,
      enriched: 0,
      model: config.model,
      reason: `appel impossible : ${String(error?.message || error).slice(0, 120)}`,
    };
  }
  if (!response.ok)
    return {
      ok: false,
      enriched: 0,
      model: config.model,
      reason: httpReason(response.status),
    };

  const body = await response.json().catch(() => ({}));
  const results = parseResults(body?.choices?.[0]?.message?.content);
  let enriched = 0;
  for (const row of results) {
    if (!row?.id || typeof store.get !== 'function' || !await store.get(row.id))
      continue;
    const patch = {};
    if (SECTOR_IDS.includes(row.sector)) patch.sector = row.sector;
    const description = String(row.description || '').trim();
    if (description) patch.description = description.slice(0, 400);
    if (!Object.keys(patch).length) continue;
    await store.update(row.id, patch);
    enriched += 1;
  }
  return {
    ok: enriched > 0,
    enriched,
    model,
    reason: enriched ? null : 'aucune fiche exploitable dans la réponse',
  };
}
