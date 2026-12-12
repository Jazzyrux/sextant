/**
 * Le fichier du jour de gpsjam.org ne donne pas de coordonnées : il donne des
 * cellules H3. Ce test prouve que la couche dessine exactement les cellules
 * lues, et que chaque point tombe dans la cellule dont il vient.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { latLngToCell } from 'h3-js';
import {
  GPSJAM_RESOLUTION,
  parseCsv,
  readGpsJamCells,
  readGpsJamManifest,
} from './readers.mjs';

const MANIFEST = [
  'date,suspect,num_bad_aircraft_hexes,source',
  '2026-12-10,false,648,merged',
  '2026-12-11,false,617,merged',
  '',
].join('\r\n');

function dayFile() {
  const cells = [
    latLngToCell(48.85, 2.35, GPSJAM_RESOLUTION),
    latLngToCell(31.5, 34.9, GPSJAM_RESOLUTION),
    latLngToCell(55.75, 37.61, GPSJAM_RESOLUTION),
    latLngToCell(-33.87, 151.21, GPSJAM_RESOLUTION),
  ];
  const rows = cells.map((hex, index) => `${hex},2,${index + 1}`);
  return {
    cells,
    text: ['hex,count_good_aircraft,count_bad_aircraft', ...rows, ''].join('\n'),
  };
}

test('le manifeste donne le jour du fichier', () => {
  assert.deepEqual(readGpsJamManifest(MANIFEST), {
    date: '2026-12-11',
    bad: 617,
  });
});

test('autant de cellules que de lignes, et un point par cellule', () => {
  const { cells: written, text } = dayFile();
  const cells = readGpsJamCells(text);
  const lines = parseCsv(text).filter((row) => row.join('') !== '').length - 1;
  assert.equal(cells.length, lines);
  assert.equal(cells.length, written.length);
  assert.deepEqual(
    cells.map((cell) => cell.hex),
    written,
  );
});

test('chaque point tombe dans la cellule dont il vient', () => {
  const cells = readGpsJamCells(dayFile().text);
  for (const cell of cells) {
    assert.equal(latLngToCell(cell.lat, cell.lon, GPSJAM_RESOLUTION), cell.hex);
    assert.ok(Number.isFinite(cell.lat) && Number.isFinite(cell.lon));
    assert.notEqual(cell.lat, 0);
  }
});

test('un fichier aux autres colonnes échoue, sans point par défaut', () => {
  assert.throws(
    () => readGpsJamCells('hex,good,bad\n841fb47ffffffff,1,1\n'),
    /colonnes attendues/,
  );
});

test('un identifiant qui n’est pas une cellule de la résolution échoue', () => {
  const finer = latLngToCell(48.85, 2.35, GPSJAM_RESOLUTION + 1);
  assert.throws(
    () =>
      readGpsJamCells(
        `hex,count_good_aircraft,count_bad_aircraft\n${finer},1,1\n`,
      ),
    /resolution 5, 4 attendue/,
  );
});
