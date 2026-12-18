/* ATLAS — huitième vague, famille 6 : arrêts de transport collectif (GTFS).
 *
 * Chaque agrégat régional est une archive ZIP distante. Seule l'entrée
 * `stops.txt` est extraite : `stop_times.txt` et `shapes.txt` ne sont jamais
 * lus. Quand le serveur accepte HTTP Range, le lecteur prend le répertoire
 * central, l'en-tête local et le seul segment compressé de `stops.txt`, puis
 * décompresse et lit le CSV en flux avec `DecompressionStream`. Si le serveur
 * ignore Range (HTTP 200, cas d'Oùra), l'archive est parcourue en flux et
 * seuls les octets de `stops.txt` sont décompressés : aucune archive entière
 * n'est gardée en mémoire.
 */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  if (!v2) return;
  const { parseCsvLine } = v2.helpers;
  const RELAIS = '/api/atlas/wfs?url=';
  const regions = [];
  const bySlug = new Map();

  function direct() {
    return !(typeof window !== 'undefined' && window.location && /^https?:$/.test(window.location.protocol));
  }

  function urlSource(url) {
    return direct() ? url : `${RELAIS}${encodeURIComponent(url)}`;
  }

  function texte(value) {
    return String(value ?? '').replace(/\s+/g, ' ').trim();
  }

  async function annuler(res) {
    try {
      await res?.body?.cancel?.();
    } catch {
      // Flux déjà fermé : rien à annuler.
    }
  }

  function lireRange(url, start, end) {
    return fetch(urlSource(url), {
      cache: 'no-cache',
      headers: { Accept: '*/*', Range: `bytes=${start}-${end}` },
    });
  }

  function erreurHttp(res, contexte) {
    const taille = res.headers.get('content-length') || res.headers.get('content-range') || 'taille inconnue';
    return new Error(`HTTP ${res.status} sur ${contexte} (${taille})`);
  }

  /* ---------- lecture ZIP en flux, sans archive complète en mémoire ---------- */

  function lecteurFlux(body) {
    const reader = body.getReader();
    let carry = new Uint8Array(0);

    async function readExact(n) {
      const parts = [];
      let got = 0;
      while (got < n) {
        if (!carry.length) {
          const { done, value } = await reader.read();
          if (done) throw new Error('flux ZIP terminé avant la fin de l’entrée');
          carry = value;
        }
        const take = Math.min(carry.length, n - got);
        parts.push(carry.subarray(0, take));
        carry = carry.subarray(take);
        got += take;
      }
      if (parts.length === 1) return parts[0];
      const out = new Uint8Array(n);
      let offset = 0;
      for (const part of parts) {
        out.set(part, offset);
        offset += part.length;
      }
      return out;
    }

    async function skip(n) {
      let left = n;
      if (left > 0 && carry.length) {
        const take = Math.min(carry.length, left);
        carry = carry.subarray(take);
        left -= take;
      }
      while (left > 0) {
        const { done, value } = await reader.read();
        if (done) throw new Error('flux ZIP terminé pendant un saut');
        if (value.length <= left) left -= value.length;
        else {
          carry = value.subarray(left);
          left = 0;
        }
      }
    }

    function segmentStream(n) {
      let left = n;
      return new ReadableStream({
        async pull(controller) {
          if (left <= 0) {
            controller.close();
            return;
          }
          if (!carry.length) {
            const { done, value } = await reader.read();
            if (done) {
              controller.error(new Error('flux ZIP tronqué dans l’entrée stops.txt'));
              return;
            }
            carry = value;
          }
          const take = Math.min(left, carry.length);
          const chunk = carry.subarray(0, take);
          carry = carry.subarray(take);
          left -= take;
          controller.enqueue(chunk);
        },
      });
    }

    return {
      readExact,
      skip,
      segmentStream,
      cancel: async () => {
        try {
          await reader.cancel();
        } catch {
          // Flux déjà terminé.
        }
      },
    };
  }

  async function extraireEnFlux(url, entryName, archiveBytes) {
    const res = await fetch(urlSource(url), {
      cache: 'no-cache',
      headers: { Accept: '*/*' },
    });
    if (!res.ok) throw erreurHttp(res, 'l’archive GTFS');
    if (!res.body) throw new Error('archive GTFS sans corps de réponse');
    const total = Number(res.headers.get('content-length')) || archiveBytes || null;
    const flux = lecteurFlux(res.body);
    const decoder = new TextDecoder('utf-8');
    try {
      for (;;) {
        let header;
        try {
          header = await flux.readExact(30);
        } catch {
          throw new Error(`entrée ${entryName} introuvable dans l’archive GTFS (HTTP ${res.status})`);
        }
        const view = new DataView(header.buffer, header.byteOffset, 30);
        if (view.getUint32(0, true) !== 0x04034b50) {
          throw new Error(`format ZIP inattendu avant ${entryName} (HTTP ${res.status})`);
        }
        const flag = view.getUint16(6, true);
        const method = view.getUint16(8, true);
        const comp = view.getUint32(18, true);
        const uncomp = view.getUint32(22, true);
        const nl = view.getUint16(26, true);
        const el = view.getUint16(28, true);
        const nameBytes = await flux.readExact(nl);
        if (el) await flux.skip(el);
        const name = decoder.decode(nameBytes);
        if (flag & 8 && comp === 0) {
          throw new Error(`entrée ZIP ${name} sans taille compressée exploitable`);
        }
        if (name.toLowerCase() === entryName.toLowerCase()) {
          if (method !== 0 && method !== 8) {
            throw new Error(`méthode ZIP ${method} non prise en charge pour ${entryName}`);
          }
          const base = flux.segmentStream(comp);
          const stream = method === 8 ? base.pipeThrough(new DecompressionStream('deflate-raw')) : base;
          return {
            stream,
            method,
            comp,
            uncomp,
            zipBytes: total,
            mode: 'flux',
            cleanup: () => flux.cancel(),
          };
        }
        await flux.skip(comp);
        if (flag & 8) {
          const descripteur = await flux.readExact(4);
          const dv = new DataView(descripteur.buffer, descripteur.byteOffset, 4);
          if (dv.getUint32(0, true) === 0x08074b50) await flux.skip(12);
          else await flux.skip(8);
        }
      }
    } catch (error) {
      await flux.cancel();
      throw error;
    }
  }

  async function extraireParRange(url, entryName) {
    const probe = await fetch(urlSource(url), {
      cache: 'no-cache',
      headers: { Accept: '*/*', Range: 'bytes=0-0' },
    });
    if (probe.status === 200) {
      const size = Number(probe.headers.get('content-length')) || null;
      await annuler(probe);
      return extraireEnFlux(url, entryName, size);
    }
    if (probe.status !== 206) throw erreurHttp(probe, 'l’archive GTFS');
    const match = /^bytes\s+0-0\/(\d+)$/i.exec(probe.headers.get('content-range') || '');
    if (!match) throw new Error('Content-Range absent sur l’archive GTFS');
    const total = Number(match[1]);
    await annuler(probe);

    const tailStart = Math.max(0, total - 65557);
    const tailRes = await lireRange(url, tailStart, total - 1);
    if (tailRes.status === 200) {
      await annuler(tailRes);
      return extraireEnFlux(url, entryName, total);
    }
    if (tailRes.status !== 206 || !tailRes.ok) throw erreurHttp(tailRes, 'le répertoire ZIP');
    const tail = new Uint8Array(await tailRes.arrayBuffer());
    const tailView = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
    let eocd = -1;
    for (let i = tail.length - 22; i >= Math.max(0, tail.length - 65557); i -= 1) {
      if (tailView.getUint32(i, true) === 0x06054b50) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) throw new Error('répertoire central ZIP absent');
    const count = tailView.getUint16(eocd + 10, true);
    const cdSize = tailView.getUint32(eocd + 12, true);
    const cdOffset = tailView.getUint32(eocd + 16, true);
    let cd;
    if (cdOffset >= tailStart && cdOffset + cdSize <= tailStart + tail.length) {
      cd = tail.subarray(cdOffset - tailStart, cdOffset - tailStart + cdSize);
    } else {
      const cdRes = await lireRange(url, cdOffset, cdOffset + cdSize - 1);
      if (cdRes.status !== 206 || !cdRes.ok) throw erreurHttp(cdRes, 'le répertoire central ZIP');
      cd = new Uint8Array(await cdRes.arrayBuffer());
    }
    const cdView = new DataView(cd.buffer, cd.byteOffset, cd.byteLength);
    const decoder = new TextDecoder('utf-8');
    let found = null;
    let offset = 0;
    for (let n = 0; n < count; n += 1) {
      if (offset + 46 > cd.length) break;
      if (cdView.getUint32(offset, true) !== 0x02014b50) throw new Error('entrée de répertoire central ZIP invalide');
      const method = cdView.getUint16(offset + 10, true);
      const comp = cdView.getUint32(offset + 20, true);
      const uncomp = cdView.getUint32(offset + 24, true);
      const nl = cdView.getUint16(offset + 28, true);
      const el = cdView.getUint16(offset + 30, true);
      const cl = cdView.getUint16(offset + 32, true);
      const lho = cdView.getUint32(offset + 42, true);
      if (comp === 0xffffffff || uncomp === 0xffffffff || lho === 0xffffffff) {
        throw new Error('archive ZIP64 non prise en charge');
      }
      const name = decoder.decode(cd.subarray(offset + 46, offset + 46 + nl));
      if (name.toLowerCase() === entryName.toLowerCase()) {
        found = { name, method, comp, uncomp, lho };
        break;
      }
      offset += 46 + nl + el + cl;
    }
    if (!found) throw new Error(`entrée ${entryName} absente de l’archive GTFS (${count} entrées lues)`);
    if (found.method !== 0 && found.method !== 8) {
      throw new Error(`méthode ZIP ${found.method} non prise en charge pour ${entryName}`);
    }

    const lhRes = await lireRange(url, found.lho, found.lho + 511);
    if (lhRes.status === 200) {
      await annuler(lhRes);
      return extraireEnFlux(url, entryName, total);
    }
    if (lhRes.status !== 206 || !lhRes.ok) throw erreurHttp(lhRes, 'l’en-tête local ZIP');
    let lh = new Uint8Array(await lhRes.arrayBuffer());
    if (lh.length < 30) throw new Error('en-tête local ZIP tronqué');
    let lhView = new DataView(lh.buffer, lh.byteOffset, lh.byteLength);
    if (lhView.getUint32(0, true) !== 0x04034b50) throw new Error('en-tête local ZIP invalide');
    const nl = lhView.getUint16(26, true);
    const el = lhView.getUint16(28, true);
    const needed = 30 + nl + el;
    if (needed > lh.length) {
      const more = await lireRange(url, found.lho, found.lho + needed - 1);
      if (more.status !== 206 || !more.ok) throw erreurHttp(more, 'l’en-tête local ZIP');
      const extra = new Uint8Array(await more.arrayBuffer());
      const merged = new Uint8Array(extra.length);
      merged.set(extra, 0);
      lh = merged;
      lhView = new DataView(lh.buffer, lh.byteOffset, lh.byteLength);
    }
    const dataStart = found.lho + needed;
    if (found.comp === 0) {
      const empty = new ReadableStream({ start(controller) { controller.close(); } });
      return {
        stream: empty,
        method: found.method,
        comp: 0,
        uncomp: found.uncomp,
        zipBytes: total,
        mode: 'range',
        cleanup: async () => {},
      };
    }
    const dataRes = await lireRange(url, dataStart, dataStart + found.comp - 1);
    if (dataRes.status === 200) {
      await annuler(dataRes);
      return extraireEnFlux(url, entryName, total);
    }
    if (dataRes.status !== 206 || !dataRes.ok || !dataRes.body) {
      throw erreurHttp(dataRes, 'l’entrée stops.txt');
    }
    const stream = found.method === 8 ? dataRes.body.pipeThrough(new DecompressionStream('deflate-raw')) : dataRes.body;
    return {
      stream,
      method: found.method,
      comp: found.comp,
      uncomp: found.uncomp,
      zipBytes: total,
      mode: 'range',
      cleanup: () => annuler(dataRes),
    };
  }

  async function extraireStops(url, entryName = 'stops.txt') {
    return extraireParRange(url, entryName);
  }

  /* ---------- découverte dynamique de l'archive du jeu data.gouv ---------- */

  const archivesParDataset = new Map();

  function slugDataset(url) {
    try {
      const parsed = new URL(String(url || ''));
      const match = parsed.pathname.match(/\/datasets\/([^/?#]+)/);
      return match ? match[1] : null;
    } catch {
      return null;
    }
  }

  async function urlsArchiveDepuisDataset(datasetUrl) {
    const slug = slugDataset(datasetUrl);
    if (!slug) return [];
    if (archivesParDataset.has(slug)) return archivesParDataset.get(slug);
    const promesse = (async () => {
      const res = await fetch(`https://www.data.gouv.fr/api/1/datasets/${encodeURIComponent(slug)}/`, {
        cache: 'no-cache',
        headers: { accept: 'application/json' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} sur le jeu data.gouv (${slug})`);
      const dataset = await res.json();
      return (Array.isArray(dataset?.resources) ? dataset.resources : [])
        .filter((r) => /\.zip(?:$|\?)/i.test(String(r?.url || '')))
        .filter((r) => !/netex/i.test(String(r?.title || '')))
        .map((r) => ({
          url: String(r.url),
          gtfs: /gtfs|th[ée]orique/i.test(String(r?.title || '')),
          modified: String(r?.last_modified || ''),
        }))
        .sort((a, b) => (Number(b.gtfs) - Number(a.gtfs)) || b.modified.localeCompare(a.modified))
        .map((entry) => entry.url);
    })().catch((error) => {
      archivesParDataset.delete(slug);
      throw error;
    });
    archivesParDataset.set(slug, promesse);
    return promesse;
  }

  /** Lit stops.txt dans l'archive courante découverte sur data.gouv, sinon zipUrl. */
  async function extraireStopsAvecRepli(config, entryName = 'stops.txt') {
    const candidats = [];
    try {
      candidats.push(...(await urlsArchiveDepuisDataset(config.datasetUrl)));
    } catch {
      // API data.gouv indisponible : la dernière URL connue de la fiche reste tentée.
    }
    if (config.zipUrl) candidats.push(config.zipUrl);
    const vus = new Set();
    let derniereErreur = null;
    for (const url of candidats) {
      if (!url || vus.has(url)) continue;
      vus.add(url);
      try {
        const extraction = await extraireStops(url, entryName);
        return { ...extraction, url };
      } catch (error) {
        derniereErreur = error;
      }
    }
    throw derniereErreur || new Error('Aucune archive GTFS lisible');
  }

  /* ---------- lecture CSV en flux ---------- */

  async function lireFluxCsv(stream, onRow) {
    const reader = stream.getReader();
    const decoder = new TextDecoder('utf-8');
    let carry = '';
    let record = '';
    let total = 0;

    const consume = (raw) => {
      const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
      record = record ? `${record}\n${line}` : line;
      const parsed = parseCsvLine(record, ',');
      if (parsed.incomplete) return;
      record = '';
      if (parsed.row.length === 1 && parsed.row[0] === '') return;
      onRow(parsed.row, total);
      total += 1;
    };

    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        carry += decoder.decode(value, { stream: true });
        const pieces = carry.split('\n');
        carry = pieces.pop() || '';
        for (const piece of pieces) consume(piece);
      }
      carry += decoder.decode();
      if (carry.trim() !== '') consume(carry);
      if (record.trim() !== '') {
        const parsed = parseCsvLine(record, ',');
        if (parsed.row && !(parsed.row.length === 1 && parsed.row[0] === '')) {
          onRow(parsed.row, total);
          total += 1;
        }
      }
    } finally {
      try {
        reader.releaseLock?.();
      } catch {
        // Rien à libérer.
      }
    }
    return total;
  }

  /* ---------- conversion d'un stops.txt en couche de points ---------- */

  async function lireRegion(config) {
    const extraction = await extraireStopsAvecRepli(config, 'stops.txt');
    const records = [];
    const seen = new Set();
    let head = null;
    let total = 0;
    let missing = 0;
    let zero = 0;
    let outside = 0;
    let duplicates = 0;
    let sansNom = 0;

    try {
      await lireFluxCsv(extraction.stream, (row) => {
        if (!head) {
          head = new Map(
            row.map((name, index) => [String(name || '').replace(/^\uFEFF/, '').trim().toLowerCase(), index]),
          );
          return;
        }
        total += 1;
        const brut = (name) => {
          const index = head.get(name);
          return index == null ? '' : String(row[index] ?? '').trim();
        };
        const col = (name) => texte(brut(name));
        const stopId = brut('stop_id');
        const rawName = col('stop_name');
        if (stopId && seen.has(stopId)) {
          duplicates += 1;
          return;
        }
        if (stopId) seen.add(stopId);
        const latRaw = col('stop_lat');
        const lonRaw = col('stop_lon');
        if (!latRaw || !lonRaw) {
          missing += 1;
          return;
        }
        const lat = Number(latRaw);
        const lon = Number(lonRaw);
        if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
          missing += 1;
          return;
        }
        if (lat === 0 && lon === 0) {
          zero += 1;
          return;
        }
        const [south, north, west, east] = config.bbox;
        if (lat < south || lat > north || lon < west || lon > east) {
          outside += 1;
          return;
        }
        const stopName = rawName || stopId || 'Arrêt';
        if (!rawName) sansNom += 1;
        records.push({
          stopId,
          stopName,
          stop_id: stopId,
          stop_name: stopName,
          region: config.region,
          reseau: config.reseau || '',
          lat,
          lon,
          count: 1,
          label: `${stopName} · ${config.region}`,
          pointDerive: false,
        });
      });
    } finally {
      await extraction.cleanup?.();
    }

    const methode =
      extraction.mode === 'flux'
        ? `archive lue en flux (le serveur a ignoré HTTP Range et répondu HTTP 200, ${extraction.zipBytes || config.zipBytes} octets) ; seule l’entrée stops.txt (${extraction.comp} octets compressés, ${extraction.uncomp} octets décompressés) est décompressée en flux ; stop_times.txt et shapes.txt ne sont jamais lus ; aucun point dérivé`
        : `requêtes HTTP Range sur le répertoire central, l’en-tête local et le segment compressé de stops.txt (${extraction.comp} octets compressés, ${extraction.uncomp} octets décompressés) ; décompression et lecture CSV en flux ; stop_times.txt et shapes.txt ne sont jamais lus ; aucun point dérivé`;
    const notes = [`${total.toLocaleString('fr-FR')} arrêts lus dans stops.txt`];
    notes.push(`${records.length.toLocaleString('fr-FR')} posés dans l’emprise ${config.region}`);
    if (outside) notes.push(`${outside.toLocaleString('fr-FR')} hors emprise régionale non posés`);
    if (zero) notes.push(`${zero.toLocaleString('fr-FR')} coordonnées 0,0 non posées`);
    if (missing) notes.push(`${missing.toLocaleString('fr-FR')} coordonnées absentes ou invalides non posées`);
    if (duplicates) notes.push(`${duplicates.toLocaleString('fr-FR')} doublons de stop_id écartés`);
    if (sansNom) notes.push(`${sansNom.toLocaleString('fr-FR')} arrêts sans stop_name`);

    return {
      kind: 'points',
      records,
      count: records.length,
      derived: {
        method: methode,
        placed: records.length,
        derived: 0,
        total,
        stats: { outside, zero, missing, duplicates, sansNom },
        note: notes.join(' · '),
      },
    };
  }

  function registerRegion(config) {
    if (!config || !config.slug || bySlug.has(config.slug)) return;
    regions.push(config);
    bySlug.set(config.slug, config);
    v2.register({
      id: config.id,
      label: config.label,
      unit: 'arrêts de transport collectif',
      source: config.source,
      license: config.license,
      count: config.count,
      bytes: config.zipBytes,
      readAt: config.readAt,
      sourceUrl: config.datasetUrl,
      method: config.method,
      color: config.color,
      read: () => lireRegion(config),
    });
  }

  async function lireSynthese() {
    const records = [];
    const seen = new Set();
    let total = 0;
    let outside = 0;
    let zero = 0;
    let missing = 0;
    let duplicates = 0;
    for (const config of regions) {
      const snapshot = await lireRegion(config);
      total += snapshot.derived.total;
      const stats = snapshot.derived.stats || {};
      outside += stats.outside || 0;
      zero += stats.zero || 0;
      missing += stats.missing || 0;
      duplicates += stats.duplicates || 0;
      for (const record of snapshot.records) {
        if (record.stopId && seen.has(record.stopId)) {
          duplicates += 1;
          continue;
        }
        if (record.stopId) seen.add(record.stopId);
        records.push(record);
      }
    }
    return {
      kind: 'points',
      records,
      count: records.length,
      derived: {
        method:
          'union des 8 couches régionales d’arrêts de transport collectif ; chaque région est lue depuis son seul stops.txt en flux (HTTP Range ou flux complet si Range ignoré), jamais stop_times.txt ni shapes.txt ; arrêts limités à l’emprise de leur région ; aucun point dérivé',
        placed: records.length,
        derived: 0,
        total,
        note: `${total.toLocaleString('fr-FR')} arrêts lus dans les 8 stops.txt · ${records.length.toLocaleString('fr-FR')} posés dans l’emprise de leur région${outside ? ` · ${outside.toLocaleString('fr-FR')} hors emprise régionale non posés` : ''}${zero ? ` · ${zero.toLocaleString('fr-FR')} coordonnées 0,0 non posées` : ''}${missing ? ` · ${missing.toLocaleString('fr-FR')} coordonnées absentes ou invalides non posées` : ''}${duplicates ? ` · ${duplicates.toLocaleString('fr-FR')} doublons de stop_id écartés` : ''}`,
      },
    };
  }

  const READ_AT = '2026-12-15T23:55:00Z';
  const SOURCE_SYNTHESE =
    'transport.data.gouv.fr / data.gouv.fr — 8 agrégats régionaux GTFS : Oùra (Auvergne-Rhône-Alpes), Nouvelle-Aquitaine Mobilités, Fluo Grand Est, Destinéo / Aléop (Pays de la Loire), Korrigo (Bretagne), JVMALIN (Centre-Val de Loire), Atoumod (Normandie), Île-de-France Mobilités ; seule l’entrée stops.txt de chaque archive est lue';
  const TOTAL_ZIP_BYTES = 663662503;
  const COUNT_SYNTHESE = 247962;

  function registerSynthese() {
    v2.register({
      id: 'ouv-fr-arrets-transport',
      label: 'Arrêts de transport collectif — France (8 agrégats régionaux GTFS)',
      unit: 'arrêts de transport collectif',
      source: SOURCE_SYNTHESE,
      license: 'Licences ouvertes des jeux transport.data.gouv.fr — ODbL 1.0, Licence Ouverte 2.0, licence Île-de-France Mobilités',
      count: COUNT_SYNTHESE,
      bytes: TOTAL_ZIP_BYTES,
      readAt: READ_AT,
      sourceUrl: 'https://transport.data.gouv.fr/',
      method:
        'lecture des 8 stops.txt régionaux en flux, sans stop_times.txt ni shapes.txt ; 248 516 arrêts lus, 247 962 posés dans l’emprise de leur région, 57 coordonnées 0,0 et 497 arrêts hors emprise non posés ; aucun doublon de stop_id ; aucun point dérivé',
      color: 'rgba(120,200,255,.95)',
      read: lireSynthese,
    });
  }

  window.ATLAS_GTFS_STOPS = {
    registerRegion,
    registerSynthese,
    lireRegion,
    lireSynthese,
    urlsArchiveDepuisDataset,
    regions: () => regions.slice(),
  };
})();
