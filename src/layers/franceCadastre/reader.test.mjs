/* Le lecteur lit les morceaux depuis une URL de Release GitHub.
 *
 * Les morceaux ne sont plus dans le dépôt : ce test fabrique de petits
 * morceaux en mémoire, les sert à une URL `releases/download/...`, et prouve :
 *   - le compte dessiné est le compte de l'index,
 *   - le réseau n'est appelé que pour les départements visibles,
 *   - un morceau manquant est une erreur nommée, jamais un dessin partiel,
 *   - un `sha256` différent est refusé.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  CADASTRE_RELAY,
  CadastrePartError,
  createCadastreReader,
  departmentsInView,
  drawParcels,
  readDepartment,
  relayFetch,
  sha256Hex,
} from './reader.js';
import { releaseUrl } from '../../../server/standalone/cadastreAssets.js';

const RELEASE =
  'https://github.com/Jazzyrux/sextant/releases/download/cadastre-2026-12-lot-01';

/** Une parcelle carrée de 0,01°, pour un morceau de test. */
function parcelle(index) {
  const x = 2.3 + index * 0.02;
  return {
    i: `75056-A-${index}`,
    p: [[[x, 48.8], [x + 0.01, 48.8], [x + 0.01, 48.81], [x, 48.8]]],
  };
}

/** Un morceau publié : `{dept, objects, features}`, encodé et empreinté. */
async function morceau(code, nombre) {
  const features = Array.from({ length: nombre }, (_, i) => parcelle(i));
  const buffer = Buffer.from(
    JSON.stringify({ dept: code, objects: nombre, features }),
  );
  return {
    file: `${code}.part-01.json`,
    objects: nombre,
    bytes: buffer.byteLength,
    sha256: await sha256Hex(buffer),
    url: `${RELEASE}/${code}.part-01.json`,
    buffer,
  };
}

function indexDe(code, parts, { parcelles = parts.reduce((s, p) => s + p.objects, 0), bbox = [2.29, 48.79, 2.5, 48.9] } = {}) {
  return {
    ok: true,
    id: 'france-cadastre',
    count: parcelles,
    departments: [{ code, parcelles, parts, bbox }],
    mailles: {},
  };
}

/** Le réseau : seule l'URL exacte du morceau répond. */
function servir(parts, { skip = null, corrupt = null } = {}) {
  const asked = [];
  const fetchImpl = async (url) => {
    asked.push(String(url));
    if (String(url).endsWith('index.json')) {
      return { ok: true, status: 200, json: async () => index };
    }
    const part = parts.find((p) => p.url === String(url));
    if (!part || part.file === skip)
      return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
    let buffer = part.buffer;
    if (part.file === corrupt) {
      buffer = Buffer.from(buffer);
      buffer[Math.floor(buffer.length / 2)] ^= 0xff;
    }
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () =>
        buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength),
    };
  };
  return { fetchImpl, asked };
}

let index;

test('le navigateur passe par le relais du site, et vérifie le sha256 des octets reçus', async () => {
  const part = await morceau('75', 2);
  index = indexDe('75', [{ ...part, buffer: undefined }]);
  const asked = [];
  const fetchImpl = relayFetch(CADASTRE_RELAY, async (url, init) => {
    asked.push(String(url));
    return servir([part]).fetchImpl(part.url, init);
  });

  const department = await readDepartment(index, '75', { fetchImpl });
  assert.equal(department.features.length, 2);
  assert.equal(
    asked[0],
    `${CADASTRE_RELAY}${encodeURIComponent(part.url)}`,
    'le navigateur ne demande pas l’asset GitHub en direct (sans CORS)',
  );
  assert.equal(asked.length, 1);
  assert.ok(releaseUrl(part.url), 'le serveur accepte cette URL de Release');
  assert.equal(
    releaseUrl('https://exemple.test/Jazzyrux/sextant/releases/download/x/75.part-01.json'),
    null,
    'une autre origine n’est jamais relayée',
  );
  assert.equal(
    releaseUrl('https://github.com/Jazzyrux/sextant/releases/download/x/../.env'),
    null,
    'un chemin hors morceau est refusé',
  );
  assert.equal(
    await relayFetch(CADASTRE_RELAY, async (url) => url)('/data/layers/france-cadastre/index.json'),
    '/data/layers/france-cadastre/index.json',
    'une adresse locale n’est pas relayée',
  );
});

test('le lecteur charge un morceau à son URL de Release et dessine le compte de l’index', async () => {
  const part = await morceau('75', 3);
  index = indexDe('75', [{ ...part, buffer: undefined }]);
  const { fetchImpl, asked } = servir([part]);

  const department = await readDepartment(index, '75', { fetchImpl });
  assert.equal(department.parcelles, 3);
  assert.equal(department.features.length, 3);
  assert.deepEqual(asked, [part.url], 'le réseau reçoit l’URL de Release, pas un chemin local');
  assert.match(asked[0], /^https:\/\/github\.com\/Jazzyrux\/sextant\/releases\/download\//);

  let drawn = 0;
  const compte = drawParcels(department.features, () => {
    drawn += 1;
    return true;
  });
  assert.equal(compte, 3, 'parcelles dessinées = compte de l’index');
  assert.equal(drawn, 3, 'aucune parcelle sautée');
});

test('aucune URL de Release n’est demandée pour un département hors de la vue', async () => {
  const paris = await morceau('75', 2);
  const guyane = await morceau('973', 1);
  index = indexDe('75', [{ ...paris, buffer: undefined }]);
  index.departments.push({
    code: '973',
    parcelles: 1,
    bbox: [-53.5, 3.5, -52.5, 4.5],
    parts: [{ ...guyane, buffer: undefined }],
  });
  assert.deepEqual(departmentsInView(index, [2.32, 48.86, 2.34, 48.88]), ['75']);

  const { fetchImpl, asked } = servir([paris, guyane]);
  const reader = createCadastreReader({
    fetchImpl,
    indexUrl: '/data/layers/france-cadastre/index.json',
  });
  const view = await reader.loadView([2.32, 48.86, 2.34, 48.88]);
  assert.deepEqual(view.fetched, ['75'], 'seul le département visible est demandé');
  assert.ok(
    asked.filter((url) => !url.endsWith('index.json')).every((url) => url.includes('/75.')),
    'aucune URL du 973',
  );
  assert.equal(view.parcelles, 2);
});

test('un morceau manquant en Release est une erreur nommée, jamais un dessin partiel', async () => {
  const part = await morceau('75', 2);
  const autre = { ...(await morceau('75', 2)), file: '75.part-02.json' };
  autre.url = `${RELEASE}/75.part-02.json`;
  index = indexDe('75', [{ ...part, buffer: undefined }, { ...autre, buffer: undefined }]);
  const { fetchImpl } = servir([part, autre], { skip: '75.part-02.json' });
  await assert.rejects(
    () => readDepartment(index, '75', { fetchImpl }),
    (error) =>
      error instanceof CadastrePartError &&
      error.file === '75.part-02.json' &&
      /manquant/.test(error.message),
    'le morceau manquant est nommé',
  );
});

test('un morceau de Release dont le sha256 diffère est refusé', async () => {
  const part = await morceau('75', 2);
  index = indexDe('75', [{ ...part, buffer: undefined }]);
  const { fetchImpl } = servir([part], { corrupt: part.file });
  await assert.rejects(
    () => readDepartment(index, '75', { fetchImpl }),
    (error) =>
      error instanceof CadastrePartError &&
      error.file === part.file &&
      /sha256/.test(error.message),
    'l’empreinte fausse est nommée',
  );
});
