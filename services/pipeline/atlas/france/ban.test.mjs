import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';

import { LAYER, banRows } from './ban.mjs';

const HEADER =
  'id;id_fantoir;numero;rep;nom_voie;code_postal;code_insee;nom_commune;lon;lat;type_position';
const CSV = [
  HEADER,
  '97601_0867_00521;97601_0867;521;;Rue Madi Mwamba;97630;97601;Acoua;45.058406;-12.718596;entrée',
  // Sans coordonnée : écartée, jamais posée.
  '97601_0867_00522;97601_0867;522;;Rue Sans Point;97630;97601;Acoua;;;entrée',
  // Voie absente : le point reste, le nom reste nul.
  '97601_0867_00523;97601_0867;523;;;97630;97601;Acoua;45.059;-12.719;entrée',
].join('\n');

function gzipResponse(buffer) {
  return {
    ok: true,
    status: 200,
    headers: { get: (name) => (name === 'content-length' ? String(buffer.length) : null) },
    async arrayBuffer() {
      return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.length);
    },
  };
}

test('le lecteur BAN découpe le point-virgule sans abîmer les virgules', () => {
  const rows = banRows(`${HEADER}\n1;2;3;;Rue de l'Église, Nord;97630;97601;Acoua;45;−12;entrée`);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].nom_voie, "Rue de l'Église, Nord");
  assert.equal(rows[0].code_insee, '97601');
});

test('une adresse publiée devient un point avec ses champs', async () => {
  const body = gzipSync(Buffer.from(CSV, 'utf8'));
  const geojson = await LAYER.read({ fetchImpl: async () => gzipResponse(body) });
  assert.equal(geojson.type, 'FeatureCollection');
  assert.equal(geojson.features.length, 2);
  const [first, second] = geojson.features;
  assert.deepEqual(first.geometry.coordinates, [45.058406, -12.718596]);
  assert.equal(first.properties.nom_voie, 'Rue Madi Mwamba');
  assert.equal(first.properties.nom_commune, 'Acoua');
  assert.equal(first.properties.code_insee, '97601');
  assert.equal(first.properties.type, 'entrée');
  assert.equal(second.properties.nom_voie, null);
  assert.equal(first.properties.id, '97601_0867_00521');
});

test('une erreur HTTP est nommée, pas remplacée par des points', async () => {
  await assert.rejects(
    () =>
      LAYER.read({
        fetchImpl: async () => ({ ok: false, status: 500, headers: { get: () => null } }),
      }),
    /HTTP 500/,
  );
});
