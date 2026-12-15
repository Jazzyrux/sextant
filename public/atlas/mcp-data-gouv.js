/* ATLAS — couches MCP data.gouv.fr (serveur officiel https://mcp.data.gouv.fr/mcp).
 *
 * Le MCP expose 10 outils sans clé (search_datasets, search_organizations,
 * search_dataservices, get_dataservice_info, get_dataservice_openapi_spec,
 * query_resource_data, get_dataset_info, list_dataset_resources,
 * get_resource_info, get_metrics). Cinq jeux France sont branchés :
 * - prix des carburants (flux instantané v2, 9 842 stations-service) ;
 * - stations Météo-France (métadonnées, 14 729 stations) ;
 * - structures labellisées France services (ANCT, 3 084 structures) ;
 * - Plus beaux villages de France (183 communes géolocalisées) ;
 * - Villes et villages fleuris 2022 (communes labellisées géolocalisées).
 * Les lecteurs lisent les ressources publiques data.gouv.fr en entier,
 * sans plafond ni échantillon ; les CSV à guillemets et retours de ligne
 * internes sont lus avec un vrai analyseur (y compris le séparateur `;`).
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
  const FRANCE_SERVICES_URL =
    'https://static.data.gouv.fr/resources/liste-des-structures-labellisees-france-services/31576dff-fd61-4de9-819f-32c2f880b142/20261214-190005/liste-fs-20261214.csv';
  const VILLAGES_URL =
    'https://static.data.gouv.fr/resources/les-plus-beaux-villages-de-france-183-communes-labellisees-geolocalisees/20261009-092412/plus-beaux-villages-de-france.geojson';
  const FLEURS_URL =
    'https://static.data.gouv.fr/resources/villes-et-villages-fleuris-janvier-2022/20230906-083155/villesvillagesfleuris-2022.csv';

  /** CSV avec guillemets, retours de ligne internes et séparateur choisi. */
  function parseDelimited(source, delimiter) {
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < source.length; i += 1) {
      const c = source[i];
      if (quoted) {
        if (c === '"') {
          if (source[i + 1] === '"') {
            cell += '"';
            i += 1;
          } else quoted = false;
        } else cell += c;
      } else if (c === '"') quoted = true;
      else if (c === delimiter) {
        row.push(cell);
        cell = '';
      } else if (c === '\n') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
      } else if (c !== '\r') cell += c;
    }
    if (cell || row.length) {
      row.push(cell);
      rows.push(row);
    }
    return rows;
  }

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

  async function readFranceServices() {
    const source = await mcp.text(FRANCE_SERVICES_URL, { cache: 'no-cache' });
    const rows = parseDelimited(source, ';');
    const head = rows[0] || [];
    const col = (name) => head.indexOf(name);
    const iId = col('id_fs');
    const iName = col('lib_fs');
    const iAddr = col('adresse');
    const iComp = col('complement_adresse');
    const iCp = col('code_postal');
    const iCom = col('lib_com');
    const iLat = col('latitude');
    const iLon = col('longitude');
    const iType = col('type_fs');
    const iFormat = col('format_fs');
    const iGroupe = col('groupe_fs');
    const iLabel = col('labellisation_fs');
    const iMail = col('mail');
    const iTel = col('telephone');
    const records = [];
    const data = rows.slice(1).filter((row) => row.some((cell) => cell.trim()));
    for (const row of data) {
      const lat = Number(row[iLat]);
      const lon = Number(row[iLon]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) continue;
      const nom = row[iName] || 'France services';
      const commune = row[iCom] || '';
      const cp = row[iCp] || '';
      const adresse = [row[iAddr], row[iComp]].filter(Boolean).join(' · ');
      records.push({
        id: row[iId] || '',
        lat,
        lon,
        count: 1,
        label: `${nom}${commune ? ` · ${commune}` : ''}${cp ? ` (${cp})` : ''}${row[iType] ? ` · ${row[iType]}` : ''}`,
        adresse,
        commune,
        codePostal: cp,
        departement: row[col('insee_dep')] || '',
        type: row[iType] || '',
        format: row[iFormat] || '',
        groupe: row[iGroupe] || '',
        labellisation: row[iLabel] || '',
        mail: row[iMail] || '',
        telephone: row[iTel] || '',
      });
    }
    return {
      kind: 'points',
      records,
      count: records.length,
      derived: {
        method: 'coordonnées publiées par l’ANCT dans le CSV des structures (colonnes latitude et longitude WGS 84)',
        placed: records.length,
        total: data.length,
        note: `${records.length} structures labellisées France services sur ${data.length} lignes du CSV · adresse, commune, type, format, groupe et date de labellisation · data.gouv.fr (ANCT)`,
      },
    };
  }

  async function readPlusBeauxVillages() {
    const payload = await mcp.json(VILLAGES_URL, { cache: 'no-cache' });
    const features = Array.isArray(payload && payload.features) ? payload.features : [];
    const records = [];
    for (const feature of features) {
      const coords = feature && feature.geometry && feature.geometry.coordinates;
      const lon = Number(coords && coords[0]);
      const lat = Number(coords && coords[1]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const props = feature.properties || {};
      const nom = props.n || props.nom || 'Commune';
      records.push({
        lat,
        lon,
        count: 1,
        label: `${nom} · Plus beau village de France`,
        nom,
        wikipedia: props.w || '',
      });
    }
    return {
      kind: 'points',
      records,
      count: records.length,
      derived: {
        method: 'coordonnées publiées par le jeu (geometry Point du GeoJSON WGS 84, propriété n pour le nom)',
        placed: records.length,
        total: features.length,
        note: `${records.length} communes labellisées sur ${features.length} entités du GeoJSON · Plus beaux villages de France (data.gouv.fr, Seavien)`,
      },
    };
  }

  async function readVillesFleuries() {
    const source = await mcp.text(FLEURS_URL, { cache: 'no-cache' });
    const rows = mcp.parseCsv(source);
    const head = rows[0] || [];
    const col = (name) => head.indexOf(name);
    const iCode = col('code_commune');
    const iName = col('commune');
    const iReg = col('region');
    const iDept = col('departement');
    const iPop = col('population');
    const iDist = col('distinction');
    const iYear = col('source_annee');
    const iLat = col('lat_4326');
    const iLon = col('long_4326');
    const records = [];
    const data = rows.slice(1).filter((row) => row.some((cell) => cell.trim()));
    for (const row of data) {
      const lat = Number(row[iLat]);
      const lon = Number(row[iLon]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) continue;
      const nom = row[iName] || row[iCode] || 'Commune';
      const distinction = row[iDist] || 'labellisée';
      const pop = Number(row[iPop]);
      records.push({
        code: row[iCode] || '',
        lat,
        lon,
        count: 1,
        value: Number.isFinite(pop) ? pop : null,
        label: `${nom}${row[iDept] ? ` (${row[iDept]})` : ''} · ${distinction}${row[iReg] ? ` · ${row[iReg]}` : ''}`,
        commune: nom,
        region: row[iReg] || '',
        departement: row[iDept] || '',
        population: Number.isFinite(pop) ? pop : null,
        distinction,
        annee: row[iYear] || '2022',
      });
    }
    return {
      kind: 'points',
      records,
      count: records.length,
      derived: {
        method: 'coordonnées publiées par la source (colonnes lat_4326 et long_4326 du CSV, WGS 84)',
        placed: records.length,
        total: data.length,
        note: `${records.length} communes labellisées sur ${data.length} lignes du CSV · distinction, région, département et population · Villes et villages fleuris (Janvier 2022, data.gouv.fr, Makina Corpus)`,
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
    {
      id: 'ouv-fr-france-services',
      label: 'Structures labellisées France services · France (data.gouv.fr)',
      unit: 'structures',
      source:
        'data.gouv.fr (MCP data.gouv.fr : search_datasets, list_dataset_resources, query_resource_data), jeu « Liste des structures labellisées France services » (ANCT), CSV complet du 14 décembre 2026',
      license: 'Licence Ouverte 2.0 (Etalab) — Agence nationale de la cohésion des territoires',
      count: 3084,
      bytes: 1286225,
      readAt: '2026-12-15T14:15:00Z',
      color: 'rgba(120,180,245,.78)',
      read: readFranceServices,
    },
    {
      id: 'ouv-fr-plus-beaux-villages',
      label: 'Plus beaux villages de France · communes labellisées (data.gouv.fr)',
      unit: 'communes',
      source:
        'data.gouv.fr (MCP data.gouv.fr : search_datasets, list_dataset_resources, query_resource_data), jeu « Les plus beaux villages de France : 183 communes labellisées, géolocalisées » (Seavien), GeoJSON complet',
      license: 'Open Data Commons Open Database License (ODbL) — Seavien / data.gouv.fr',
      count: 183,
      bytes: 32126,
      readAt: '2026-12-15T14:15:00Z',
      color: 'rgba(245,190,120,.78)',
      read: readPlusBeauxVillages,
    },
    {
      id: 'ouv-fr-villes-fleuries',
      label: 'Villes et villages fleuris 2022 · communes labellisées (data.gouv.fr)',
      unit: 'communes',
      source:
        'data.gouv.fr (MCP data.gouv.fr : search_datasets, list_dataset_resources, query_resource_data), jeu « Villes et villages fleuris - Janvier 2022 » (Makina Corpus), CSV complet',
      license: 'Licence Ouverte 2.0 (Etalab) — Makina Corpus / data.gouv.fr',
      count: 404,
      bytes: 110732,
      readAt: '2026-12-15T14:15:00Z',
      color: 'rgba(215,230,140,.78)',
      read: readVillesFleuries,
    },
  ]);
})();
