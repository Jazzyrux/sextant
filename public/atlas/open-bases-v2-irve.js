/* ATLAS — vague 2, famille 1 : IRVE, bornes de recharge électrique.
 *
 * Le jeu historiquement repéré (66c2ff074ea0a9d2ba6a6273, Géo2France) relaie
 * la base nationale consolidée data.gouv (5448d3e0c751df01f85d0572). Le
 * fichier de consolidation change de date à chaque mise à jour : l'URL est
 * donc découverte dynamiquement dans l'API data.gouv du jeu, resource CSV la
 * plus récente titrée « Consolidation » ; l'ancienne URL statique reste un
 * repli. Toutes les lignes sont lues en continu jusqu'à la dernière, sans
 * échantillon.
 */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  if (!v2) return;
  const { streamCsv } = v2.helpers;

  const IRVE_DATASET_API =
    'https://www.data.gouv.fr/api/1/datasets/base-nationale-des-irve-data-gouv-infrastructures-de-recharge-pour-vehicules-electriques-donnees-statiques/';
  const IRVE_URL_REPLI =
    'https://static.data.gouv.fr/resources/base-nationale-des-irve-data-gouv-infrastructures-de-recharge-pour-vehicules-electriques-donnees-statiques/eb76d20a-8501-400e-b336-d85724de5435/20261218-043235/consolidation-etalab-schema-irve-statique-v-2.3.1-20261218.csv';

  let irveUrlsPromise = null;

  /** Découvre dans l'API data.gouv la consolidation CSV la plus récente. */
  function urlsIrve() {
    if (!irveUrlsPromise) {
      irveUrlsPromise = (async () => {
        const res = await fetch(IRVE_DATASET_API, {
          cache: 'no-cache',
          headers: { accept: 'application/json' },
        });
        if (!res.ok) throw new Error(`HTTP ${res.status} sur le jeu IRVE`);
        const dataset = await res.json();
        const resources = Array.isArray(dataset?.resources) ? dataset.resources : [];
        return resources
          .filter((r) => /csv/i.test(String(r?.format || '')))
          .filter((r) => !/documentation/i.test(String(r?.title || '')))
          .filter((r) => /^consolidation/i.test(String(r?.title || '')))
          .filter((r) => /consolidation-etalab-schema-irve/i.test(String(r?.url || '')))
          .filter((r) => /\.csv(?:\?|$)/i.test(String(r?.url || '')))
          .sort((a, b) => String(b?.last_modified || '').localeCompare(String(a?.last_modified || '')))
          .map((r) => String(r.url));
      })().catch((error) => {
        irveUrlsPromise = null;
        throw error;
      });
    }
    return irveUrlsPromise;
  }

  function pointOf(raw) {
    if (!raw) return null;
    const parts = String(raw)
      .trim()
      .replace(/^[[(]\s*|\s*[\]))]$/g, '')
      .split(/[,\s]+/)
      .map(Number);
    if (parts.length < 2) return null;
    const lon = parts[0];
    const lat = parts[1];
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    return { lat, lon };
  }

  async function lireDepuis(url) {
    let head = null;
    let rows = 0;
    let placed = 0;
    let unplaced = 0;
    const records = [];

    await streamCsv(
      url,
      ',',
      (row) => {
        if (!head) {
          head = new Map(row.map((name, index) => [String(name || '').trim(), index]));
          return;
        }
        rows += 1;
        const col = (name) => row[head.get(name)] ?? '';
        let point = pointOf(col('coordonneesXY'));
        if (!point) {
          point = pointOf(`${col('consolidated_longitude')},${col('consolidated_latitude')}`);
        }
        if (!point) {
          unplaced += 1;
          return;
        }
        placed += 1;
        const station = col('nom_station') || col('nom_enseigne') || 'Station de recharge';
        const address = col('adresse_station') || '';
        const pdc = col('nbre_pdc');
        const power = col('puissance_nominale');
        const operator = col('nom_operateur');
        records.push({
          lat: point.lat,
          lon: point.lon,
          count: 1,
          label: `${station}${address ? ` · ${address}` : ''}${pdc ? ` · ${pdc} PDC` : ''}${power ? ` · ${power} kW` : ''}${operator ? ` · ${operator}` : ''}`,
          station,
          operateur: operator,
          commune: col('consolidated_commune') || col('code_insee_commune'),
          puissance: Number(power) || null,
          nbPdc: Number(pdc) || null,
          id: col('id_pdc_itinerance') || col('id_station_itinerance') || '',
        });
      },
      { cache: 'no-cache' },
    );

    return {
      kind: 'points',
      records,
      count: records.length,
      derived: {
        method:
          'coordonnées WGS 84 publiées par la source (champ coordonneesXY, repli consolidated_longitude/consolidated_latitude)',
        placed,
        total: rows,
        url,
        note: `${rows} lignes IRVE lues · ${placed} points de charge géolocalisés${unplaced ? ` · ${unplaced} lignes sans coordonnée valide` : ''} · consolidation CSV v2.3.1 lue depuis la ressource courante data.gouv`,
      },
    };
  }

  async function readIrve() {
    const candidates = [];
    try {
      candidates.push(...(await urlsIrve()));
    } catch {
      // API momentanément indisponible : le repli statique ci-dessous reste tenté.
    }
    candidates.push(IRVE_URL_REPLI);
    const vus = new Set();
    let derniereErreur = null;
    for (const url of candidates) {
      if (!url || vus.has(url)) continue;
      vus.add(url);
      try {
        return await lireDepuis(url);
      } catch (error) {
        derniereErreur = error;
      }
    }
    throw derniereErreur || new Error('Aucune consolidation IRVE lisible');
  }

  v2.register({
    id: 'ouv-fr-irve',
    label: 'Bornes de recharge IRVE · base nationale consolidée',
    unit: 'points de charge',
    source:
      'data.gouv.fr, « Base nationale des IRVE data.gouv (données statiques) » (5448d3e0c751df01f85d0572), relais national du jeu Géo2France 66c2ff074ea0a9d2ba6a6273 ; consolidation v2.3.1 du 18/12/2026, ressource CSV découverte à l’exécution, lue ligne à ligne',
    license: 'Licence Ouverte 2.0 (Etalab) — data.gouv.fr',
    count: 135659,
    bytes: 97437583,
    readAt: '2026-12-18T09:07:20Z',
    sourceUrl: 'https://www.data.gouv.fr/fr/datasets/base-nationale-des-irve-data-gouv-infrastructures-de-recharge-pour-vehicules-electriques-donnees-statiques/',
    method: 'coordonnées publiées dans coordonneesXY (repli consolidated_longitude/latitude), aucun point dérivé ; URL de la consolidation découverte par API data.gouv à chaque lecture, repli statique',
    color: 'rgba(122,230,148,.85)',
    read: readIrve,
  });
})();
