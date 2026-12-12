/**
 * Les lectures HTTP des couches françaises.
 *
 * Une seule version du geste : un délai, un en-tête, un plafond d'octets, et
 * la décompression gzip quand la source publie un fichier `.gz`. Une source en
 * échec lève une erreur nommée ; aucun module ne la remplace par des données
 * inventées.
 */

const USER_AGENT = 'Sextant pipeline atlas France';
const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_MAX_BYTES = 24 * 1024 * 1024;

async function request(url, { fetchImpl, maxBytes, timeoutMs, accept }) {
  const response = await fetchImpl(String(url), {
    redirect: 'follow',
    headers: { Accept: accept, 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(Math.max(1000, Number(timeoutMs) || DEFAULT_TIMEOUT_MS)),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} sur ${String(url).slice(0, 120)}`);
  const declared = Number(response.headers?.get?.('content-length'));
  const cap = Math.max(1024, Number(maxBytes) || DEFAULT_MAX_BYTES);
  if (Number.isFinite(declared) && declared > cap)
    throw new Error(
      `réponse de ${Math.round(declared / 1024 / 1024)} Mo (plafond ${Math.round(cap / 1024 / 1024)} Mo)`,
    );
  return { response, cap };
}

/** Un corps JSON complet, jamais tronqué en silence. */
export async function fetchJson(url, options = {}) {
  const { response, cap } = await request(url, {
    ...options,
    accept: 'application/json',
  });
  const body = await response.text();
  if (body.length > cap) throw new Error('réponse JSON au-delà du plafond');
  try {
    return JSON.parse(body);
  } catch {
    throw new Error('réponse non JSON');
  }
}

/** Le corps brut, en octets, pour un fichier compressé ou un protobuf. */
export async function fetchBytes(url, options = {}) {
  const { response, cap } = await request(url, {
    ...options,
    accept: '*/*',
  });
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > cap) throw new Error('fichier au-delà du plafond');
  return buffer;
}

/**
 * Le texte d'un fichier, gzip ou non. L'en-tête `1f 8b` décide, pas
 * l'extension : une source qui sert du CSV brut sous un nom `.gz` reste
 * lisible.
 */
export async function fetchTextMaybeGzip(url, options = {}) {
  const buffer = await fetchBytes(url, options);
  if (buffer.length > 2 && buffer[0] === 0x1f && buffer[1] === 0x8b) {
    const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).text();
  }
  return buffer.toString('utf8');
}

/**
 * Le centre publié des communes (API géographique officielle). Il sert à poser
 * sur la carte une source qui ne publie aucune coordonnée : le point est alors
 * le centre de la commune, et la fiche le dit.
 */
export async function communeCentres(codes, { fetchImpl = globalThis.fetch } = {}) {
  const wanted = [...new Set((codes || []).map((code) => String(code).trim()).filter(Boolean))];
  const centres = new Map();
  for (const code of wanted) {
    const url = `https://geo.api.gouv.fr/communes/${encodeURIComponent(code)}?fields=nom,code,centre,codeDepartement,codeRegion`;
    const body = await fetchJson(url, { fetchImpl });
    const lon = Number(body?.centre?.coordinates?.[0]);
    const lat = Number(body?.centre?.coordinates?.[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    centres.set(code, { lat, lon, nom: body?.nom || null });
  }
  return centres;
}
