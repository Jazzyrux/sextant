/**
 * La clé simple du pipeline : un secret partagé, dans un seul en-tête.
 *
 * Le service ne lit le secret qu'à l'appel, jamais au chargement : un test peut
 * le poser, et un redémarrage n'est pas nécessaire pour le changer.
 *
 * Trois états, et l'absence de configuration est un état à part entière :
 *   - `not-configured` — `GEV_PIPELINE_SECRET` est vide ; l'appelant décide
 *     quoi faire, mais une surface d'agent ne s'ouvre pas sans clé ;
 *   - `missing` / `refused` — en-tête absent, ou valeur fausse ;
 *   - `ok`.
 *
 * La comparaison est à temps constant : un refus ne dit jamais *combien* de
 * caractères sont bons.
 */

import { timingSafeEqual } from 'node:crypto';

export const SECRET_HEADER = 'x-sextant-secret';
export const SECRET_ENV = 'GEV_PIPELINE_SECRET';

export function configuredSecret() {
  return String(process.env[SECRET_ENV] || '').trim();
}

/** L'en-tête, ou `Authorization: Bearer <secret>` pour les clients MCP. */
export function presentedSecret(req) {
  const direct = req.headers?.[SECRET_HEADER];
  if (typeof direct === 'string' && direct.trim()) return direct.trim();
  const bearer = /^Bearer\s+(\S+)$/i.exec(String(req.headers?.authorization || ''));
  return bearer ? bearer[1] : null;
}

function same(left, right) {
  const a = Buffer.from(left, 'utf8');
  const b = Buffer.from(right, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** `not-configured` | `missing` | `refused` | `ok`. */
export function authState(req) {
  const expected = configuredSecret();
  if (!expected) return 'not-configured';
  const presented = presentedSecret(req);
  if (!presented) return 'missing';
  return same(presented, expected) ? 'ok' : 'refused';
}
