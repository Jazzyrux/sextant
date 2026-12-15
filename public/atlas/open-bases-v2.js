/* ATLAS — deuxième vague de bases ouvertes, lues en entier et ajoutées à
 * `window.ATLAS_OPEN_BASES` sans toucher au catalogue local ni aux couches
 * existantes. Chaque famille est un fichier séparé, chargé avant
 * DOMContentLoaded par `layers-search.js`, qui enregistre sa fiche et son
 * lecteur ici. Les lecteurs ne plafonnent rien : ils parcourent la source
 * jusqu'à la dernière ligne, page ou entité annoncée.
 */
(function () {
  'use strict';

  const root = window.ATLAS_OPEN_BASES || {
    catalog: () => [],
    has: () => false,
    read: async (id) => {
      throw new Error(`Base inconnue : ${id}`);
    },
    ids: () => [],
    color: () => null,
  };

  const bases = [];
  const byId = new Map();

  function publish() {
    window.ATLAS_OPEN_BASES = {
      catalog: () => [
        ...(root.catalog ? root.catalog() : []),
        ...bases.map((base) => ({
          id: base.id,
          label: base.label,
          unit: base.unit,
          count: base.count,
          bytes: base.bytes,
          readAt: base.readAt,
          source: base.source,
          license: base.license,
        })),
      ],
      has: (id) => byId.has(id) || (root.has ? root.has(id) : false),
      read: async (id) => {
        const base = byId.get(id);
        if (!base) {
          if (root.read) return root.read(id);
          throw new Error(`Base inconnue : ${id}`);
        }
        const snapshot = await base.read();
        return {
          ...snapshot,
          desc: {
            id: base.id,
            label: base.label,
            unit: base.unit,
            source: base.source,
            license: base.license,
            readAt: base.readAt,
            bytes: base.bytes,
            sourceUrl: base.sourceUrl,
            method: base.method,
          },
        };
      },
      ids: () => [...(root.ids ? root.ids() : []), ...bases.map((base) => base.id)],
      streamInfo: (id) => {
        const base = byId.get(id);
        return base && typeof base.stream === 'function'
          ? { kind: base.streamKind || 'polygons', total: base.count || 0 }
          : null;
      },
      stream: (id, handlers) => {
        const base = byId.get(id);
        return base && typeof base.stream === 'function' ? base.stream(handlers) : null;
      },
      color: (id) => (byId.has(id) ? byId.get(id).color || null : root.color ? root.color(id) : null),
    };
  }

  function register(base) {
    if (!base || !base.id || byId.has(base.id)) return;
    bases.push(base);
    byId.set(base.id, base);
    publish();
  }

  /* ---------- outils de lecture, partagés par les six familles ---------- */

  function decodeXml(text) {
    return String(text || '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
      .replace(/&#([0-9]+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
      .replace(/&amp;/g, '&');
  }

  function stripTags(block) {
    return decodeXml(String(block || '').replace(/<[^>]+>/g, ''));
  }

  async function readJson(url, options = {}) {
    const res = await fetch(url, {
      cache: 'no-cache',
      headers: { accept: 'application/json' },
      ...options,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} sur ${url}`);
    return res.json();
  }

  async function readText(url, options = {}) {
    const res = await fetch(url, { cache: 'no-cache', ...options });
    if (!res.ok) throw new Error(`HTTP ${res.status} sur ${url}`);
    return res.text();
  }

  async function readBytes(url, options = {}) {
    const res = await fetch(url, { cache: 'no-cache', ...options });
    if (!res.ok) throw new Error(`HTTP ${res.status} sur ${url}`);
    return res.arrayBuffer();
  }

  /** Une ligne CSV (guillemets, séparateur) ; signale une citation non fermée. */
  function parseCsvLine(line, delimiter) {
    if (!line.includes('"')) {
      return { row: line.split(delimiter), incomplete: false };
    }
    const row = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const c = line[i];
      if (quoted) {
        if (c === '"') {
          if (line[i + 1] === '"') {
            cell += '"';
            i += 1;
          } else quoted = false;
        } else cell += c;
      } else if (c === '"') quoted = true;
      else if (c === delimiter) {
        row.push(cell);
        cell = '';
      } else cell += c;
    }
    if (quoted) return { row: null, incomplete: true };
    row.push(cell);
    return { row, incomplete: false };
  }

  /**
   * Lit un CSV en continu, sans tout charger en mémoire. Les champs entre
   * guillemets qui contiennent un saut de ligne sont recollés. `onRow` reçoit
   * chaque ligne complète, en-tête compris.
   */
  async function streamCsv(url, delimiter, onRow, options = {}) {
    const res = await fetch(url, { cache: 'no-cache', ...options });
    if (!res.ok) throw new Error(`HTTP ${res.status} sur ${url}`);
    const reader = res.body.getReader();
    const decoder = new TextDecoder(options.encoding || 'utf-8');
    let carry = '';
    let record = '';
    let total = 0;

    const consume = (raw) => {
      const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
      record = record ? `${record}\n${line}` : line;
      const parsed = parseCsvLine(record, delimiter);
      if (parsed.incomplete) return;
      record = '';
      if (parsed.row.length === 1 && parsed.row[0] === '') return;
      onRow(parsed.row, total);
      total += 1;
    };

    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = decoder.decode(value, { stream: true });
      carry += chunk;
      const pieces = carry.split('\n');
      carry = pieces.pop() || '';
      for (const piece of pieces) consume(piece);
    }
    carry += decoder.decode();
    if (carry.trim() !== '') consume(carry);
    if (record.trim() !== '') {
      const parsed = parseCsvLine(record, delimiter);
      if (parsed.row && !(parsed.row.length === 1 && parsed.row[0] === '')) {
        onRow(parsed.row, total);
        total += 1;
      }
    }
    return total;
  }

  /* ---------- XLSX minimal : décompression ZIP + feuille XML ---------- */

  async function inflateRaw(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  /**
   * Extrait les entrées voulues d'une archive ZIP. Le lecteur d'archive
   * central suffit pour les XLSX et les ZIP Géorisques ; aucune bibliothèque
   * externe n'est chargée.
   */
  async function zipEntries(buffer, wanted) {
    const view = new DataView(buffer);
    const bytes = new Uint8Array(buffer);
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i -= 1) {
      if (view.getUint32(i, true) === 0x06054b50) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) throw new Error('Archive ZIP illisible (répertoire central absent)');
    const entryCount = view.getUint16(eocd + 10, true);
    let offset = view.getUint32(eocd + 16, true);
    const result = new Map();
    const decoder = new TextDecoder('utf-8');
    for (let n = 0; n < entryCount; n += 1) {
      if (view.getUint32(offset, true) !== 0x02014b50) break;
      const method = view.getUint16(offset + 10, true);
      const compressedSize = view.getUint32(offset + 20, true);
      const nameLength = view.getUint16(offset + 28, true);
      const extraLength = view.getUint16(offset + 30, true);
      const commentLength = view.getUint16(offset + 32, true);
      const localOffset = view.getUint32(offset + 42, true);
      const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
      offset += 46 + nameLength + extraLength + commentLength;
      if (name.endsWith('/') || (wanted && !wanted(name))) continue;
      if (view.getUint32(localOffset, true) !== 0x04034b50) continue;
      const localNameLength = view.getUint16(localOffset + 26, true);
      const localExtraLength = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + localNameLength + localExtraLength;
      const body = bytes.subarray(dataStart, dataStart + compressedSize);
      const data = method === 0 ? body : method === 8 ? await inflateRaw(body) : null;
      if (data) result.set(name, data);
    }
    return result;
  }

  function columnIndex(ref) {
    const letters = String(ref || '').replace(/[^A-Z]/g, '');
    let value = 0;
    for (const letter of letters) value = value * 26 + (letter.charCodeAt(0) - 64);
    return value - 1;
  }

  /** Lignes d'un classeur XLSX : tableau par ligne, indexé par colonne (A=0). */
  async function readXlsxRows(url) {
    const entries = await zipEntries(await readBytes(url), (name) =>
      name === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet1\.xml$/.test(name),
    );
    const decoder = new TextDecoder('utf-8');
    const sharedBytes = entries.get('xl/sharedStrings.xml');
    const sheetBytes = entries.get('xl/worksheets/sheet1.xml');
    if (!sheetBytes) throw new Error('Feuille XLSX sheet1 absente');
    const shared = [];
    if (sharedBytes) {
      const sharedXml = decoder.decode(sharedBytes);
      for (const match of sharedXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
        let text = '';
        for (const part of match[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) text += decodeXml(part[1]);
        shared.push(text);
      }
    }
    const sheetXml = decoder.decode(sheetBytes);
    const rows = [];
    for (const rowMatch of sheetXml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const row = [];
      for (const cell of rowMatch[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = cell[1] || '';
        const body = cell[2] || '';
        const ref = (attrs.match(/\br="([^"]+)"/) || [])[1] || '';
        const type = (attrs.match(/\bt="([^"]+)"/) || [])[1] || '';
        const index = columnIndex(ref);
        let value = '';
        if (type === 'inlineStr') {
          for (const part of body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) value += decodeXml(part[1]);
        } else {
          const v = body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
          if (v) value = type === 's' ? shared[Number(v[1])] ?? '' : decodeXml(v[1]);
        }
        if (index >= 0) row[index] = value;
      }
      rows.push(row);
    }
    return rows;
  }

  /* ---------- GML WFS : entités, propriétés, polygones entiers ---------- */

  /**
   * Lit des membres GML 3.2 (WFS 2.0 Géorisques / GeoIDE). Chaque polygone
   * garde tous ses anneaux et tous ses sommets, dans l'ordre de la source.
   * Les coordonnées sont ramenées en [longitude, latitude] WGS 84 : les
   * services interrogés sont appelés avec SRSNAME=EPSG:4326, qui rend l'axe
   * latitude-longitude (urn:ogc:def:crs:EPSG::4326) ; on inverse donc l'axe.
   */
  function parseGmlFeatures(xml) {
    const features = [];
    const swap = !/srsName="(?:[^"]*CRS:84|[^"]*EPSG:[^"]*long[^"]*)"/i.test(xml);
    for (const match of String(xml || '').matchAll(/<wfs:member\b[^>]*>([\s\S]*?)<\/wfs:member>/g)) {
      const block = match[1];
      const open = block.match(/<([A-Za-z0-9_]+):([A-Za-z0-9_]+)\b([^>]*)>/);
      const typeLocal = open ? open[2] : '';
      const gmlId = (open && (open[3].match(/\bgml:id="([^"]+)"/) || [])[1]) || '';
      const properties = {};
      for (const prop of block.matchAll(/<([A-Za-z0-9_]+):([A-Za-z0-9_]+)\b[^>]*>([^<]*)<\/\1:\2>/g)) {
        const prefix = prop[1];
        const name = prop[2];
        if (prefix === 'gml' || prefix === 'wfs' || /^boundedBy$|Geometry$/.test(name)) continue;
        properties[name] = decodeXml(prop[3].trim());
      }
      const polygons = [];
      for (const polygon of block.matchAll(/<gml:Polygon\b([^>]*)>([\s\S]*?)<\/gml:Polygon>/g)) {
        const rings = [];
        for (const ring of polygon[2].matchAll(/<gml:LinearRing\b[^>]*>([\s\S]*?)<\/gml:LinearRing>/g)) {
          const ringBody = ring[1];
          let coords = [];
          const posList = ringBody.match(/<gml:posList\b([^>]*)>([\s\S]*?)<\/gml:posList>/);
          if (posList) {
            const dimMatch = (posList[1].match(/srsDimension="(\d+)"/) || [])[1];
            const dim = Number(dimMatch) || 2;
            const nums = posList[2].trim().split(/\s+/).map(Number);
            for (let i = 0; i + 1 < nums.length; i += dim) {
              const a = nums[i];
              const b = nums[i + 1];
              if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
              const lon = swap ? b : a;
              const lat = swap ? a : b;
              if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) coords.push([lon, lat]);
            }
          } else {
            for (const pos of ringBody.matchAll(/<gml:pos\b[^>]*>([\s\S]*?)<\/gml:pos>/g)) {
              const nums = pos[1].trim().split(/\s+/).map(Number);
              if (nums.length < 2) continue;
              const lon = swap ? nums[1] : nums[0];
              const lat = swap ? nums[0] : nums[1];
              if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) coords.push([lon, lat]);
            }
          }
          if (coords.length > 1) rings.push(coords);
        }
        if (rings.length) polygons.push(rings);
      }
      features.push({ typeLocal, gmlId, properties, polygons });
    }
    return features;
  }

  /** Un GET WFS qui accepte le format GML 3.2 et rend le texte brut. */
  async function getWfsGml(baseUrl, typeName, params = {}) {
    const query = new URLSearchParams({
      SERVICE: 'WFS',
      VERSION: '2.0.0',
      REQUEST: 'GetFeature',
      TYPENAMES: typeName,
      OUTPUTFORMAT: 'application/gml+xml; version=3.2',
      SRSNAME: 'EPSG:4326',
      ...params,
    });
    const sep = baseUrl.includes('?') ? '&' : '?';
    return readText(`${baseUrl}${sep}${query.toString()}`);
  }

  window.ATLAS_OPEN_BASES_V2 = {
    register,
    helpers: {
      readJson,
      readText,
      readBytes,
      streamCsv,
      readXlsxRows,
      zipEntries,
      parseCsvLine,
      parseGmlFeatures,
      getWfsGml,
      decodeXml,
      stripTags,
    },
  };
})();
