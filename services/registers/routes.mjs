/**
 * Routes de l'API des registres.
 *
 * Lecture seule. Chaque réponse est construite à partir du catalogue chargé
 * depuis `chain/<ISO>/`. Les états de source restent à trois valeurs ; `usable`
 * reste `true`, `false` ou `null` (non tranché), jamais converti en `true`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { serviceHealth } from '../shared/build.mjs';
import {
  API_VERSION,
  HttpError,
  assertIso2,
  fail,
  notFoundRoute,
  parseEnum,
  sendJson,
} from './http.mjs';
import {
  SOURCE_STATES,
  STAGES,
  jurisdictionView,
  listEntities,
  listJurisdictions,
} from './model.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

let openApiCache = null;
function loadOpenApi() {
  if (openApiCache) return openApiCache;
  const raw = fs.readFileSync(path.join(HERE, 'openapi.json'), 'utf8');
  openApiCache = JSON.parse(raw);
  return openApiCache;
}

function indexPayload(catalog) {
  return {
    service: 'sextant-registers-api',
    version: API_VERSION,
    read_only: true,
    built_at: catalog.built_at,
    source_root: 'chain/<ISO>/ (sorties réelles des chaînes pays)',
    data_model: {
      source_state: {
        proven: 're-testée au maillon 2, verdict confirme/corrige, usable: true',
        partial: 'mesurée une fois sans re-test, ou re-testée puis écartée',
        untested: 'sonde non atteinte ou verdict unverifiable',
      },
      jurisdiction_state:
        'state.reached vient du dossier pays (maillon 3) ; null si le dossier n’existe pas',
    },
    jurisdictions: listJurisdictions(catalog).map((j) => j.iso2),
    endpoints: [
      'GET /health',
      'GET /v1/jurisdictions',
      'GET /v1/jurisdictions/{iso2}',
      'GET /v1/jurisdictions/{iso2}/sources',
      'GET /v1/jurisdictions/{iso2}/sources/{sourceId}',
      'GET /v1/jurisdictions/{iso2}/channels',
      'GET /v1/jurisdictions/{iso2}/entities',
      'GET /v1/entities',
      'GET /v1/entities/{entityId}',
      'GET /openapi.json',
    ],
  };
}

function listJurisdictionRows(catalog, url) {
  const stage = parseEnum(url.searchParams, 'stage', STAGES);
  const state = url.searchParams.get('state');
  const knownStates = [...new Set(listJurisdictions(catalog).map((r) => r.state))].filter(
    (s) => s !== null,
  );
  const allowedStates = [...knownStates, 'none'];
  if (state !== null && !allowedStates.includes(state)) {
    throw new HttpError(422, 'invalid_parameter', `Paramètre « state » invalide : « ${state} ».`, {
      parameter: 'state',
      received: state,
      allowed: allowedStates,
      note: 'state = état atteint du pays ; none = aucun état atteint (dossier absent)',
    });
  }
  let rows = listJurisdictions(catalog);
  if (stage) rows = rows.filter((r) => r.stage === stage);
  if (state === 'none') rows = rows.filter((r) => r.state === null);
  else if (state) rows = rows.filter((r) => r.state === state);
  return { stage, state, rows };
}

function channelsPayload(iso2, jurisdiction) {
  const channels = jurisdiction.sources
    .filter((s) => s.channel_type)
    .map((s) => ({
      source_id: s.id,
      name: s.name,
      channel_type: s.channel_type,
      url: s.url,
      access: s.access,
      http_code: s.http_code,
      checked_at: s.checked_at,
      licence_reuse: s.licence.reuse,
      state: s.state,
      usable: s.usable,
      absence_proof: s.absence_proof,
    }));
  const byState = { proven: 0, partial: 0, untested: 0 };
  for (const c of channels) byState[c.state] += 1;
  return {
    iso2,
    count: channels.length,
    by_state: byState,
    by_access: channels.reduce((acc, c) => {
      const key = c.access ?? 'unknown';
      acc[key] = (acc[key] ?? 0) + 1;
      return acc;
    }, {}),
    channels,
  };
}

function sourcesPayload(iso2, jurisdiction, url) {
  const state = parseEnum(url.searchParams, 'state', SOURCE_STATES);
  const usableRaw = url.searchParams.get('usable');
  let usable = null;
  if (usableRaw !== null) {
    if (usableRaw !== 'true' && usableRaw !== 'false') {
      throw new HttpError(422, 'invalid_parameter', `Paramètre « usable » invalide : « ${usableRaw} ».`, {
        parameter: 'usable',
        received: usableRaw,
        allowed: ['true', 'false'],
      });
    }
    usable = usableRaw === 'true';
  }
  let rows = jurisdiction.sources;
  if (state) rows = rows.filter((s) => s.state === state);
  if (usable !== null) rows = rows.filter((s) => s.usable === usable);
  return { iso2, count: rows.length, filters: { state, usable }, total: jurisdiction.sources.length, sources: rows };
}

function jurisdictionRoutes(res, catalog, segments, url) {
  const iso2 = assertIso2(segments[2]);
  const jurisdiction = catalog.jurisdictions.get(iso2);
  if (!jurisdiction) {
    throw new HttpError(
      404,
      'jurisdiction_not_found',
      `Aucune chaîne pays pour ${iso2} dans ce dépôt.`,
      { iso2, known: [...catalog.jurisdictions.keys()] },
    );
  }

  if (segments.length === 3) return sendJson(res, 200, jurisdictionView(jurisdiction));

  if (segments[3] === 'sources') {
    if (segments.length === 4) return sendJson(res, 200, sourcesPayload(iso2, jurisdiction, url));
    if (segments.length === 5) {
      const source = jurisdiction.sources.find((s) => s.id === segments[4]);
      if (!source) {
        throw new HttpError(404, 'source_not_found', `Source ${segments[4]} inconnue pour ${iso2}.`, {
          iso2,
          source_id: segments[4],
          known: jurisdiction.sources.map((s) => s.id),
        });
      }
      return sendJson(res, 200, source);
    }
  }

  if (segments[3] === 'channels' && segments.length === 4) {
    return sendJson(res, 200, channelsPayload(iso2, jurisdiction));
  }

  if (segments[3] === 'entities' && segments.length === 4) {
    const entities = listEntities(catalog, iso2);
    return sendJson(res, 200, { iso2, count: entities.length, entities });
  }

  return notFoundRoute(`/${segments.join('/')}`);
}

function entityRoutes(res, catalog, segments, url) {
  if (segments.length === 2) {
    const iso2Raw = url.searchParams.get('jurisdiction');
    const iso2 = iso2Raw === null ? null : assertIso2(iso2Raw);
    const entities = listEntities(catalog, iso2 ?? undefined);
    return sendJson(res, 200, { count: entities.length, entities });
  }
  if (segments.length === 3) {
    const entity = catalog.entities.get(segments[2]);
    if (!entity) {
      throw new HttpError(404, 'entity_not_found', `Entité ${segments[2]} inconnue.`, {
        entity_id: segments[2],
        known: [...catalog.entities.keys()],
      });
    }
    return sendJson(res, 200, entity);
  }
  return notFoundRoute(`/${segments.join('/')}`);
}

export function handle(req, res, catalog) {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const pathname = url.pathname.replace(/\/+$/, '') || '/';

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return fail(
      res,
      405,
      'method_not_allowed',
      `Méthode ${req.method} refusée : l’API est en lecture seule.`,
      { method: req.method, allowed: ['GET', 'HEAD'] },
      { allow: 'GET, HEAD' },
    );
  }

  if (pathname === '/') return sendJson(res, 200, indexPayload(catalog));

  if (pathname === '/health') {
    return sendJson(res, 200, {
      ...serviceHealth('sextant-registers-api'),
      status: 'ok',
      read_only: true,
      built_at: catalog.built_at,
      jurisdictions: catalog.jurisdictions.size,
      entities: catalog.entities.size,
      files: catalog.files.length,
    });
  }

  if (pathname === '/openapi.json') return sendJson(res, 200, loadOpenApi());

  if (pathname === '/v1/jurisdictions') {
    const { stage, state, rows } = listJurisdictionRows(catalog, url);
    return sendJson(res, 200, { count: rows.length, filters: { stage, state }, jurisdictions: rows });
  }

  const segments = pathname.split('/').filter(Boolean);
  if (segments[0] === 'v1' && segments[1] === 'jurisdictions' && segments.length >= 3) {
    return jurisdictionRoutes(res, catalog, segments, url);
  }
  if (segments[0] === 'v1' && segments[1] === 'entities') {
    return entityRoutes(res, catalog, segments, url);
  }

  return notFoundRoute(pathname);
}
