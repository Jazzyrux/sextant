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

  function wfsUrl(layer, start, count) {
    const q = new URLSearchParams({
      SERVICE: 'WFS',
      VERSION: '2.0.0',
      REQUEST: 'GetFeature',
      TYPENAMES: layer,
      COUNT: String(count),
      STARTINDEX: String(start),
      OUTPUTFORMAT: 'application/json',
      SRSNAME: 'EPSG:4326',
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

  window.ATLAS_OPEN_BASES_V6 = {
    helpers: {
      lireWfsPolygones,
      compterPolygones,
    },
  };
})();
