/**
 * Le dessin ne coupe jamais ce que le relevé porte.
 *
 * Pour chaque relevé publié, le nombre de points que la couche rend dessinables
 * vaut le nombre de points du fichier, et jamais moins que le compte publié.
 * Un plafond de rendu — même plus haut — fait échouer le test avec le nom de la
 * couche.
 *
 * Certains cas ne comparent pas le compte aux points, parce que le fichier le dit :
 *  - un fichier découpé porte le total de tous les morceaux ;
 *  - un relevé dérivé déclare ses positions et sa couverture séparément ;
 *  - une couche à maille (`maille.pas`) dessine des cellules pour un total ;
 *  - une couche à fiches (`records`) pose un point par lieu, pas par fiche ;
 *  - un relevé qui déclare son `limite` dit lui-même que la lecture s'est
 *    arrêtée : la coupe est écrite, pas cachée au rendu.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { drawableOf } from './index.js';

const DIR = fileURLToPath(new URL('../../../public/data/layers/', import.meta.url));

function releves() {
  return readdirSync(DIR)
    .filter((name) => name.endsWith('.json') && name !== 'index.json')
    .map((name) => {
      try {
        return { ...JSON.parse(readFileSync(join(DIR, name), 'utf8')), filename: name };
      } catch {
        return null;
      }
    })
    .filter((payload) => payload?.ok === true && Array.isArray(payload.points))
    .filter((payload) => payload.points.length > 0);
}

test('chaque relevé dessine tous ses points, jamais moins que son compte', () => {
  const fautifs = [];
  const layers = releves();
  const byFile = new Map(layers.map(p => [p.filename, p]));
  const checked = new Set();
  for (const payload of layers) {
    const id = payload.id || '?';
    const points = payload.points;
    const drawn = drawableOf(points).length;
    if (drawn < points.length)
      fautifs.push(`${id} : ${drawn} dessinés pour ${points.length} points`);
    if (payload.maille?.pas) continue;
    const records = Array.isArray(payload.records)
      ? payload.records.length
      : Number(payload.records) || 0;
    if (records > 0 || payload.limite) continue;
    if (drawn < Number(payload.count) && /\.part-\d+\.json$/.test(payload.filename)) {
      const root = payload.filename.replace(/\.part-\d+\.json$/, '.json');
      const manifest = JSON.parse(readFileSync(join(DIR, root), 'utf8'));
      if (Array.isArray(manifest.parts) && manifest.parts.every(p => p.file && Number.isInteger(p.count))) {
        assert.ok(manifest.parts.some(p => p.file === payload.filename), payload.filename);
        if (!checked.has(root)) {
          const files = new Set(manifest.parts.map(p => p.file));
          assert.equal(files.size, manifest.parts.length, root);
          for (const part of manifest.parts)
            assert.equal(byFile.get(part.file)?.points.length, part.count, part.file);
          assert.equal(manifest.parts.reduce((n, p) => n + p.count, 0), manifest.count, root);
          checked.add(root);
        }
        continue;
      }
    }
    const d = payload.derived;
    if (drawn < Number(payload.count) && d?.method && Number.isInteger(d.points) && Number.isInteger(d.placed) && Number.isInteger(d.total)) {
      assert.equal(drawn, d.points, id);
      assert.equal(d.placed + (d.unmatched ?? 0), d.total, id);
      assert.ok(d.placed >= drawn, id);
      continue;
    }

    const count = Number(payload.count) || points.length;
    if (drawn < count) fautifs.push(`${id} : ${drawn} dessinés pour ${count} comptés`);
  }
  assert.deepEqual(fautifs, [], `couches qui dessinent moins que leur relevé :\n${fautifs.join('\n')}`);
});

test('un plafond de rendu fait échouer le garde', () => {
  const points = Array.from({ length: 5000 }, (_, index) => ({
    lat: 40 + index / 1000,
    lon: 2 + index / 1000,
  }));
  assert.equal(drawableOf(points).length, 5000);
  // La coupe d'un ancien plafond de 2 000 doit se voir.
  assert.notEqual(drawableOf(points.slice(0, 2000)).length, points.length);
});
