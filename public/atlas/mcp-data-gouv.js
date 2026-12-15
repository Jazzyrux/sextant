/* ATLAS — couches MCP data.gouv.fr (serveur officiel https://mcp.data.gouv.fr/mcp).
 *
 * Le MCP expose 10 outils sans clé (search_datasets, search_organizations,
 * search_dataservices, get_dataservice_info, get_dataservice_openapi_spec,
 * query_resource_data, get_dataset_info, list_dataset_resources,
 * get_resource_info, get_metrics). Deux jeux France sont branchés :
 * - prix des carburants (flux instantané v2, 9 842 stations-service) ;
 * - stations Météo-France (métadonnées, 14 729 stations).
 * Les deux lecteurs lisent les ressources publiques data.gouv.fr en entier,
 * sans plafond ni échantillon.
 */
(function () {
  'use strict';
  const mcp = window.ATLAS_MCP_BASES;
  if (!mcp) return;

  const CARBURANTS_URL =
    'https://data.economie.gouv.fr/api/explore/v2.1/catalog/datasets/prix-des-carburants-en-france-flux-instantane-v2/exports/json' +
    '?select=id%2Cadresse%2Cville%2Ccp%2Cgeom%2Cgazole_prix%2Csp95_prix%2Csp98_prix%2Ce10_prix%2Ce85_prix%2Cgplc_prix%2Ccode_departement';
  const STATIONS_METEO_URL =
    'https://static.data.gouv.fr/resources/stations-meteo-france/20250104-124154/stations-meteo-france.csv';

  async function readCarburantsDataGouv() {
    const rows = await mcp.json(CARBURANTS_URL, { cache: 'no-cache' });
    const list = Array.isArray(rows) ? rows : [];
    const records = [];
    for (const row of list) {
      const lat = Number(row && row.geom && row.geom.lat);
      const lon = Number(row && row.geom && row.geom.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const prices = [
        ['Gazole', row.gazole_prix],
        ['SP95', row.sp95_prix],
        ['SP98', row.sp98_prix],
        ['E10', row.e10_prix],
        ['E85', row.e85_prix],
        ['GPLc', row.gplc_prix],
      ]
        .filter(([, value]) => value != null && value !== '' && Number.isFinite(Number(value)))
        .map(([name, value]) => `${name} ${Number(value).toFixed(3)} €/L`);
      const reference = Number(row.gazole_prix ?? row.sp95_prix ?? row.sp98_prix ?? row.e10_prix);
      records.push({
        id: row.id,
        lat,
        lon,
        count: 1,
        value: Number.isFinite(reference) ? reference : null,
        label: `${row.ville || 'Station'}${row.cp ? ` (${row.cp})` : ''} · ${row.adresse || 'adresse non publiée'}${prices.length ? ` · ${prices.join(', ')}` : ' · prix non publiés'}`,
        ville: row.ville || '',
        cp: row.cp || '',
        departement: row.code_departement || '',
        prix: prices,
      });
    }
    return {
      kind: 'points',
      records,
      count: records.length,
      derived: {
        method: 'coordonnées publiées par la source (champ geom WGS 84, stations-service data.gouv.fr)',
        placed: records.length,
        total: list.length,
        note: `${records.length} stations-service sur ${list.length} lignes de l’export · prix en €/L par carburant · flux instantané data.gouv.fr`,
      },
    };
  }

  async function readStationsMeteoFrance() {
    const source = await mcp.text(STATIONS_METEO_URL, { cache: 'force-cache' });
    const rows = mcp.parseCsv(source);
    const head = rows[0] || [];
    const col = (name) => head.indexOf(name);
    const iId = col('id');
    const iLat = col('lat');
    const iLon = col('lon');
    const iName = col('name');
    const iLong = col('long_name');
    const iType = col('station_type');
    const iAlt = col('alt');
    const iDept = col('department_id');
    const iOpen = col('is_open');
    const iStart = col('start_date');
    const iEnd = col('end_date');
    const iDaily = col('is_daily');
    const iHourly = col('is_hourly');
    const records = [];
    const data = rows.slice(1);
    for (const row of data) {
      const lat = Number(row[iLat]);
      const lon = Number(row[iLon]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const nom = row[iName] || row[iLong] || 'Station';
      records.push({
        stationId: row[iId] || '',
        lat,
        lon,
        count: 1,
        label: `${nom}${row[iLong] && row[iLong] !== nom ? ` · ${row[iLong]}` : ''}${row[iDept] ? ` · dép. ${row[iDept]}` : ''}`,
        alt: Number.isFinite(Number(row[iAlt])) ? Number(row[iAlt]) : null,
        type: row[iType] || '',
        isOpen: String(row[iOpen]).toLowerCase() === 'true',
        start: row[iStart] || '',
        end: row[iEnd] || '',
        daily: String(row[iDaily]).toLowerCase() === 'true',
        hourly: String(row[iHourly]).toLowerCase() === 'true',
      });
    }
    return {
      kind: 'points',
      records,
      count: records.length,
      derived: {
        method: 'coordonnées publiées par Météo-France (colonnes lat et lon du fichier de métadonnées)',
        placed: records.length,
        total: data.length,
        note: `${records.length} stations géolocalisées sur ${data.length} lignes · ${records.filter((r) => r.isOpen).length} ouvertes · réseau Météo-France (data.gouv.fr)`,
      },
    };
  }

  mcp.register([
    {
      id: 'ouv-fr-carburants',
      label: 'Stations-service et prix des carburants · data.gouv.fr',
      unit: 'stations-service',
      source:
        'data.gouv.fr (MCP data.gouv.fr : search_datasets, list_dataset_resources, query_resource_data), jeu « Prix des carburants en France - Flux instantané - v2 », export JSON complet data.economie.gouv.fr',
      license: 'Licence Ouverte 2.0 (Etalab) — Ministères économiques et financiers',
      count: 9842,
      bytes: 2759440,
      readAt: '2026-12-15T12:30:00Z',
      color: 'rgba(125,215,170,.78)',
      read: readCarburantsDataGouv,
    },
    {
      id: 'ouv-fr-stations-meteo',
      label: 'Stations Météo-France · métadonnées (data.gouv.fr)',
      unit: 'stations',
      source:
        'data.gouv.fr (MCP data.gouv.fr : search_datasets, get_dataset_info, query_resource_data), jeu « Informations sur les stations Météo-France (métadonnées) », CSV complet',
      license: 'Licence Ouverte 2.0 (Etalab) — Météo-France',
      count: 14729,
      bytes: 2011575,
      readAt: '2026-12-15T12:30:00Z',
      color: 'rgba(130,190,255,.78)',
      read: readStationsMeteoFrance,
    },
  ]);
})();
