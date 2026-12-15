/* ATLAS — quatrième vague : urbanisme (PLU / PLUi) et plans de prévention
 * des risques naturels (PPRN, zonage et périmètre).
 *
 * Les services WFS GeoIDE, DatARA et les archives Atom n'envoient pas
 * d'en-tête CORS : dans le navigateur, chaque lecture passe par le relais
 * serveur `/api/atlas/wfs?url=…` du Worker du site (même principe que
 * `/api/catalogue/asset`). Les tests Node lisent directement.
 *
 * Aucun plafond : chaque couche parcourt toutes les pages, tous les lots et
 * toutes les entités. Les lots sont adaptatifs (un serveur qui coupe une
 * réponse est redemandé avec un lot plus petit, jamais tronqué).
 */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  if (!v2) return;
  const { parseGmlFeatures, zipEntries } = v2.helpers;

  const PAGE_WFS = 100;
  const RELAIS = '/api/atlas/wfs?url=';

  function direct() {
    return !(typeof window !== 'undefined' && window.location && /^https?:$/.test(window.location.protocol));
  }

  /** URL à appeler : directe en Node, relais du Worker dans le navigateur. */
  function viaRelais(url) {
    return direct() ? url : `${RELAIS}${encodeURIComponent(url)}`;
  }

  async function fetchTexte(url, options = {}) {
    const res = await fetch(viaRelais(url), { cache: 'no-store', ...options });
    if (!res.ok) {
      const corps = await res.text().catch(() => '');
      const err = new Error(`HTTP ${res.status}${corps ? ` ${corps.slice(0, 120).replace(/\s+/g, ' ')}` : ''}`);
      err.status = res.status;
      throw err;
    }
    return res.text();
  }

  async function fetchOctets(url, options = {}) {
    const res = await fetch(viaRelais(url), { cache: 'no-store', ...options });
    if (!res.ok) throw new Error(`HTTP ${res.status} sur ${url}`);
    return res.arrayBuffer();
  }

  async function fetchJson(url, options = {}) {
    const res = await fetch(viaRelais(url), {
      cache: 'no-store',
      headers: { accept: 'application/json' },
      ...options,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} sur ${url}`);
    return res.json();
  }

  /** Décode une charge JSON compressée gzip+base64 (listes de cartes/layers). */
  async function decodeConfig(encoded) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const clean = String(encoded || '').replace(/[^A-Za-z0-9+/=]/g, '');
    const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
    let buffer = 0;
    let bits = 0;
    let index = 0;
    for (let i = 0; i < clean.length; i += 1) {
      const ch = clean[i];
      if (ch === '=') break;
      const value = chars.indexOf(ch);
      if (value < 0) continue;
      buffer = (buffer << 6) | value;
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        out[index] = (buffer >> bits) & 255;
        index += 1;
      }
    }
    const stream = new Blob([out.subarray(0, index)])
      .stream()
      .pipeThrough(new DecompressionStream('gzip'));
    const text = await new Response(stream).text();
    return JSON.parse(text);
  }

  async function mapLimit(items, limit, work) {
    const results = new Array(items.length);
    let next = 0;
    const run = async () => {
      for (;;) {
        const index = next;
        next += 1;
        if (index >= items.length) return;
        results[index] = await work(items[index], index);
      }
    };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
    return results;
  }

  /* ---------- WFS GML 3.2, pagination adaptative sans plafond ---------- */

  function wfsUrl(endpoint, layer, count, start) {
    const url = new URL(endpoint);
    url.searchParams.set('SERVICE', 'WFS');
    url.searchParams.set('VERSION', '2.0.0');
    url.searchParams.set('REQUEST', 'GetFeature');
    url.searchParams.set('TYPENAMES', layer);
    url.searchParams.set('COUNT', String(count));
    url.searchParams.set('STARTINDEX', String(start));
    url.searchParams.set('OUTPUTFORMAT', 'application/gml+xml; version=3.2');
    url.searchParams.set('SRSNAME', 'EPSG:4326');
    return url.toString();
  }

  function nombreDe(resultat, texte) {
    const m = String(texte || '').match(/numberReturned="(\d+)"/);
    if (m) return Number(m[1]);
    return resultat.length;
  }

  /** Nombre d'entités annoncé par le serveur (RESULTTYPE=hits). */
  async function wfsTotal(endpoint, layer, options = {}) {
    try {
      const url = new URL(endpoint);
      url.searchParams.set('SERVICE', 'WFS');
      url.searchParams.set('VERSION', '2.0.0');
      url.searchParams.set('REQUEST', 'GetFeature');
      url.searchParams.set('TYPENAMES', layer);
      url.searchParams.set('RESULTTYPE', 'hits');
      url.searchParams.set('OUTPUTFORMAT', 'application/gml+xml; version=3.2');
      const brut = await fetchTexte(url.toString(), options.signal ? { signal: options.signal } : {});
      const m = String(brut || '').match(/numberMatched="(\d+)"/);
      return m ? Number(m[1]) : null;
    } catch {
      return null;
    }
  }

  /**
   * Lit un layer WFS jusqu'à la dernière entité, lot par lot. Le total annoncé
   * par le serveur (hits) borne la lecture ; une page vide ou coupée avant ce
   * total est réessayée puis relancée avec un lot plus petit, jamais comptée
   * comme une fin de couche. Aucun plafond de pages ni d'entités.
   */
  async function lireWfs(endpoint, layer, options = {}) {
    const page = options.page || PAGE_WFS;
    const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const features = [];
    let totalAttendu = null;
    let start = 0;
    let lot = page;
    let lots = 0;
    let lus = 0;
    for (;;) {
      if (totalAttendu != null && lus >= totalAttendu) break;
      let texte = null;
      let erreur = null;
      let taille = lot;
      while (taille >= 1) {
        try {
          const url = wfsUrl(endpoint, layer, taille, start);
          let brut = null;
          const maxEssais = totalAttendu != null ? 6 : 3;
          for (let essai = 0; essai < maxEssais; essai += 1) {
            brut = await fetchTexte(url, options.signal ? { signal: options.signal } : {});
            if (brut && brut.trim()) break;
            const doitRetenter =
              (totalAttendu != null && lus < totalAttendu) ||
              start > 0 ||
              essai < 2;
            if (!doitRetenter || essai >= maxEssais - 1) {
              brut = null;
              break;
            }
            await pause(500 * (essai + 1));
            brut = null;
          }
          if (!brut || !brut.trim()) {
            if (totalAttendu != null && lus < totalAttendu) {
              throw new Error(
                `page WFS vide avant la fin (${lus}/${totalAttendu}, STARTINDEX=${start})`
              );
            }
            // MapServer rend HTTP 200 avec un corps vide au-delà de la dernière
            // entité, après plusieurs essais : c'est la fin de la couche.
            texte = '';
            erreur = null;
            lot = taille;
            break;
          }
          if (!/<wfs:FeatureCollection/.test(brut)) throw new Error('réponse WFS sans FeatureCollection');
          if (/<ows:ExceptionReport/.test(brut)) throw new Error('ExceptionReport WFS');
          texte = brut;
          erreur = null;
          lot = taille;
          break;
        } catch (error) {
          erreur = error;
          texte = null;
          if (error?.status === 401 || error?.status === 403) break;
          taille = Math.floor(taille / 2);
        }
      }
      if (erreur) throw erreur;
      if (!texte) break;
      const lotFeatures = parseGmlFeatures(texte);
      const returned = nombreDe(lotFeatures, texte);
      if (!lotFeatures.length && returned === 0) {
        if (totalAttendu != null && lus < totalAttendu) {
          if (lot > 1) {
            lot = Math.max(1, Math.floor(lot / 2));
            await pause(400);
            continue;
          }
          throw new Error(
            `WFS sans entité avant la fin (${lus}/${totalAttendu}, STARTINDEX=${start})`
          );
        }
        // Une page vide alors que `next` existe encore : le serveur a coupé
        // silencieusement ; on réduit et on réessaie au même STARTINDEX.
        if (/next="[^"]+"/.test(texte) && lot > 1) {
          lot = Math.max(1, Math.floor(lot / 2));
          await pause(300);
          continue;
        }
        break;
      }
      for (const f of lotFeatures) features.push(f);
      lots += 1;
      const nPage = returned || lotFeatures.length;
      lus += nPage;
      start += nPage;
      if (totalAttendu == null && (options.hits || lus >= page)) {
        totalAttendu = await wfsTotal(endpoint, layer, options);
      }
      if (totalAttendu != null) {
        if (lus >= totalAttendu) break;
        continue;
      }
      const next = /next="[^"]+"/.test(texte);
      if (nPage < lot && !next) {
        // Un serveur peut plafonner une page (DatARA : 1 000) sans annoncer
        // `next`. Une sonde d'une entité dit s'il reste des données : si oui,
        // on garde cette entité et on continue avec le lot réellement servi.
        let sonde = null;
        for (let essai = 0; essai < 2 && !sonde; essai += 1) {
          try {
            const brut = await fetchTexte(
              wfsUrl(endpoint, layer, 1, start),
              options.signal ? { signal: options.signal } : {}
            );
            if (!brut || !/<wfs:FeatureCollection/.test(brut)) break;
            const trouve = parseGmlFeatures(brut);
            if (trouve.length) sonde = trouve;
            else break;
          } catch {
            if (essai === 1) break;
            await pause(500);
          }
        }
        if (sonde && sonde.length) {
          for (const f of sonde) features.push(f);
          lus += sonde.length;
          start += sonde.length;
          lot = Math.max(1, nPage);
          continue;
        }
        break;
      }
      // Continue tant qu'il reste des entités ou que `next` est annoncé.
    }
    return { features, lots, total: features.length, totalAttendu };
  }

  /* ---------- GeoJSON (WFS JSON GPU, Grand Lyon) ---------- */

  function pathsOf(geometry, linesOnly = false) {
    const finite = (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);
    const clean = (line) => (Array.isArray(line) ? line.filter(finite) : []);
    const keep = (line) => line.length > 1;
    if (!geometry) return [];
    switch (geometry.type) {
      case 'LineString':
        return [clean(geometry.coordinates)].filter(keep);
      case 'MultiLineString':
        return (geometry.coordinates || []).map(clean).filter(keep);
      case 'Polygon':
        return linesOnly
          ? []
          : (geometry.coordinates || []).map(clean).filter(keep);
      case 'MultiPolygon':
        return linesOnly
          ? []
          : (geometry.coordinates || []).flat().map(clean).filter(keep);
      case 'GeometryCollection':
        return (geometry.geometries || []).flatMap((g) => pathsOf(g, linesOnly));
      default:
        return [];
    }
  }

  async function lireGeoJson(url, label, options = {}) {
    const payload = await fetchJson(url);
    const features = Array.isArray(payload?.features) ? payload.features : [];
    const records = [];
    let vertices = 0;
    for (const feature of features) {
      const parts = pathsOf(feature.geometry, options.linesOnly);
      if (!parts.length) continue;
      for (const part of parts) vertices += part.length;
      const p = feature.properties || {};
      const nom =
        p.libelle || p.libelong || p.nom || p.NOM || p.LIBELLE || p.name || p.NAME || p.id || '';
      records.push({
        parts,
        label: `${nom || label}${nom ? ` · ${label}` : ''}`,
        sourceLabel: label,
        properties: p,
      });
    }
    return { records, vertices, features: features.length };
  }

  /* ---------- Shapefile dans une archive Atom (SHP + DBF + PRJ) ---------- */

  const L93 = {
    n: 0.725607765,
    c: 11754255.426096,
    xs: 700000,
    ys: 12655612.0499,
    e: 0.0818191910435,
    l0: (3 * Math.PI) / 180,
  };

  /** Lambert-93 (RGF93) → WGS 84 longitude/latitude. */
  function lambert93VersWgs84(x, y) {
    const { n, c, xs, ys, e, l0 } = L93;
    const dx = x - xs;
    const dy = y - ys;
    const r = Math.hypot(dx, dy);
    if (!Number.isFinite(r) || r === 0) return null;
    const gamma = Math.atan(-dx / dy);
    const lambda = l0 + gamma / n;
    const l = -Math.log(r / c) / n;
    let phi = 2 * Math.atan(Math.exp(l)) - Math.PI / 2;
    for (let i = 0; i < 15; i += 1) {
      phi =
        2 *
          Math.atan(
            Math.pow((1 + e * Math.sin(phi)) / (1 - e * Math.sin(phi)), e / 2) * Math.exp(l),
          ) -
        Math.PI / 2;
    }
    const lon = (lambda * 180) / Math.PI;
    const lat = (phi * 180) / Math.PI;
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
    return [lon, lat];
  }

  /** Lit un shapefile (polygones ou lignes) et rend ses parties complètes. */
  function lireShp(bytes, versWgs84) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes.byteLength < 100) return [];
    const fin = Math.min(dv.getInt32(24, false) * 2, bytes.byteLength);
    let pos = 100;
    const records = [];
    while (pos + 8 <= fin) {
      const taille = dv.getInt32(pos + 4, false) * 2;
      const debut = pos + 8;
      if (debut + taille > bytes.byteLength || taille < 4) break;
      const type = dv.getInt32(debut, true);
      if (type === 1) {
        const x = dv.getFloat64(debut + 4, true);
        const y = dv.getFloat64(debut + 12, true);
        const p = versWgs84 ? lambert93VersWgs84(x, y) : [x, y];
        if (p) records.push({ kind: 'points', parts: [[p]] });
      } else if ([3, 5, 13, 15, 18, 23, 25].includes(type)) {
        const numParts = dv.getInt32(debut + 36, true);
        const numPoints = dv.getInt32(debut + 40, true);
        const partsIndex = [];
        let offset = debut + 44;
        for (let i = 0; i < numParts; i += 1) {
          partsIndex.push(dv.getInt32(offset, true));
          offset += 4;
        }
        const pts = new Array(numPoints);
        for (let i = 0; i < numPoints; i += 1) {
          const x = dv.getFloat64(offset + i * 16, true);
          const y = dv.getFloat64(offset + i * 16 + 8, true);
          const p = versWgs84 ? lambert93VersWgs84(x, y) : [x, y];
          pts[i] = p && Math.abs(p[1]) <= 90 && Math.abs(p[0]) <= 180 ? p : null;
        }
        const parts = [];
        for (let i = 0; i < partsIndex.length; i += 1) {
          const a = partsIndex[i];
          const b = i + 1 < partsIndex.length ? partsIndex[i + 1] : numPoints;
          const slice = pts.slice(a, b).filter(Boolean);
          if (slice.length > 1) parts.push(slice);
        }
        const kind = [5, 15, 25].includes(type) ? 'polygons' : 'lines';
        if (parts.length) records.push({ kind, parts });
      }
      pos = debut + taille;
    }
    return records;
  }

  async function lireAtomShp(url, label) {
    const buffer = await fetchOctets(url);
    const entries = await zipEntries(buffer, (name) => /\.(shp|prj)$/i.test(name));
    let shpName = '';
    let prj = '';
    const shp = new Map();
    for (const [name, bytes] of entries.entries()) {
      if (/\.shp$/i.test(name)) {
        shpName = name;
        shp.set(name, bytes);
      } else if (/\.prj$/i.test(name)) {
        prj = new TextDecoder('utf-8').decode(bytes);
      }
    }
    if (!shpName) throw new Error('archive Atom sans fichier .shp');
    const bytes = shp.get(shpName);
    const l93 = /Lambert.?93|RGF.?1993.?Lambert/i.test(prj) || /Lambert.?93/i.test(prj);
    const records = [];
    let vertices = 0;
    let polygons = 0;
    const parsed = lireShp(bytes, l93);
    for (let i = 0; i < parsed.length; i += 1) {
      const item = parsed[i];
      for (const part of item.parts) vertices += part.length;
      if (item.kind === 'polygons') polygons += item.parts.length;
      records.push({
        parts: item.parts,
        label: `${label} · entité ${i + 1}`,
        sourceLabel: label,
      });
    }
    return { records, vertices, polygons, projection: l93 ? 'RGF93 / Lambert-93 → WGS 84' : 'WGS 84 publiée' };
  }

  window.ATLAS_OPEN_BASES_V4 = {
    helpers: {
      decodeConfig,
      mapLimit,
      lireWfs,
      lireGeoJson,
      lireAtomShp,
      pathsOf,
      lambert93VersWgs84,
      lireShp,
      fetchTexte,
      fetchOctets,
      fetchJson,
    },
  };
})();
