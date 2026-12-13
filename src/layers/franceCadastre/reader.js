/**
 * Le lecteur à la demande du cadastre français.
 *
 * `index.json` nomme chaque département publié, son compte de parcelles et ses
 * morceaux (`<DEPT>.part-NN.json`, octets, `sha256`). Quand la carte se
 * déplace, le lecteur :
 *   1. repère les départements dont la bbox coupe la vue ;
 *   2. va chercher leurs morceaux au réseau, et seulement les leurs ;
 *   3. vérifie les octets et le `sha256` de chaque morceau ;
 *   4. rend la géométrie entière de ces parcelles.
 *
 * Un morceau absent, tronqué ou d'une autre empreinte lève une erreur nommée
 * (`CadastrePartError`) : la carte ne dessine jamais un département partiel en
 * silence. Le compte rendu est le compte de l'index, jamais un compte observé.
 */

/** Le nom d'un département absent de l'index, ou d'un morceau qui manque. */
export class CadastrePartError extends Error {
  constructor(file, reason) {
    super(`Cadastre : ${reason} (${file})`);
    this.name = 'CadastrePartError';
    this.file = file;
  }
}

/** Les 102 départements publiés, dans l'ordre du manifeste. */
export const CADASTRE_INDEX = 'data/layers/france-cadastre/index.json';

const encodeHex = (buffer) =>
  [...new Uint8Array(buffer)]
    .map((octet) => octet.toString(16).padStart(2, '0'))
    .join('');

/** Le `sha256` d'un morceau, en hexadécimal. La source est `crypto.subtle`. */
export async function sha256Hex(bytes) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('Cadastre : crypto.subtle est requis pour vérifier un morceau');
  return encodeHex(await subtle.digest('SHA-256', bytes));
}

/** Le relais même-origine des morceaux (voir `server/standalone/cadastreAssets.js`). */
export const CADASTRE_RELAY = '/api/cadastre/asset?url=';

/**
 * Un `fetchImpl` qui passe une URL de Release GitHub par le relais du site.
 *
 * GitHub sert les assets de Release sans en-tête CORS : dans le navigateur, la
 * lecture directe est refusée. Le relais lit la même URL côté serveur, et la
 * vérification `sha256` porte sur les octets ainsi reçus. Une URL quelconque
 * n'est jamais relayée : le serveur refuse tout ce qui n'est pas une Release
 * de ce dépôt.
 */
export function relayFetch(
  base = CADASTRE_RELAY,
  fetcher = (...args) => fetch(...args),
) {
  return (url, init) => {
    const cible = String(url);
    const adresse = /^https:\/\/github\.com\//i.test(cible)
      ? `${base}${encodeURIComponent(cible)}`
      : cible;
    return fetcher(adresse, init);
  };
}

/**
 * L'adresse d'un morceau. Une URL absolue (Release GitHub) est gardée telle
 * quelle ; un simple nom de fichier se résout sous `base`.
 */
export function partUrl(base, file) {
  const nom = String(file || '');
  if (/^https?:\/\//i.test(nom)) return nom;
  const root = String(base || '').replace(/\/+$/, '');
  return `${root}/${encodeURIComponent(nom)}`;
}

/** La bbox d'un département : celle de l'index, sinon celle de ses mailles. */
export function departmentBounds(index, code) {
  const entry = (index?.departments || []).find((item) => item.code === code);
  if (!entry) return null;
  if (Array.isArray(entry.bbox) && entry.bbox.length === 4) return entry.bbox;
  const cells = index?.mailles?.[code] || [];
  if (!cells.length) return null;
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const [lon, lat] of cells) {
    if (lon < west) west = lon;
    if (lon > east) east = lon;
    if (lat < south) south = lat;
    if (lat > north) north = lat;
  }
  return [west, south, east, north];
}

/**
 * Les départements visibles : leur bbox coupe `bbox`, avec une marge en degrés.
 * Aucun département hors vue n'est nommé, donc aucun n'est demandé.
 */
export function departmentsInView(index, bbox, { padding = 0 } = {}) {
  if (!Array.isArray(bbox) || bbox.length !== 4) return [];
  const [west, south, east, north] = bbox.map(Number);
  if (![west, south, east, north].every(Number.isFinite)) return [];
  const visible = [];
  for (const entry of index?.departments || []) {
    const bounds = departmentBounds(index, entry.code);
    if (!bounds) continue;
    if (
      bounds[2] >= west - padding &&
      bounds[0] <= east + padding &&
      bounds[3] >= south - padding &&
      bounds[1] <= north + padding
    )
      visible.push(entry.code);
  }
  return visible;
}

/** Un morceau publié : `{dept, objects, features:[{i, p:{rings}}]}`. */
function parsePart(buffer, part) {
  let body;
  try {
    body = JSON.parse(new TextDecoder().decode(buffer));
  } catch {
    throw new CadastrePartError(part.file, 'morceau illisible');
  }
  if (!Array.isArray(body?.features))
    throw new CadastrePartError(part.file, 'morceau sans géométrie');
  if (body.features.length !== Number(part.objects))
    throw new CadastrePartError(
      part.file,
      `morceau incomplet : ${body.features.length} objets sur ${part.objects}`,
    );
  return body.features;
}

/**
 * Lit un département publié, en entier, morceau par morceau.
 *
 * @param {object} index le manifeste publié
 * @param {string} code le département, par exemple `75` ou `2A`
 * @param {{fetchImpl?: Function, base?: string, digest?: Function}} [options]
 * @returns {Promise<{code: string, parcelles: number, features: Array, bytes: number, parts: number}>}
 */
