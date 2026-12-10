/**
 * La geometrie d'un etage.
 *
 * Une cellule a une colonne et une ligne ; une facilite a un emplacement. Ces
 * conversions sont communes au batiment et a la carte.
 *
 * Decoupe de `services/starnet/core/city.js` ; les exports gardent leur nom.
 */

import { join } from 'node:path';

import { CITY_AMENITY_W, CITY_BLOCK_COLS, CITY_CELL_H, CITY_CELL_W, CITY_COLUMNS, CITY_GAP, readJsonl } from './base.js';

export function threadFor(root, code) {
  if (!/^[A-Z]{2}$/.test(code)) return [];
  return readJsonl(join(root, '.gev', 'factions', code, 'thread.ndjson')).slice(-6);
}

function cellX(col) {
  return col * CITY_CELL_W + Math.floor(col / CITY_BLOCK_COLS) * CITY_GAP;
}

function cellY(row) {
  return row * (CITY_CELL_H + CITY_GAP);
}

function amenityX(slot) {
  return 3 + (slot - 1) * (CITY_AMENITY_W + 6);
}

function layoutFor(slot) {
  const col = slot % CITY_COLUMNS;
  const row = Math.floor(slot / CITY_COLUMNS);
  return {
    col,
    row,
    x: cellX(col),
    y: cellY(row),
    w: CITY_CELL_W,
    h: CITY_CELL_H,
  };
}
