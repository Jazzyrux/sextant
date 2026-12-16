/* ATLAS — sixième vague : services WFS surfaciques lus en entier, page par page.
 *
 * Les couches `wfs_sup:assiette_sup_s`, `wfs_sup:generateur_sup_s` et
 * `zaer:zaer` sont des polygones publiés par le WFS Géoplateforme
 * (`data.geopf.fr/wfs/ows`, CORS `*`). Le lecteur parcourt toutes les pages
 * JSON (COUNT adapté à la couche, STARTINDEX croissant) jusqu'au total
 * annoncé par `totalFeatures`. Quand une page échoue ou revient vide avant la
 * fin, elle est redemandée puis découpée en pages plus petites : aucune
 * entité, aucun anneau ni aucun sommet n'est abandonné. Le navigateur ne
 * télécharge ces pages qu'au moment où la couche est activée.
 */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  const v4 = window.ATLAS_OPEN_BASES_V4;
  if (!v2 || !v4) return;
  const { pathsOf } = v4.helpers;

  const GEO = 'https://data.geopf.fr/wfs/ows';

  function pause(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function wfsUrl(layer, start, count, extra = {}) {
    const q = new URLSearchParams({
      SERVICE: 'WFS',
      VERSION: '2.0.0',
      REQUEST: 'GetFeature',
      TYPENAMES: layer,
      COUNT: String(count),
      STARTINDEX: String(start),
      OUTPUTFORMAT: 'application/json',
      SRSNAME: 'EPSG:4326',
      ...extra,
    });
    return `${GEO}?${q.toString()}`;
  }

  function compterPolygones(geometry) {
    if (!geometry) return 0;
    if (geometry.type === 'Polygon') return 1;
    if (geometry.type === 'MultiPolygon') return (geometry.coordinates || []).length;
    if (geometry.type === 'GeometryCollection') {
      return (geometry.geometries || []).reduce((sum, child) => sum + compterPolygones(child), 0);
    }
    return 0;
  }

  async function fetchJson(url, options = {}) {
    let derniereErreur = null;
    for (let essai = 0; essai < 6; essai += 1) {
      if (options.signal?.aborted) throw new DOMException('aborted', 'AbortError');
      try {
        const signal =
          typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
            ? AbortSignal.timeout(240000)
            : undefined;
        const res = await fetch(url, { cache: 'no-store', signal, ...(options.signal ? { signal: options.signal } : {}) });
        if (!res.ok) {
          const err = new Error(`HTTP ${res.status} sur ${GEO} (${url.slice(0, 180)})`);
          err.status = res.status;
          if (res.status === 401 || res.status === 403) throw err;
          derniereErreur = err;
          await pause(800 * (essai + 1));
          continue;
        }
        const json = await res.json();
        if (!json || !Array.isArray(json.features)) {
          derniereErreur = new Error(`réponse WFS sans features (${url.slice(0, 180)})`);
          await pause(800 * (essai + 1));
          continue;
        }
        return json;
      } catch (error) {
        if (error?.status === 401 || error?.status === 403 || error?.name === 'AbortError' || options.signal?.aborted) throw error;
        derniereErreur = error;
        await pause(800 * (essai + 1));
      }
    }
    throw derniereErreur || new Error(`lecture WFS impossible (${url.slice(0, 180)})`);
  }

  async function lirePage(layer, start, count, options = {}) {
    const data = await fetchJson(wfsUrl(layer, start, count), options);
    const features = data.features;
    if (features.length === 0 && count > 0) {
      throw new Error(`page WFS vide (${layer}, STARTINDEX=${start}, COUNT=${count})`);
    }
    return features;
  }

  async function lirePlage(layer, start, count, options = {}) {
    if (count <= 0) return [];
    try {
      const features = await lirePage(layer, start, count, options);
      if (features.length === count) return features;
      if (features.length > count) {
        throw new Error(`page WFS trop longue (${layer}, ${start}+${count} : ${features.length})`);
      }
      const suite = await lirePlage(layer, start + features.length, count - features.length, options);
      return features.concat(suite);
    } catch (error) {
      if (error?.name === 'AbortError' || options.signal?.aborted) throw error;
      if (count > 1) {
        const moitie = Math.floor(count / 2);
        const a = await lirePlage(layer, start, moitie, options);
        const b = await lirePlage(layer, start + moitie, count - moitie, options);
        return a.concat(b);
      }
      throw error;
    }
  }

  async function lireWfsPolygones(layer, libelleDe, options = {}) {
    const page = options.page || 200;
    const workers = options.workers || 8;
    const onBatch = typeof options.onBatch === 'function' ? options.onBatch : null;
    const premier = await fetchJson(wfsUrl(layer, 0, 1), options);
    const annonce = Number(premier.totalFeatures ?? premier.numberMatched);
    if (!Number.isFinite(annonce) || annonce <= 0) {
      throw new Error(`total WFS annoncé invalide (${layer}) : ${premier.totalFeatures ?? premier.numberMatched}`);
    }

    const plages = [];
    for (let start = 0; start < annonce; start += page) {
      plages.push({ start, count: Math.min(page, annonce - start) });
    }

    const records = [];
    let vus = 0;
    let pagesLues = 0;
    let anneaux = 0;
    let sommets = 0;
    let polygones = 0;
    let sansGeometrie = 0;
    let prochaine = 0;
    let echec = null;

    async function travail() {
      while (!echec) {
        if (options.signal?.aborted) {
          echec = new DOMException('aborted', 'AbortError');
          return;
        }
        const i = prochaine;
        prochaine += 1;
        if (i >= plages.length) return;
        const { start, count } = plages[i];
        try {
          const features = await lirePlage(layer, start, count, options);
          if (features.length !== count) {
            throw new Error(`lecture incomplète (${layer}, ${start}+${count} : ${features.length}/${count})`);
          }
          pagesLues += 1;
          const lot = onBatch ? [] : records;
          for (const feature of features) {
            vus += 1;
            const parts = pathsOf(feature.geometry, false);
            if (!parts.length) {
              sansGeometrie += 1;
              continue;
            }
            let s = 0;
            for (const part of parts) s += part.length;
            sommets += s;
            anneaux += parts.length;
            polygones += compterPolygones(feature.geometry);
            const p = feature.properties || {};
            lot.push({
              parts,
              label: libelleDe(p),
              properties: options.proprietesDe ? options.proprietesDe(p) : {},
            });
          }
          if (onBatch && lot.length) {
            await onBatch(lot);
            if (options.signal?.aborted) throw new DOMException('aborted', 'AbortError');
          }
        } catch (error) {
          echec = error;
          return;
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(workers, plages.length) }, () => travail()));
    if (echec) throw echec;

    if (vus !== annonce) {
      throw new Error(
        `lecture WFS incomplète (${layer}) : ${vus.toLocaleString('fr-FR')} entités lues sur ${annonce.toLocaleString('fr-FR')} annoncées`
      );
    }

    const note =
      `${vus.toLocaleString('fr-FR')} entité(s) lue(s) en ${pagesLues.toLocaleString('fr-FR')} page(s)` +
      ` sur ${annonce.toLocaleString('fr-FR')} annoncée(s) · ` +
      `${polygones.toLocaleString('fr-FR')} polygone(s) · ${anneaux.toLocaleString('fr-FR')} anneau(x) · ` +
      `${sommets.toLocaleString('fr-FR')} sommet(s)` +
      `${sansGeometrie ? ` · ${sansGeometrie.toLocaleString('fr-FR')} sans géométrie` : ''}`;

    const placed = vus - sansGeometrie;
    return {
      kind: 'polygons',
      records,
      count: onBatch ? placed : records.length,
      derived: {
        method:
          `polygones publiés par le WFS Géoplateforme (GeoJSON, SRSNAME=EPSG:4326, COUNT=${page}, STARTINDEX croissant, ${workers} pages en parallèle) ; ` +
          'lecture intégrale jusqu’au total annoncé, sans plafond ; tous les anneaux et sommets conservés ; aucun point dérivé',
        placed,
        total: annonce,
        note,
      },
    };
  }

  /* ---------- Géométrie absente : découverte du champ et point dérivé ---------- */

  const GEOM_CACHE = new Map();
  async function champGeometrie(layer, options = {}) {
    if (GEOM_CACHE.has(layer)) return GEOM_CACHE.get(layer);
    const q = new URLSearchParams({
      SERVICE: 'WFS',
      VERSION: '2.0.0',
      REQUEST: 'DescribeFeatureType',
      TYPENAMES: layer,
    });
    const signal =
      options.signal ||
      (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(30000)
        : undefined);
    try {
      const res = await fetch(`${GEO}?${q.toString()}`, { cache: 'no-store', signal });
      if (!res.ok) throw new Error(`DescribeFeatureType HTTP ${res.status} (${layer})`);
      const texte = await res.text();
      for (const m of texte.matchAll(/<(?:xsd:)?element\b([^>]*)>/g)) {
        const attrs = m[1];
        const nom = /\bname="([^"]+)"/.exec(attrs)?.[1];
        const type = /\btype="([^"]+)"/.exec(attrs)?.[1];
        if (nom && type && /^gml:/.test(type) && !/AbstractFeatureType$/i.test(type)) {
          GEOM_CACHE.set(layer, nom);
          return nom;
        }
      }
    } catch {
      /* repli ci-dessous sur le nom publié dans la réponse GeoJSON */
    }
    try {
      const data = await fetchJson(wfsUrl(layer, 0, 1), options);
      const nom = data?.geometry_name || data?.features?.[0]?.geometry_name;
      if (nom) {
        GEOM_CACHE.set(layer, nom);
        return nom;
      }
    } catch {
      /* champ introuvable : l'appelant reçoit une erreur explicite */
    }
    throw new Error(`champ géométrique introuvable dans DescribeFeatureType (${layer})`);
  }

  async function lireWfsSansGeometrie(layer, options = {}) {
    const champ = await champGeometrie(layer, options);
    const cql = `${champ} IS NULL`;
    const features = [];
    let total = null;
    let start = 0;
    for (;;) {
      const count = total != null ? Math.min(5000, total - start) : 5000;
      if (total != null && count <= 0) break;
      const data = await fetchJson(wfsUrl(layer, start, count, { CQL_FILTER: cql }), options);
      const lot = Array.isArray(data.features) ? data.features : [];
      const annonce = Number(data.totalFeatures ?? data.numberMatched);
      if (total == null && Number.isFinite(annonce)) total = annonce;
      if (!lot.length) break;
      for (const f of lot) features.push(f);
      start += lot.length;
      if (total != null && start >= total) break;
    }
    if (total != null && features.length < total) {
      throw new Error(`lecture incomplète des entités sans géométrie (${layer}) : ${features.length}/${total}`);
    }
    return { features, total: total != null ? total : features.length, champGeometrie: champ, filtre: cql };
  }

  const COMMUNES_CACHE = new Map();
  const DEPARTEMENTS_CACHE = new Map();
  let nationalCache = null;

  function delaiGeo(options = {}) {
    if (typeof AbortSignal === 'undefined') return undefined;
    const timeout = typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(20000) : null;
    if (options.signal && timeout && typeof AbortSignal.any === 'function') {
      return AbortSignal.any([options.signal, timeout]);
    }
    return options.signal || timeout || undefined;
  }

  async function geoJson(path, options = {}) {
    const res = await fetch(`https://geo.api.gouv.fr${path}`, {
      cache: 'no-store',
      headers: { accept: 'application/json' },
      signal: delaiGeo(options),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} sur https://geo.api.gouv.fr${path}`);
    return res.json();
  }

  function centreCommune(code, options = {}) {
    const cle = String(code);
    if (COMMUNES_CACHE.has(cle)) return COMMUNES_CACHE.get(cle);
    const promesse = (async () => {
      const d = await geoJson(
        `/communes/${encodeURIComponent(cle)}?fields=nom,centre,codeEpci,codeDepartement`,
        options,
      );
      const c = d?.centre?.coordinates;
      if (!Array.isArray(c) || !Number.isFinite(c[0]) || !Number.isFinite(c[1])) {
        throw new Error(`centre introuvable pour la commune ${cle}`);
      }
      return {
        lat: c[1],
        lon: c[0],
        nom: d.nom || cle,
        code: String(d.code || cle),
        codeEpci: d.codeEpci || '',
        codeDepartement: d.codeDepartement || '',
      };
    })().catch((error) => {
      COMMUNES_CACHE.delete(cle);
      throw error;
    });
    COMMUNES_CACHE.set(cle, promesse);
    return promesse;
  }

  function centreDepartement(code, options = {}) {
    const cle = String(code);
    if (DEPARTEMENTS_CACHE.has(cle)) return DEPARTEMENTS_CACHE.get(cle);
    const promesse = (async () => {
      const d = await geoJson(`/departements/${encodeURIComponent(cle)}?fields=nom,chefLieu`, options);
      if (!d?.chefLieu) throw new Error(`chef-lieu introuvable pour le département ${cle}`);
      const c = await centreCommune(d.chefLieu, options);
      return {
        lat: c.lat,
        lon: c.lon,
        code: cle,
        nom: d.nom || cle,
        communeNom: c.nom,
        communeCode: c.code,
      };
    })().catch((error) => {
      DEPARTEMENTS_CACHE.delete(cle);
      throw error;
    });
    DEPARTEMENTS_CACHE.set(cle, promesse);
    return promesse;
  }

  async function centreNational(options = {}) {
    if (nationalCache) return nationalCache;
    nationalCache = (async () => {
      const departements = await geoJson('/departements?fields=nom,code,chefLieu', options);
      if (!Array.isArray(departements) || !departements.length) {
        throw new Error('départements introuvables pour le centre national dérivé');
      }
      const points = [];
      await v4.helpers.mapLimit(departements, 8, async (d) => {
        if (!d?.chefLieu) return;
        try {
          const c = await centreCommune(d.chefLieu, options);
          points.push(c);
        } catch {
          /* un chef-lieu illisible ne bloque pas le centre moyen déclaré */
        }
      });
      if (!points.length) throw new Error('aucun chef-lieu lisible pour le centre national dérivé');
      const lat = points.reduce((s, p) => s + p.lat, 0) / points.length;
      const lon = points.reduce((s, p) => s + p.lon, 0) / points.length;
      return { lat, lon, nb: points.length, declaration: `centre moyen des ${points.length} chefs-lieux de département (France) via geo.api.gouv.fr` };
    })().catch((error) => {
      nationalCache = null;
      throw error;
    });
    return nationalCache;
  }

  function valeursProprietes(props) {
    return Object.values(props || {})
      .filter((v) => typeof v === 'string')
      .map((v) => v.trim())
      .filter(Boolean);
  }

  function normNom(value) {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function codesCommunesCandidats(props) {
    const valeurs = valeursProprietes(props);
    const candidats = [];
    const ajoute = (code) => {
      const c = String(code).toUpperCase();
      if (!candidats.includes(c)) candidats.push(c);
    };
    for (const v of valeurs) {
      if (/^(?:\d{5}|2[AB]\d{3})$/i.test(v)) ajoute(v);
      else if (/^\d{4}$/.test(v)) ajoute(`0${v}`);
    }
    for (const v of valeurs) {
      const m = /_SUP_(\d{5}|2[AB]\d{3})(?:_|$)/i.exec(v);
      if (m) ajoute(m[1]);
    }
    return candidats.slice(0, 16);
  }

  function codeDepartementDe(props) {
    const valeurs = valeursProprietes(props);
    for (const v of valeurs) {
      const m = /_SUP_(\d{2,3}|2[AB])_/i.exec(v);
      if (m) return m[1].toUpperCase();
    }
    return null;
  }

  async function pointDepuisProprietes(props, options = {}) {
    const candidats = codesCommunesCandidats(props);
    if (candidats.length) {
      const valeurs = valeursProprietes(props);
      const noms = new Set(valeurs.map(normNom));
      const essais = [];
      let derniereErreur = null;
      for (const code of candidats) {
        try {
          const c = await centreCommune(code, options);
          let score = 0;
          if (noms.has(normNom(c.nom))) score += 100;
          if (c.codeEpci && valeurs.includes(String(c.codeEpci))) score += 10;
          if (c.codeDepartement && valeurs.includes(String(c.codeDepartement))) score += 1;
          essais.push({ c, score });
        } catch (error) {
          if (!/^HTTP 404\b/.test(String(error?.message || ''))) derniereErreur = error;
        }
      }
      if (!essais.length && derniereErreur) throw derniereErreur;
      if (essais.length) {
        essais.sort((a, b) => b.score - a.score);
        const c = essais[0].c;
        return {
          lat: c.lat,
          lon: c.lon,
          typePointDerive: 'commune',
          codePointDerive: c.code,
          nomPointDerive: c.nom,
          sourcePointDerive: `point dérivé au centre de la commune de ${c.nom} (${c.code}) via geo.api.gouv.fr`,
        };
      }
    }
    const codeDepartement = codeDepartementDe(props);
    if (codeDepartement) {
      const d = await centreDepartement(codeDepartement, options);
      return {
        lat: d.lat,
        lon: d.lon,
        typePointDerive: 'departement',
        codePointDerive: d.code,
        nomPointDerive: d.nom,
        sourcePointDerive: `point dérivé au centre du chef-lieu ${d.communeNom} (${d.communeCode}) du département ${d.nom} (${d.code}) via geo.api.gouv.fr`,
      };
    }
    const valeurs = valeursProprietes(props);
    const national = valeurs.some((v) => /(?:^|_)SUP_FR(?:_|$)/i.test(v) || /^FR$/i.test(v));
    if (national) {
      const n = await centreNational(options);
      return {
        lat: n.lat,
        lon: n.lon,
        typePointDerive: 'national',
        codePointDerive: 'FR',
        nomPointDerive: 'France',
        sourcePointDerive: `point dérivé : ${n.declaration}`,
      };
    }
    return null;
  }

  async function lireWfsReperes(layer, options = {}) {
    const { features, total, champGeometrie: champ, filtre } = await lireWfsSansGeometrie(layer, options);
    const records = new Array(features.length);
    const parType = {};
    const nonLocalises = [];
    await v4.helpers.mapLimit(features, 8, async (feature, index) => {
      const props = feature.properties || {};
      let point = null;
      let erreur = null;
      for (let essai = 0; essai < 3 && !point; essai += 1) {
        try {
          point = await pointDepuisProprietes(props, options);
        } catch (error) {
          erreur = String(error?.message || error);
          if (essai < 2) await pause(500 * (essai + 1));
        }
      }
      if (!point) {
        nonLocalises.push({ props, raison: erreur || 'aucun code commune, département ou national dans les propriétés' });
        return;
      }
      parType[point.typePointDerive] = (parType[point.typePointDerive] || 0) + 1;
      const libelle = typeof options.libelle === 'function' ? options.libelle(props) : options.libelle || layer;
      const proprietes = typeof options.proprietes === 'function' ? options.proprietes(props) : {};
      records[index] = {
        lat: point.lat,
        lon: point.lon,
        count: 1,
        label: `${libelle} · ${point.sourcePointDerive} · géométrie absente de la source (${layer})`,
        derived: true,
        blockedReason: `géométrie absente de la source (${champ} null, filtre WFS ${filtre})`,
        properties: {
          ...props,
          ...proprietes,
          typePointDerive: point.typePointDerive,
          codePointDerive: point.codePointDerive,
          nomPointDerive: point.nomPointDerive,
          sourcePointDerive: point.sourcePointDerive,
          geometrieSource: 'absente (null dans la couche WFS)',
          champGeometrieWfs: champ,
        },
      };
    });
    const places = records.filter(Boolean);
    const detailTypes = Object.entries(parType)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${v} point(s) dérivé(s) au centre de ${k === 'commune' ? 'commune' : k === 'departement' ? 'chef-lieu de département' : 'chef-lieux de département (moyenne France)'}`)
      .join(' · ');
    const note = `${places.length} point(s) dérivé(s) sur ${total} entité(s) sans géométrie annoncée(s) par ${layer} (${champ} IS NULL)` +
      `${detailTypes ? ` · ${detailTypes}` : ''}` +
      `${nonLocalises.length ? ` · ${nonLocalises.length} entité(s) sans code localisable` : ''}`;
    return {
      kind: 'points',
      records: places,
      count: places.length,
      derived: {
        method:
          `champ géométrique découvert à l’exécution par DescribeFeatureType (${layer} → ${champ}) ; filtre WFS ${filtre} ; point dérivé au centre publié par geo.api.gouv.fr selon le code commune, département ou national trouvé dans les propriétés de chaque entité ; libellé et fiche déclarent le point dérivé`,
        placed: places.length,
        derived: places.length,
        total,
        parType,
        nonLocalises: nonLocalises.length,
        note,
      },
    };
  }

  window.ATLAS_OPEN_BASES_V6 = {
    helpers: {
      lireWfsPolygones,
      compterPolygones,
      champGeometrie,
      lireWfsSansGeometrie,
      pointDepuisProprietes,
      lireWfsReperes,
      centreCommune,
      centreDepartement,
      centreNational,
    },
  };
})();