export async function readDepartment(
  index,
  code,
  {
    fetchImpl = (...args) => fetch(...args),
    base = '/data/layers/france-cadastre',
    digest = sha256Hex,
  } = {},
) {
  const entry = (index?.departments || []).find((item) => item.code === code);
  if (!entry) throw new CadastrePartError(String(code), 'département absent de l’index');
  const features = [];
  let bytes = 0;
  for (const part of entry.parts || []) {
    // L'index publié porte `url` (Release) ; `file` reste le nom lisible des
    // erreurs. Sans `url`, le morceau se lit sous `base`.
    const response = await fetchImpl(part.url || partUrl(base, part.file), {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    }).catch(() => null);
    if (!response?.ok) throw new CadastrePartError(part.file, 'morceau manquant');
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength !== Number(part.bytes))
      throw new CadastrePartError(
        part.file,
        `morceau tronqué : ${buffer.byteLength} o sur ${part.bytes}`,
      );
    const empreinte = await digest(buffer);
    if (empreinte !== part.sha256)
      throw new CadastrePartError(part.file, 'sha256 différent de l’index');
    features.push(...parsePart(buffer, part));
    bytes += buffer.byteLength;
  }
  const compte = Number(entry.parcelles);
  if (features.length !== compte)
    throw new CadastrePartError(
      String(code),
      `département incomplet : ${features.length} parcelles sur ${compte}`,
    );
  return {
    code,
    parcelles: compte,
    features,
    bytes,
    parts: (entry.parts || []).length,
  };
}

/**
 * Le lecteur d'écran : il garde l'index et les départements déjà lus, et ne
 * demande au réseau que les départements qui viennent d'entrer dans la vue.
 *
 * @param {{
 *   indexUrl?: string,
 *   base?: string,
 *   fetchImpl?: Function,
 *   digest?: Function,
 *   onDepartment?: (department: object) => void,
 * }} [options]
 */
export function createCadastreReader({
  indexUrl = `/${CADASTRE_INDEX}`,
  base = '/data/layers/france-cadastre',
  fetchImpl = (...args) => fetch(...args),
  digest = sha256Hex,
  onDepartment = null,
} = {}) {
  let index = null;
  let reading = null;
  const loaded = new Map();

  async function loadIndex() {
    if (index) return index;
    if (reading) return reading;
    reading = (async () => {
      const response = await fetchImpl(indexUrl, {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      if (!response?.ok) throw new Error(`Cadastre : index HTTP ${response?.status ?? '?'}`);
      const body = await response.json();
      if (!Array.isArray(body?.departments))
        throw new Error('Cadastre : index sans départements');
      index = body;
      return index;
    })();
    try {
      return await reading;
    } finally {
      reading = null;
    }
  }

  /**
   * Lit les départements visibles et rend la géométrie de leurs parcelles.
   * `fetched` nomme les départements réellement demandés au réseau : il est
   * vide quand la vue ne change pas.
   */
  async function loadView(bbox) {
    const manifest = await loadIndex();
    const codes = departmentsInView(manifest, bbox);
    const fetched = [];
    const departments = [];
    for (const code of codes) {
      let department = loaded.get(code);
      if (!department) {
        department = await readDepartment(manifest, code, { fetchImpl, base, digest });
        loaded.set(code, department);
        fetched.push(code);
        if (typeof onDepartment === 'function') onDepartment(department);
      }
      departments.push(department);
    }
    return {
      codes,
      fetched,
      departments,
      parcelles: departments.reduce((somme, item) => somme + item.parcelles, 0),
      features: departments.reduce((somme, item) => somme + item.features.length, 0),
      bytes: departments.reduce((somme, item) => somme + item.bytes, 0),
    };
  }

  return {
    loadIndex,
    loadView,
    get index() {
      return index;
    },
    get loadedCodes() {
      return [...loaded.keys()];
    },
    /** Ce que l'écran peut afficher : les départements lus, jamais un partiel. */
    stats() {
      const departments = [...loaded.values()];
      return {
        departments: departments.length,
        parcelles: departments.reduce((somme, item) => somme + item.parcelles, 0),
        bytes: departments.reduce((somme, item) => somme + item.bytes, 0),
        codes: departments.map((item) => item.code).sort(),
      };
    },
  };
}

/**
 * Dessine les parcelles par leur anneau extérieur, avec l'ajout fourni.
 *
 * C'est le seul chemin de dessin de la couche : ce que cette fonction compte
 * est exactement ce que la carte pose. Une parcelle sans anneau valide lève :
 * elle ne peut pas venir d'un morceau vérifié, donc c'est un défaut, pas un
 * objet à sauter en silence.
 */
export function drawParcels(features, add) {
  let drawn = 0;
  for (const feature of features) {
    const rings = (Array.isArray(feature?.p) ? feature.p : [])
      .filter((ring) => Array.isArray(ring) && ring.length >= 3)
      .map((ring) => {
        const flat = [];
        for (const [lon, lat] of ring) flat.push(Number(lon), Number(lat));
        return flat;
      });
    if (!rings.length)
      throw new CadastrePartError(String(feature?.i ?? '?'), 'parcelle sans anneau');
    if (add(feature, rings) !== false) drawn += 1;
  }
  return drawn;
}
