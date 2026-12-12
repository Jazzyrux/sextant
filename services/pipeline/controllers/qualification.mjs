/* Couche 4 — contrôleurs de la qualification. Aucune règle métier.
 *
 * Une seule écriture passe par `POST /api/pipeline/qualification/fiches` : la
 * fiche d'une source, remplie par l'agent. La machine répond 201 quand elle est
 * acceptée, 422 avec la liste des champs fautifs quand elle ne l'est pas.
 */

import { sendJson, readBody } from '../http/json.mjs';
import {
  qualificationSchema,
  qualificationService,
} from '../services/qualification.mjs';

export async function overview(req, res) {
  return sendJson(res, 200, await qualificationService.overview());
}

export async function queue(req, res) {
  return sendJson(res, 200, await qualificationService.queue());
}

/** Le compte honnête : fiches faites, en file, refusées avec motif. */
export function status(req, res) {
  return sendJson(res, 200, qualificationService.status());
}

/** Tranche les fiches ouvertes : une lecture par flux, datée, avec sa preuve. */
export async function readOpen(req, res) {
  const body = await readBody(req).catch(() => ({}));
  const only = Array.isArray(body.sources) && body.sources.length ? body.sources : null;
  return sendJson(res, 200, await qualificationService.readOpen({ only }));
}

/** Publie l'instantané des fiches dans le dépôt, avec l'empreinte de chacune. */
export function snapshot(req, res) {
  return sendJson(res, 200, qualificationService.exportSnapshot());
}

/** Un jeu CKAN : une entrée de file par ressource, avec son format et son URL. */
export async function ckan(req, res) {
  const body = await readBody(req);
  const result = qualificationService.ckanPackage(body.package || body.jeu, {
    portal: body.portal || body.portail,
  });
  return sendJson(res, result.ok ? 200 : result.status || 400, result);
}

export function schema(req, res) {
  return sendJson(res, 200, qualificationSchema());
}

export function task(req, res, url) {
  const sources = url.searchParams.getAll('source').filter(Boolean);
  if (sources.length > 1)
    return sendJson(res, 400, {
      ok: false,
      code: 'TACHE_REFUSEE',
      message: 'une seule source par tâche : découpez la liste en tâches.',
    });
  const parties = (url.searchParams.get('parties') || '')
    .split(',')
    .map((partie) => partie.trim())
    .filter(Boolean);
  const result = qualificationService.task({
    source: url.searchParams.get('source') || '',
    parties,
    maxPartiesParTache: Number(url.searchParams.get('max')) || undefined,
  });
  return sendJson(res, result.ok ? 200 : result.status || 400, result);
}

export async function enqueue(req, res) {
  const body = await readBody(req);
  const result = qualificationService.enqueue({ source: body.source });
  return sendJson(res, result.ok ? 200 : result.status || 400, result);
}

export async function changeStatus(req, res) {
  const body = await readBody(req);
  const result = qualificationService.changeStatus({
    source: body.source,
    statut: body.statut,
    motif: body.motif,
  });
  return sendJson(res, result.ok ? 200 : result.status || 400, result);
}

export async function submitFiche(req, res) {
  const body = await readBody(req);
  const result = qualificationService.submitFiche(body);
  if (!result.ok) {
    return sendJson(res, result.status || 422, {
      ok: false,
      code: result.code || 'QUALIFICATION_INVALIDE',
      message: result.message,
      errors: result.errors || [],
    });
  }
  return sendJson(res, 201, result);
}

export function fiche(req, res, source) {
  const result = qualificationService.ficheFor(source);
  return sendJson(res, result.ok ? 200 : 404, result);
}
