import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';

import { LAYER } from './dvf.mjs';

const HEADER =
  'id_mutation,date_mutation,numero_disposition,nature_mutation,valeur_fonciere,adresse_nom_voie,code_postal,code_commune,nom_commune,lot1_numero,surface_reelle_bati,type_local,longitude,latitude';
const CSV = [
  HEADER,
  '2024-1,2024-01-02,000001,Vente,449110,"RUE DE L\'EGLISE, SUD",20137,2A247,Porto-Vecchio,12,86,Appartement,9.279359,41.58894',
  '2024-1,2024-01-02,000001,Vente,449110,"RUE DE L\'EGLISE, SUD",20137,2A247,Porto-Vecchio,4,88.38,Appartement,9.279359,41.58894',
  // Sans coordonnée : écartée, jamais posée.
  '2024-2,2024-01-03,000001,Vente,120000,RUE SANS POINT,20137,2A247,Porto-Vecchio,1,40,Maison,,',
  '2024-3,2024-01-04,000001,Vente,99000,RUE DU PORT,20000,2A004,Ajaccio,1,55,Maison,8.7386,41.9192',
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

test('une mutation publiée devient un point, deux lots restent deux points', async () => {
  const body = gzipSync(Buffer.from(CSV, 'utf8'));
  const geojson = await LAYER.read({ fetchImpl: async () => gzipResponse(body) });
  assert.equal(geojson.features.length, 3);
  const ids = geojson.features.map((feature) => feature.properties.id);
  assert.equal(new Set(ids).size, 3);
  const [first] = geojson.features;
  assert.deepEqual(first.geometry.coordinates, [9.279359, 41.58894]);
  assert.equal(first.properties.valeur_fonciere, 449110);
  assert.equal(first.properties.surface_reelle_bati, 86);
  // Le champ entre guillemets garde sa virgule.
  assert.equal(first.properties.adresse_nom_voie, "RUE DE L'EGLISE, SUD");
  assert.equal(first.properties.nom_commune, 'Porto-Vecchio');
  assert.equal(first.properties.id, '2024-1:000001:12');
});

test('une erreur HTTP est nommée, pas remplacée par des points', async () => {
  await assert.rejects(
    () =>
      LAYER.read({
        fetchImpl: async () => ({ ok: false, status: 503, headers: { get: () => null } }),
      }),
    /HTTP 503/,
  );
});
