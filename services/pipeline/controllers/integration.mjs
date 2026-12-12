/* Couche 4 — contrôleurs de la file d'intégration. Aucune règle métier.
 *
 * Une écriture par route : ajouter des travaux, relancer un travail, exécuter
 * un travail. La lecture rend la file avec ses comptes, un travail avec son
 * résultat, et la couche servie avec sa fiche.
 */

import { sendJson, readBody } from '../http/json.mjs';
import { integrationService } from '../services/integration.mjs';

export function overview(req, res) {
  return sendJson(res, 200, integrationService.queue());
}

export function queue(req, res) {
  return sendJson(res, 200, integrationService.queue());
}

export function job(req, res, url) {
  const source = url.searchParams.get('source') || '';
  const result = integrationService.job(source);
  return sendJson(res, result.ok ? 200 : 404, result);
}

/** La couche servie et sa fiche : source, licence, date de lecture, compte. */
export function layer(req, res, url) {
  const source = url.searchParams.get('source') || '';
  const result = integrationService.layer(source);
  return sendJson(res, result.ok ? 200 : 404, result);
}

export async function enqueue(req, res) {
  const body = await readBody(req).catch(() => ({}));
  const sources = Array.isArray(body.sources) && body.sources.length ? body.sources : null;
  return sendJson(res, 200, integrationService.enqueue({ sources }));
}

export async function retry(req, res) {
  const body = await readBody(req);
  const result = integrationService.retry(body.source || '');
  return sendJson(res, result.ok ? 200 : result.status || 409, result);
}

/** Lit une source de la file, une fois : bail, résultat écrit, puis état. */
export async function run(req, res) {
  const body = await readBody(req).catch(() => ({}));
  const result = await integrationService.run({
    source: body.source || '',
    owner: body.owner || 'pipeline',
  });
  const status = result.ok
    ? 200
    : result.code === 'DEJA_EN_COURS' || result.code === 'DEJA_LU'
      ? 409
      : result.code === 'SOURCE_ABSENTE' || result.code === 'FILE_VIDE'
        ? 404
        : 200;
  return sendJson(res, status, result);
}
