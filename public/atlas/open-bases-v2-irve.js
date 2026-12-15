/* ATLAS — vague 2, famille 1 : IRVE, bornes de recharge électrique.
 *
 * Le jeu historiquement repéré (66c2ff074ea0a9d2ba6a6273, Géo2France) relaie
 * la base nationale consolidée data.gouv (5448d3e0c751df01f85d0572). C'est ce
 * jeu national qui est lu ici, dans sa consolidation v2.3.1 du 15/12/2026 :
 * 171 167 lignes, lues en continu jusqu'à la dernière, sans échantillon.
 */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  if (!v2) return;
  const { streamCsv } = v2.helpers;

  const IRVE_URL =
    'https://static.data.gouv.fr/resources/base-nationale-des-irve-data-gouv-infrastructures-de-recharge-pour-vehicules-electriques-donnees-statiques/eb76d20a-8501-400e-b336-d85724de5435/20261215-051053/consolidation-etalab-schema-irve-statique-v-2.3.1-20261215.csv';

  function pointOf(raw) {
    if (!raw) return null;
    const parts = String(raw)
      .trim()
      .replace(/^[[(]\s*|\s*[\])]$/g, '')
      .split(/[,\s]+/)
      .map(Number);
    if (parts.length < 2) return null;
    const lon = parts[0];
    const lat = parts[1];
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    return { lat, lon };
  }

  async function readIrve() {
    let head = null;
    let rows = 0;
    let placed = 0;
    let unplaced = 0;
    const records = [];

    await streamCsv(
      IRVE_URL,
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
        note: `${rows} lignes IRVE lues · ${placed} points de charge géolocalisés${unplaced ? ` · ${unplaced} lignes sans coordonnée valide` : ''} · consolidation v2.3.1 du 15/12/2026`,
      },
    };
  }

  v2.register({
    id: 'ouv-fr-irve',
    label: 'Bornes de recharge IRVE · base nationale consolidée',
    unit: 'points de charge',
    source:
      'data.gouv.fr, « Base nationale des IRVE data.gouv (données statiques) » (5448d3e0c751df01f85d0572), relais national du jeu Géo2France 66c2ff074ea0a9d2ba6a6273 ; consolidation v2.3.1 du 15/12/2026, CSV 119 030 792 octets lu ligne à ligne',
    license: 'Licence Ouverte 2.0 (Etalab) — data.gouv.fr',
    count: 171167,
    bytes: 119030792,
    readAt: '2026-12-15T05:13:55Z',
    sourceUrl: 'https://www.data.gouv.fr/fr/datasets/base-nationale-des-irve-data-gouv-infrastructures-de-recharge-pour-vehicules-electriques-donnees-statiques/',
    method: 'coordonnées publiées dans coordonneesXY (repli consolidated_longitude/latitude), aucun point dérivé',
    color: 'rgba(122,230,148,.85)',
    read: readIrve,
  });
})();
