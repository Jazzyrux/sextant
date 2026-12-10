/**
 * Les constantes et les lecteurs de la cite.
 *
 * Les dimensions de la tour, la courbe de niveau, le cache du snapshot et les
 * petits lecteurs de fichiers : tout ce que les autres couches partagent sans
 * dependre d'elles.
 *
 * Decoupe de `services/starnet/core/city.js` ; les exports gardent leur nom.
 */

import { existsSync, readFileSync } from 'node:fs';
import { readJson } from '../../../shared/readers.js';
import {
  count,
  num,
  hash,
  iso,
  levelForXp,
} from '../../../shared/numbers.js';
export { num as finite, count, iso, levelForXp };
export { readJson };

export const CITY_VERSION = 3;
export const CITY_FLOORS = 8;
export const CITY_CELLS_PER_FLOOR = 28;
export const CITY_COLUMNS = 14;
export const CITY_ROWS = 2;
export const CITY_CELL_W = 12;
export const CITY_CELL_H = 8;
export const CITY_FORUMS = 14;
export const CITY_GAP = 3;
export const CITY_BLOCK_COLS = 4;
export const CITY_BLOCK_ROWS = 4;
export const CITY_FLOOR_W = 192;
export const CITY_FLOOR_H = 33;
export const CITY_WORLD_W = CITY_FLOOR_W;
export const CITY_WORLD_H = CITY_FLOOR_H;
export const CITY_CORRIDOR_Y = 19;
export const CITY_FACILITY_Y = 23;
export const CITY_FACILITY_H = 7;
export const CITY_ELEVATOR_X = 180;
export const CITY_AMENITY_W = 48;
export const CITY_MAX_DELIVERABLES = 20;

export function readJsonl(path) {
  if (!existsSync(path)) return [];
  try {
    return readFileSync(path, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

export function text(value, max = 240) {
  return typeof value === 'string' && value.trim()
    ? value.trim().slice(0, max)
    : null;
}

export function kindOf(agentId) {
  const id = String(agentId || '');
  if (id === 'agent') return 'hero';
  if (/^faction-[a-z0-9]{1,8}$/.test(id)) return 'lead';
  if (id.startsWith('night-')) return 'night';
  if (id.includes('-role-')) return 'role';
  if (id.endsWith('-unit')) return 'unit';
  if (id.includes('-team-')) return 'teamRole';
  if (id.endsWith('-team')) return 'team';
  if (id.startsWith('integration-')) return 'team';
  return 'other';
}

export function roleOf(agentId) {
  const id = String(agentId || '');
  if (id.includes('-role-')) return id.split('-role-').pop();
  if (id.includes('-team-')) return id.split('-team-').pop();
  if (id.endsWith('-unit')) return 'unite';
  if (id.startsWith('night-')) return id.slice(6);
  return null;
}

export function codeOf(cellId) {
  if (cellId === 'nuit') return 'NUIT';
  if (cellId.startsWith('faction-') || cellId.startsWith('integration-')) {
    return cellId.split('-')[1].toUpperCase();
  }
  return cellId.toUpperCase();
}

export function isCountryCell(cellId) {
  return cellId.startsWith('faction-');
}

function isIntegrationCell(cellId) {
  return cellId.startsWith('integration-') && cellId !== 'integration-forge';
}

export const ROLE_LABELS = {
  veille: 'Veille',
  recensement: 'Recensement',
  collecte: 'Collecte',
  enrichissement: 'Enrichissement',
  juridictions: 'Juridictions',
  connecteurs: 'Connecteurs',
  sources: 'Sources',
  macro: 'Macro',
  controle: 'Contrôle',
};
