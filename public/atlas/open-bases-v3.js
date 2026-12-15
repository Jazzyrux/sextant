/* ATLAS — troisième vague de bases ouvertes : outils partagés.
 *
 * Les familles de la vague 3 (BAL, indice de réparabilité, indice de
 * durabilité téléviseur, réemploi et matières recyclées) lisent des CSV aux
 * en-têtes variés, parfois précédés de lignes de titre, et des XLSX dont
 * l'en-tête n'est pas toujours la première ligne. Les briques communes sont
 * posées ici une seule fois ; elles réutilisent le lecteur XLSX/ZIP de la
 * vague 2 et ne connaissent aucun plafond de lignes.
 */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  if (!v2) return;
  const { readXlsxRows, readBytes } = v2.helpers;

  /** Minuscules, sans accents, séparateur unique `_`. */
  function fold(value) {
    return String(value ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
  }

  /** Table des noms normalisés vers le nom canonique d'une colonne. */
  function aliasMap(spec) {
    const map = new Map();
    for (const [canon, names] of Object.entries(spec || {})) {
      map.set(fold(canon), canon);
      for (const name of names || []) map.set(fold(name), canon);
    }
    return map;
  }

  /**
   * Découpe un enregistrement CSV. Un guillemet n'ouvre une citation qu'au
   * début d'une cellule (les fichiers Xiaomi contiennent un `"` littéral dans
   * un champ non cité, par exemple `Xiaomi TV S Mini 2025 75"`).
   */
  function splitCsvRecord(record, delimiter) {
    const row = [];
    let cell = '';
    let inQuotes = false;
    let i = 0;
    while (i < record.length) {
      const ch = record[i];
      if (inQuotes) {
        if (ch === '"') {
          if (record[i + 1] === '"') {
            cell += '"';
            i += 2;
            continue;
          }
          inQuotes = false;
          i += 1;
          continue;
        }
        cell += ch;
        i += 1;
        continue;
      }
      if (ch === '"' && cell === '') {
        inQuotes = true;
        i += 1;
        continue;
      }
      if (ch === delimiter) {
        row.push(cell);
        cell = '';
        i += 1;
        continue;
      }
      cell += ch;
      i += 1;
    }
    if (inQuotes) return { row: null, incomplete: true };
    row.push(cell);
    return { row, incomplete: false };
  }

  /**
   * Choisit le séparateur qui reconnaît le plus de colonnes attendues dans
   * les 25 premières lignes. À défaut, choisit le séparateur le plus fréquent
   * de la première ligne.
   */
  function pickDelimiter(text, lookup) {
    const lines = String(text || '').replace(/^\uFEFF/, '').split('\n').slice(0, 25);
    let best = null;
    for (const delimiter of [';', ',', '\t', '|']) {
      for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index].endsWith('\r') ? lines[index].slice(0, -1) : lines[index];
        const parsed = splitCsvRecord(line, delimiter);
        if (!parsed.row) continue;
        const seen = new Set();
        for (const cell of parsed.row) {
          const canon = lookup.get(fold(cell));
          if (canon) seen.add(canon);
        }
        if (seen.size >= 3 && (!best || seen.size > best.hits)) {
          best = { delimiter, hits: seen.size };
        }
      }
    }
    if (best) return best.delimiter;
    const first = lines[0] || '';
    let chosen = ';';
    let count = 0;
    for (const delimiter of [';', ',', '\t', '|']) {
      const n = first.split(delimiter).length - 1;
      if (n > count) {
        chosen = delimiter;
        count = n;
      }
    }
    return chosen;
  }

  /** Lit un CSV texte en tableaux de cellules, citations multiligne recollées. */
  function parseCsvRows(text, delimiter) {
    const clean = String(text || '').replace(/^\uFEFF/, '');
    const rows = [];
    let record = '';
    for (const raw of clean.split('\n')) {
      const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
      record = record ? `${record}\n${line}` : line;
      const parsed = splitCsvRecord(record, delimiter);
      if (parsed.incomplete) continue;
      record = '';
      if (parsed.row.length === 1 && parsed.row[0] === '') continue;
      rows.push(parsed.row);
    }
    if (record.trim() !== '') {
      const parsed = splitCsvRecord(record, delimiter);
      if (parsed.row && !(parsed.row.length === 1 && parsed.row[0] === '')) rows.push(parsed.row);
    }
    return rows;
  }

  /** Table CSV complète : séparateur détecté puis lignes brutes. */
  function readCsvTable(text, spec) {
    const lookup = aliasMap(spec);
    const delimiter = pickDelimiter(text, lookup);
    return { rows: parseCsvRows(text, delimiter), delimiter, lookup };
  }

  /** Découpe des lignes enregistrements selon une table de correspondance. */
  function mapRows(rows, lookup) {
    const out = [];
    for (const row of rows) {
      if (!row || !row.length) continue;
      const record = {};
      for (let i = 0; i < row.length; i += 1) {
        const canon = lookup.get(fold(row[i]));
        if (canon && record[canon] === undefined) record[canon] = String(row[i] ?? '').trim();
      }
      out.push(record);
    }
    return out;
  }

  /**
   * Repère la première ligne d'en-tête reconnue (lignes de titre ignorées).
   * Rend l'index de cette ligne, les clés canoniques par colonne et les
   * enregistrements suivants.
   */
  function tableRecords(rows, spec, minimum = 3) {
    const lookup = aliasMap(spec);
    const limit = Math.min(rows.length, 40);
    for (let index = 0; index < limit; index += 1) {
      const row = rows[index] || [];
      const keys = row.map((cell) => lookup.get(fold(cell)) || '');
      const seen = new Set(keys.filter(Boolean));
      if (seen.size < minimum) continue;
      const records = [];
      for (let r = index + 1; r < rows.length; r += 1) {
        const line = rows[r];
        if (!line || !line.length) continue;
        if (line.every((cell) => String(cell ?? '').trim() === '')) continue;
        const record = {};
        for (let c = 0; c < keys.length; c += 1) {
          const canon = keys[c];
          if (canon && record[canon] === undefined) record[canon] = String(line[c] ?? '').trim();
        }
        records.push(record);
      }
      return { headerIndex: index, keys, records };
    }
    return { headerIndex: -1, keys: [], records: [] };
  }

  /** Une feuille XLSX lue en tableaux (même lecteur que la vague 2). */
  async function readXlsxTable(url, spec, minimum = 3) {
    const rows = await readXlsxRows(url);
    return tableRecords(rows, spec, minimum);
  }

  function numberFrom(value) {
    if (value == null) return null;
    const text = String(value).replace(/\s/g, '').replace(',', '.').trim();
    if (!text) return null;
    const num = Number(text);
    return Number.isFinite(num) ? num : null;
  }

  /** Une chaîne finie de chiffres pour un SIREN/SIRET. */
  function digits(value) {
    return String(value ?? '').replace(/\D+/g, '');
  }

  const SIRET_CACHE = new Map();

  /**
   * Géocodage d'un SIRET ou SIREN via l'API Recherche d'entreprises
   * (recherche-entreprises.api.gouv.fr, sans clé, CORS *). Le point rendu
   * est celui de l'établissement quand il est retrouvé, sinon du siège.
   */
  async function geocodeSiret(siret) {
    const key = digits(siret);
    if (!key) return null;
    if (SIRET_CACHE.has(key)) return SIRET_CACHE.get(key);
    const url = `https://recherche-entreprises.api.gouv.fr/search?q=${encodeURIComponent(key)}&page=1&per_page=1`;
    let result = null;
    try {
      const res = await fetch(url, { cache: 'no-cache', headers: { accept: 'application/json' } });
      if (res.ok) {
        const data = await res.json();
        const hit = (data.results || [])[0];
        if (hit) {
          const establishment = (hit.matching_etablissements || []).find((e) => digits(e.siret) === key);
          const source = establishment || hit.siege || {};
          const lat = numberFrom(source.latitude);
          const lon = numberFrom(source.longitude);
          if (lat != null && lon != null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
            result = {
              lat,
              lon,
              commune: source.libelle_commune || '',
              siret: digits(source.siret) || key,
              raisonSociale: hit.nom_complet || hit.nom_raison_sociale || '',
              method: establishment ? 'établissement' : 'siège',
            };
          }
        }
      }
    } catch (error) {
      result = null;
    }
    SIRET_CACHE.set(key, result);
    return result;
  }

  const COMMUNE_CACHE = new Map();

  /** Centre d'une commune par son code INSEE (geo.api.gouv.fr, CORS *). */
  async function communeCentre(code) {
    const key = String(code ?? '').trim();
    if (!key) return null;
    if (COMMUNE_CACHE.has(key)) return COMMUNE_CACHE.get(key);
    let result = null;
    try {
      const res = await fetch(
        `https://geo.api.gouv.fr/communes/${encodeURIComponent(key)}?fields=nom,centre&format=json`,
        { cache: 'no-cache', headers: { accept: 'application/json' } },
      );
      if (res.ok) {
        const data = await res.json();
        const centre = data && data.centre && data.centre.coordinates;
        if (Array.isArray(centre) && centre.length >= 2) {
          const lon = Number(centre[0]);
          const lat = Number(centre[1]);
          if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
            result = { lat, lon, nom: data.nom || '' };
          }
        }
      }
    } catch (error) {
      result = null;
    }
    COMMUNE_CACHE.set(key, result);
    return result;
  }

  /** Exécute un travail asynchrone sur une liste avec une concurrence bornée. */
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


  /** Lit un CSV en UTF-8, avec repli Windows-1252 si l'UTF-8 est invalide. */
  async function readTextAuto(url) {
    const buffer = await readBytes(url);
    const bytes = new Uint8Array(buffer);
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, '');
    } catch (error) {
      return new TextDecoder('windows-1252').decode(bytes).replace(/^\uFEFF/, '');
    }
  }

  const NAME_CACHE = new Map();

  /** Géocodage d'un nom d'organisation via l'API Recherche d'entreprises. */
  async function geocodeName(name) {
    const key = String(name ?? '').trim();
    if (!key) return null;
    if (NAME_CACHE.has(key)) return NAME_CACHE.get(key);
    let result = null;
    try {
      const url = `https://recherche-entreprises.api.gouv.fr/search?q=${encodeURIComponent(key)}&page=1&per_page=1`;
      const res = await fetch(url, { cache: 'no-cache', headers: { accept: 'application/json' } });
      if (res.ok) {
        const data = await res.json();
        const hit = (data.results || [])[0];
        if (hit) {
          const source = hit.siege || {};
          let lat = numberFrom(source.latitude);
          let lon = numberFrom(source.longitude);
          if (lat == null || lon == null) {
            for (const etab of hit.matching_etablissements || []) {
              const la = numberFrom(etab.latitude);
              const lo = numberFrom(etab.longitude);
              if (la != null && lo != null) {
                lat = la;
                lon = lo;
                break;
              }
            }
          }
          if (lat != null && lon != null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
            result = {
              lat,
              lon,
              commune: source.libelle_commune || '',
              raisonSociale: hit.nom_complet || hit.nom_raison_sociale || key,
            };
          }
        }
      }
    } catch (error) {
      result = null;
    }
    NAME_CACHE.set(key, result);
    return result;
  }

  const PRODUCT_SPEC = {
    id_unique: ['id_unique'],
    id_modele: ['id_modele'],
    nom_modele: ['nom_modele'],
    categorie_produit: ['categorie_produit'],
    id_metteur_sur_le_marche: ['id_metteur_sur_le_marche'],
    nom_metteur_sur_le_marche: ['nom_metteur_sur_le_marche', 'nom_metteur'],
    date_calcul: ['date_calcul'],
    note_ir: ['note_ir'],
    note_id: ['note_id'],
    note_reparabilite: ['note_reparabilite'],
    url_tableau_detail_notation: ['url_tableau_detail_notation'],
  };

  /**
   * Lecteur partagé des indices produits (réparabilité, durabilité) :
   * toutes les ressources CSV/XLSX sont lues sans plafond, la dernière
   * version de chaque (id_unique, nom_modele) est gardée, et chaque modèle
   * est placé au siège de l'organisation publiante (table embarquée, repli
   * géocodage live). Aucune coordonnée n'est publiée par ces sources :
   * chaque point est déclaré dérivé.
   */
  async function collectIndices({ resources, sites, noteField, sourceLabel }) {
    const siteIndex = new Map();
    for (const [name, point] of Object.entries(sites || {})) {
      siteIndex.set(String(name).trim().toLowerCase(), point);
    }
    const best = new Map();
    let rowsRead = 0;
    let files = 0;
    let failed = 0;
    let empty = 0;

    async function readResource(entry) {
      const [url, org] = Array.isArray(entry) ? entry : [entry, ''];
      try {
        let records = [];
        if (/\.xlsx(?:$|\?)/i.test(url)) {
          const table = await readXlsxTable(url, PRODUCT_SPEC, 2);
          records = table.records;
        } else {
          const text = await readTextAuto(url);
          const table = readCsvTable(text, PRODUCT_SPEC);
          const found = tableRecords(table.rows, PRODUCT_SPEC, 2);
          records = found.records;
        }
        if (!records.length) {
          empty += 1;
          return;
        }
        files += 1;
        for (const row of records) {
          if (!row || !String(row.nom_modele || '').trim()) continue;
          rowsRead += 1;
          const id = String(row.id_unique || '').trim();
          const model = String(row.nom_modele || '').trim();
          const key = `${id}||${model}`;
          const date = String(row.date_calcul || '');
          const current = best.get(key);
          if (!current || date >= current.date) {
            best.set(key, { row, org: String(org || '').trim(), date });
          }
        }
      } catch (error) {
        failed += 1;
      }
    }

    await mapLimit(resources, 6, readResource);

    const records = [];
    let fallback = 0;
    let liveGeo = 0;
    await mapLimit([...best.values()], 8, async (item) => {
      const row = item.row;
      const metteur = String(row.nom_metteur_sur_le_marche || '').trim();
      let site =
        siteIndex.get(String(item.org || '').toLowerCase()) ||
        siteIndex.get(metteur.toLowerCase()) ||
        null;
      let siteName = item.org || metteur;
      if (!site) {
        const found = await geocodeName(item.org || metteur);
        if (found) {
          site = found;
          liveGeo += 1;
        }
      }
      if (!site) {
        site = { lat: 46.603354, lon: 1.888334, raisonSociale: 'centre de la France (siège non géocodé)' };
        fallback += 1;
      }
      const model = String(row.nom_modele || '').trim();
      const category = String(row.categorie_produit || '').trim();
      const note = String(row[noteField] || '').trim();
      const label = `${model}${metteur ? ` · ${metteur}` : ''}${category ? ` · ${category}` : ''}${note ? ` · note ${note}` : ''}`;
      records.push({
        lat: Number(site.lat),
        lon: Number(site.lon),
        count: 1,
        label,
        nomModele: model,
        nomMetteur: metteur,
        categorie: category,
        note,
        dateCalcul: String(row.date_calcul || '').trim(),
        idModele: String(row.id_modele || '').trim(),
        site: site.commune || site.raisonSociale || siteName,
        derived: true,
      });
    });

    const total = records.length;
    const duplicates = rowsRead - best.size;
    return {
      kind: 'points',
      records,
      count: total,
      derived: {
        method:
          "aucune coordonnée publiée par la source ; point dérivé au siège de l'organisation data.gouv (SIRET de l'organisation, API Recherche d'entreprises) ou du metteur sur le marché, géocodage déclaré",
        placed: 0,
        derived: total,
        total: rowsRead,
        note: `${rowsRead.toLocaleString('fr-FR')} lignes ${sourceLabel} lues en entier dans ${files} fichiers${empty ? ` (${empty} ressource(s) vide(s) ou sans en-tête)` : ''}${failed ? ` · ${failed} ressource(s) illisible(s)` : ''} · ${duplicates.toLocaleString('fr-FR')} doublons (même id_unique + nom_modele, versions antérieures) fusionnés → ${total.toLocaleString('fr-FR')} modèles uniques · ${total.toLocaleString('fr-FR')} points dérivés au siège de l'organisation publiante (aucune coordonnée publiée, géocodage déclaré)${liveGeo ? ` · ${liveGeo} siège(s) géocodé(s) en direct` : ''}${fallback ? ` · ${fallback} siège(s) non géocodé(s) placé(s) au centre de la France` : ''}`,
      },
    };
  }


  /** Décode une charge JSON compressée gzip+base64 (listes de ressources). */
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

  window.ATLAS_OPEN_BASES_V3 = {
    helpers: {
      fold,
      readTextAuto,
      geocodeName,
      collectIndices,
      aliasMap,
      pickDelimiter,
      parseCsvRows,
      readCsvTable,
      mapRows,
      tableRecords,
      readXlsxTable,
      numberFrom,
      digits,
      geocodeSiret,
      communeCentre,
      mapLimit,
      decodeConfig,
    },
  };
})();
