/* ATLAS — cinquième vague : familles France encore absentes de Couches.
 *
 * Les sources retenues sont les couches nationales du WFS Géoplateforme
 * (`data.geopf.fr/wfs/ows`, CORS `*`) : gares de voyageurs, forêts publiques
 * ONF, parcs naturels, cartes communales et servitudes d'utilité publique.
 * Le lecteur parcourt toutes les pages JSON (COUNT=2000, STARTINDEX
 * croissant) jusqu'au total annoncé par `totalFeatures`, sans plafond.
 * Une page vide avant ce total est réessayée, jamais comptée comme une fin.
 * Chaque point, chaque ligne complète et chaque anneau est conservé.
 */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  const v4 = window.ATLAS_OPEN_BASES_V4;
  if (!v2 || !v4) return;
  const { pathsOf } = v4.helpers;

  const GEO = 'https://data.geopf.fr/wfs/ows';
  const PAGE = 2000;
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

  function pointsOfGeometry(geometry) {
    const out = [];
    const add = (coord) => {
      if (!Array.isArray(coord) || coord.length < 2) return;
      const lon = Number(coord[0]);
      const lat = Number(coord[1]);
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) return;
      if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return;
      out.push([lon, lat]);
    };
    if (!geometry) return out;
    if (geometry.type === 'Point') add(geometry.coordinates);
    else if (geometry.type === 'MultiPoint') {
      for (const coord of geometry.coordinates || []) add(coord);
    } else if (geometry.type === 'GeometryCollection') {
      for (const child of geometry.geometries || []) out.push(...pointsOfGeometry(child));
    }
    return out;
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

  async function lireWfsJson(layer, kind, libelleDe, options = {}) {
    const page = options.page || PAGE;
    const records = [];
    let start = 0;
    let total = null;
    let pages = 0;
    let vus = 0;
    let sansGeometrie = 0;
    let parties = 0;
    let sommets = 0;
    let polygones = 0;
    let derniereErreur = null;

    for (;;) {
      let data = null;
      for (let essai = 0; essai < 4 && !data; essai += 1) {
        try {
          const res = await fetch(wfsUrl(layer, start, page), {
            cache: 'no-store',
            signal: options.signal,
          });
          if (!res.ok) {
            const err = new Error(`HTTP ${res.status} sur ${GEO} (${layer}, STARTINDEX=${start})`);
            err.status = res.status;
            if (res.status === 401 || res.status === 403) throw err;
            derniereErreur = err;
            await pause(600 * (essai + 1));
            continue;
          }
          const json = await res.json();
          if (!json || !Array.isArray(json.features)) {
            derniereErreur = new Error(`réponse WFS sans features (${layer}, STARTINDEX=${start})`);
            await pause(600 * (essai + 1));
            continue;
          }
          if (json.features.length === 0 && total != null && start < total) {
            derniereErreur = new Error(
              `page WFS vide avant la fin (${start}/${total}, ${layer})`
            );
            await pause(600 * (essai + 1));
            continue;
          }
          data = json;
        } catch (error) {
          if (error?.status === 401 || error?.status === 403) throw error;
          derniereErreur = error;
          await pause(600 * (essai + 1));
        }
      }
      if (!data) {
        if (derniereErreur) throw derniereErreur;
        break;
      }
      const features = data.features;
      const announced = Number(data.totalFeatures ?? data.numberMatched);
      if (total == null && Number.isFinite(announced)) total = announced;
      if (!features.length) break;
      pages += 1;

      for (const feature of features) {
        vus += 1;
        const p = feature.properties || {};
        if (kind === 'points') {
          const points = pointsOfGeometry(feature.geometry);
          if (!points.length) {
            sansGeometrie += 1;
            continue;
          }
          const base = libelleDe(p, feature);
          for (let i = 0; i < points.length; i += 1) {
            const [lon, lat] = points[i];
            records.push({
              lat,
              lon,
              count: 1,
              label: points.length > 1 ? `${base} (${i + 1}/${points.length})` : base,
              properties: p,
            });
          }
          parties += points.length;
          continue;
        }

        const parts = pathsOf(feature.geometry, kind === 'lines');
        if (!parts.length) {
          sansGeometrie += 1;
          continue;
        }
        let s = 0;
        for (const part of parts) s += part.length;
        sommets += s;
        parties += parts.length;
        if (kind === 'polygons') polygones += compterPolygones(feature.geometry);
        records.push({
          parts,
          label: libelleDe(p, feature),
          properties: p,
        });
      }

      start += features.length;
      if (total != null && start >= total) break;
    }

    if (total != null && start < total) {
      throw new Error(
        `lecture WFS incomplète : ${start}/${total} entités (${layer}) — ${derniereErreur?.message || 'page manquante'}`
      );
    }

    const note =
      `${vus.toLocaleString('fr-FR')} entité(s) lue(s) en ${pages.toLocaleString('fr-FR')} page(s)` +
      `${total != null ? ` sur ${total.toLocaleString('fr-FR')} annoncée(s)` : ''} · ` +
      `${parties.toLocaleString('fr-FR')} ${kind === 'points' ? 'point(s)' : kind === 'lines' ? 'ligne(s)' : 'polygone(s)'}` +
      `${kind === 'polygons' ? ` · ${polygones.toLocaleString('fr-FR')} polygone(s) géométrique(s)` : ''}` +
      `${sansGeometrie ? ` · ${sansGeometrie.toLocaleString('fr-FR')} sans géométrie` : ''}`;

    return {
      kind,
      records,
      count: records.length,
      derived: {
        method:
          kind === 'points'
            ? 'points publiés par le WFS Géoplateforme (GeoJSON, SRSNAME=EPSG:4326, COUNT=2000, STARTINDEX croissant) ; aucun point dérivé'
            : kind === 'lines'
              ? 'lignes complètes publiées par le WFS Géoplateforme (GeoJSON, SRSNAME=EPSG:4326, COUNT=2000, STARTINDEX croissant) ; tous les sommets conservés ; aucun point dérivé'
              : 'polygones publiés par le WFS Géoplateforme (GeoJSON, SRSNAME=EPSG:4326, COUNT=2000, STARTINDEX croissant) ; tous les anneaux et sommets conservés ; aucun point dérivé',
        placed: records.length,
        total: total != null ? total : vus,
        note: note + (sommets && kind !== 'points' ? ` · ${sommets.toLocaleString('fr-FR')} sommet(s)` : ''),
      },
    };
  }

  window.ATLAS_OPEN_BASES_V5 = {
    helpers: {
      lireWfsJson,
      pointsOfGeometry,
      compterPolygones,
    },
  };
})();
