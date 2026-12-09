/**
 * Glue HTTP : erreurs, enveloppe JSON, validation des paramètres.
 *
 * Une seule enveloppe d'erreur pour toute l'API :
 *   { error: { code, message, details } }
 * Codes de transport : 404 route inconnue, 422 paramètre refusé,
 * 405 méthode refusée (API en lecture seule), 500 erreur interne.
 */

export const API_VERSION = '1';

export class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload, null, 2);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    'x-api-version': API_VERSION,
    ...extraHeaders,
  });
  res.end(body);
}

export function fail(res, status, code, message, details, extraHeaders) {
  sendJson(res, status, { error: { code, message, details: details ?? null } }, extraHeaders);
}

export function assertIso2(raw) {
  if (!/^[A-Za-z]{2}$/.test(raw)) {
    throw new HttpError(
      422,
      'invalid_iso2',
      `Code pays invalide « ${raw} » : deux lettres ISO 3166-1 alpha-2 attendues.`,
      { received: raw, expected: '^[A-Za-z]{2}$' },
    );
  }
  return raw.toUpperCase();
}

export function parseEnum(searchParams, name, allowed) {
  const value = searchParams.get(name);
  if (value === null) return null;
  if (!allowed.includes(value)) {
    throw new HttpError(
      422,
      'invalid_parameter',
      `Paramètre « ${name} » invalide : « ${value} ».`,
      { parameter: name, received: value, allowed },
    );
  }
  return value;
}

export function notFoundRoute(pathname) {
  throw new HttpError(404, 'not_found', `Route inconnue : ${pathname}.`, {
    hint: 'Voir GET / pour l’index et GET /openapi.json pour le contrat.',
  });
}
