/* ATLAS — couches MCP eurostat (serveur https://eurostat.caseyjhand.com/mcp).
 *
 * Le MCP expose 8 outils sans clé (dont eurostat_search_datasets et
 * eurostat_get_dataset_info). Cinq couches complètes sont lues dans l'API
 * Eurostat (JSON-stat 2.0) et jointes aux contours NUTS 2024 de GISCO :
 * - France : population au 1er janvier 2024 des 101 régions NUTS 3
 *   (demo_r_pjanaggr3, sexe T, âge TOTAL) ;
 * - Europe NUTS 2 : PIB 2024 total (nama_10r_2gdp, MIO_EUR), PIB par habitant
 *   2024 (EUR_HAB), taux de chômage 2024 (lfst_r_lfu3rt, sexe T, âge 15-74,
 *   niveau d'études TOTAL, %) et cheptel bovin 2024 (apro_mt_ls_r, bovins
 *   vivants A2000, milliers de têtes). Les régions sans valeur publiée sont
 *   comptées dans la fiche.
 * Le JSON-stat est décodé par indice de dimension ; aucun plafond.
 */
(function () {
  'use strict';
  const mcp = window.ATLAS_MCP_BASES;
  if (!mcp) return;

  const POP_URL =
    'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/demo_r_pjanaggr3' +
    '?format=JSON&lang=EN&sex=T&age=TOTAL&time=2024';
  const GDP_URL =
    'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/nama_10r_2gdp' +
    '?format=JSON&lang=EN&unit=MIO_EUR&time=2024';
  const GDPH_URL =
    'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/nama_10r_2gdp' +
    '?format=JSON&lang=EN&unit=EUR_HAB&time=2024';
  const UNEMP_URL =
    'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/lfst_r_lfu3rt' +
    '?format=JSON&lang=EN&sex=T&age=Y15-74&unit=PC&isced11=TOTAL&time=2024';
  const BOVINE_URL =
    'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/apro_mt_ls_r' +
    '?format=JSON&lang=EN&animals=A2000&unit=THS_HD&time=2024';
  const NUTS3_URL =
    'https://gisco-services.ec.europa.eu/distribution/v2/nuts/geojson/NUTS_RG_20M_2024_4326_LEVL_3.geojson';
  const NUTS2_URL =
    'https://gisco-services.ec.europa.eu/distribution/v2/nuts/geojson/NUTS_RG_20M_2024_4326_LEVL_2.geojson';

  /** L'API Eurostat renvoie parfois un HTTP 500 EJB transitoire : on réessaie. */
  async function fetchEurostat(url, attempts = 4) {
    let lastError;
    for (let i = 0; i < attempts; i += 1) {
      const res = await fetch(url, { cache: 'no-cache', headers: { accept: 'application/json' } });
      if (res.ok) return res.json();
      lastError = new Error(`HTTP ${res.status} sur ${url}`);
      if (res.status < 500 && res.status !== 429) throw lastError;
      await new Promise((resolve) => setTimeout(resolve, 800 * (i + 1)));
    }
    throw lastError;
  }

  const fmtInt = (value) => Math.round(value).toLocaleString('fr-FR');
  const fmtDec = (value) =>
    Number(value).toLocaleString('fr-FR', { maximumFractionDigits: 1 });

  /**
   * Décode un jeu JSON-stat 2.0 filtré sur une seule valeur pour chaque
   * dimension sauf `geo`. Renvoie une Map code géographique -> valeur.
   */
  function geoValues(dataset) {
    const ids = dataset.id || [];
    const size = dataset.size || [];
    const geoDimension = ids.indexOf('geo');
    const category = dataset.dimension && dataset.dimension.geo && dataset.dimension.geo.category;
    const index = category && category.index;
    const labels = (category && category.label) || {};
    const positions = {};
    if (geoDimension < 0 || !index) return { values: new Map(), labels };
    if (Array.isArray(index)) index.forEach((code, i) => { positions[code] = i; });
    else Object.keys(index).forEach((code) => { positions[code] = Number(index[code]); });
    const strides = size.map((_, i) => size.slice(i + 1).reduce((a, b) => a * b, 1));
    const values = dataset.value || {};
    const out = new Map();
    for (const code of Object.keys(positions)) {
      let flat = 0;
      for (let i = 0; i < ids.length; i += 1) {
        const pos = i === geoDimension ? positions[code] : 0;
        flat += pos * (strides[i] || 1);
      }
      const raw = Array.isArray(values) ? values[flat] : values[String(flat)];
      if (raw !== undefined && raw !== null && Number.isFinite(Number(raw))) out.set(code, Number(raw));
    }
    return { values: out, labels };
  }

  function polygonRecords(collection, values, options) {
    const features = (collection && collection.features) || [];
    const records = [];
    let missing = 0;
    let totalFeatures = 0;
    for (const feature of features) {
      const props = feature && feature.properties ? feature.properties : {};
      const code = String(props.NUTS_ID || '');
      if (options.filter && !options.filter(code, props)) continue;
      totalFeatures += 1;
      const value = values.get(code);
      if (!Number.isFinite(value)) {
        missing += 1;
        continue;
      }
      const parts = mcp.pathsOf(feature.geometry);
      if (!parts.length) {
        missing += 1;
        continue;
      }
      const name = String(props.NUTS_NAME || props.NAME_LATN || code).trim();
      records.push(options.record({ code, name, props, value, parts }));
    }
    return { records, missing, totalFeatures };
  }

  async function readEurostatFranceNuts3() {
    const dataset = await fetchEurostat(POP_URL);
    const { values } = geoValues(dataset);
    const collection = await fetchEurostat(NUTS3_URL);
    const { records, missing, totalFeatures } = polygonRecords(collection, values, {
      filter: (code) => code.startsWith('FR'),
      record: ({ code, name, value, parts }) => ({
        parts,
        code,
        name,
        label: `${name} · ${fmtInt(value)} habitants`,
        count: value,
        value,
        level: 'NUTS 3',
        country: 'FR',
        year: 2024,
      }),
    });
    return {
      kind: 'polygons',
      records,
      count: records.length,
      missing,
      derived: {
        method:
          'contours NUTS 3 2024 GISCO 20M (NUTS_ID) joints au code géographique Eurostat demo_r_pjanaggr3 (population au 1er janvier 2024, sexe T, âge TOTAL)',
        placed: records.length,
        total: totalFeatures,
        note: `${records.length} régions NUTS 3 françaises sur ${totalFeatures} contours FR · ${missing} sans valeur · population au 1er janvier 2024 (Eurostat, mise à jour ${dataset.updated || 'inconnue'}) · géométrie complète GISCO`,
      },
    };
  }

  async function readEurostatEuropeNuts2() {
    const dataset = await fetchEurostat(GDP_URL);
    const { values } = geoValues(dataset);
    const collection = await fetchEurostat(NUTS2_URL);
    const { records, missing, totalFeatures } = polygonRecords(collection, values, {
      filter: () => true,
      record: ({ code, name, props, value, parts }) => ({
        parts,
        code,
        name,
        label: `${name}${props.CNTR_CODE ? ` (${props.CNTR_CODE})` : ''} · ${fmtDec(value)} M€ de PIB 2024`,
        count: value,
        value,
        unit: 'M€',
        level: 'NUTS 2',
        country: props.CNTR_CODE || '',
        year: 2024,
      }),
    });
    return {
      kind: 'polygons',
      records,
      count: records.length,
      missing,
      derived: {
        method:
          'contours NUTS 2 2024 GISCO 20M (NUTS_ID) joints au code géographique Eurostat nama_10r_2gdp (PIB aux prix courants du marché 2024, unité MIO_EUR)',
        placed: records.length,
        total: totalFeatures,
        note: `${records.length} régions NUTS 2 avec PIB 2024 sur ${totalFeatures} contours · ${missing} sans valeur · PIB en millions d’euros (Eurostat, mise à jour ${dataset.updated || 'inconnue'}) · géométrie complète GISCO`,
      },
    };
  }

  /** Couche NUTS 2 Europe générique : un jeu Eurostat filtré + contours GISCO. */
  async function readEurostatNuts2(url, options) {
    const dataset = await fetchEurostat(url);
    const { values } = geoValues(dataset);
    const collection = await fetchEurostat(NUTS2_URL);
    const { records, missing, totalFeatures } = polygonRecords(collection, values, {
      filter: () => true,
      record: ({ code, name, props, value, parts }) =>
        options.record({ code, name, props, value, parts, fmtInt, fmtDec }),
    });
    return {
      kind: 'polygons',
      records,
      count: records.length,
      missing,
      derived: {
        method:
          `contours NUTS 2 2024 GISCO 20M (NUTS_ID) joints au code géographique Eurostat ${options.dataset} (${options.method})`,
        placed: records.length,
        total: totalFeatures,
        note: `${records.length} régions NUTS 2 avec valeur sur ${totalFeatures} contours · ${missing} sans valeur · ${options.title} (Eurostat, mise à jour ${dataset.updated || 'inconnue'}) · géométrie complète GISCO`,
      },
    };
  }

  mcp.register([
    {
      id: 'ouv-fr-population-nuts3',
      label: 'Population par région NUTS 3 · France (Eurostat)',
      unit: 'régions NUTS 3',
      source:
        'MCP eurostat (eurostat_search_datasets, eurostat_get_dataset_info), jeu demo_r_pjanaggr3 (population au 1er janvier 2024, sexe T, âge TOTAL) ; contours GISCO NUTS 20M 2024 niveau 3',
      license: 'Union européenne — Eurostat / GISCO, réutilisation CC BY 4.0 (attribution)',
      count: 101,
      bytes: 1670116,
      readAt: '2026-12-15T12:50:00Z',
      color: 'rgba(129,230,191,.78)',
      read: readEurostatFranceNuts3,
    },
    {
      id: 'ouv-europe-pib-nuts2',
      label: 'PIB 2024 par région NUTS 2 · Europe (Eurostat)',
      unit: 'régions NUTS 2',
      source:
        'MCP eurostat (eurostat_search_datasets, eurostat_get_dataset_info), jeu nama_10r_2gdp (PIB aux prix courants 2024, unité MIO_EUR) ; contours GISCO NUTS 20M 2024 niveau 2',
      license: 'Union européenne — Eurostat / GISCO, réutilisation CC BY 4.0 (attribution)',
      count: 276,
      bytes: 702107,
      readAt: '2026-12-15T12:50:00Z',
      color: 'rgba(242,191,117,.78)',
      read: readEurostatEuropeNuts2,
    },
    {
      id: 'ouv-europe-pib-habitant-nuts2',
      label: 'PIB par habitant 2024 par région NUTS 2 · Europe (Eurostat)',
      unit: 'régions NUTS 2',
      source:
        'MCP eurostat (eurostat_search_datasets, eurostat_get_dataset_info), jeu nama_10r_2gdp (PIB par habitant aux prix courants 2024, unité EUR_HAB) ; contours GISCO NUTS 20M 2024 niveau 2',
      license: 'Union européenne — Eurostat / GISCO, réutilisation CC BY 4.0 (attribution)',
      count: 276,
      bytes: 503007,
      readAt: '2026-12-15T13:30:00Z',
      color: 'rgba(250,210,120,.78)',
      read: () =>
        readEurostatNuts2(GDPH_URL, {
          dataset: 'nama_10r_2gdp',
          method: 'PIB par habitant 2024, EUR_HAB',
          title: 'PIB par habitant 2024 en euros courants',
          record: ({ code, name, props, value, parts, fmtInt }) => ({
            parts,
            code,
            name,
            label: `${name}${props.CNTR_CODE ? ` (${props.CNTR_CODE})` : ''} · ${fmtInt(value)} €/hab. (PIB 2024)`,
            count: value,
            value,
            unit: '€/hab.',
            level: 'NUTS 2',
            country: props.CNTR_CODE || '',
            year: 2024,
          }),
        }),
    },
    {
      id: 'ouv-europe-chomage-nuts2',
      label: 'Taux de chômage 2024 par région NUTS 2 · Europe (Eurostat)',
      unit: 'régions NUTS 2',
      source:
        'MCP eurostat (eurostat_search_datasets, eurostat_get_dataset_info), jeu lfst_r_lfu3rt (taux de chômage 2024, sexe T, âge 15-74 ans, niveau d’études TOTAL, unité PC) ; contours GISCO NUTS 20M 2024 niveau 2',
      license: 'Union européenne — Eurostat / GISCO, réutilisation CC BY 4.0 (attribution)',
      count: 287,
      bytes: 539794,
      readAt: '2026-12-15T13:30:00Z',
      color: 'rgba(235,145,130,.78)',
      read: () =>
        readEurostatNuts2(UNEMP_URL, {
          dataset: 'lfst_r_lfu3rt',
          method: 'taux de chômage 2024, sexe T, âge Y15-74, isced11 TOTAL, unité PC',
          title: 'taux de chômage 2024 en % de la population active',
          record: ({ code, name, props, value, parts, fmtDec }) => ({
            parts,
            code,
            name,
            label: `${name}${props.CNTR_CODE ? ` (${props.CNTR_CODE})` : ''} · ${fmtDec(value)} % de chômage 2024`,
            count: value,
            value,
            unit: '%',
            level: 'NUTS 2',
            country: props.CNTR_CODE || '',
            year: 2024,
          }),
        }),
    },
    {
      id: 'ouv-europe-bovins-nuts2',
      label: 'Cheptel bovin 2024 par région NUTS 2 · Europe (Eurostat)',
      unit: 'régions NUTS 2',
      source:
        'MCP eurostat (eurostat_search_datasets, eurostat_get_dataset_info), jeu apro_mt_ls_r (animaux vivants bovins A2000, milliers de têtes THS_HD, 2024) ; contours GISCO NUTS 20M 2024 niveau 2',
      license: 'Union européenne — Eurostat / GISCO, réutilisation CC BY 4.0 (attribution)',
      count: 257,
      bytes: 475353,
      readAt: '2026-12-15T13:30:00Z',
      color: 'rgba(160,215,165,.78)',
      read: () =>
        readEurostatNuts2(BOVINE_URL, {
          dataset: 'apro_mt_ls_r',
          method: 'cheptel bovin vivant 2024, animals A2000, unité THS_HD',
          title: 'cheptel bovin 2024 en milliers de têtes',
          record: ({ code, name, props, value, parts, fmtInt }) => ({
            parts,
            code,
            name,
            label: `${name}${props.CNTR_CODE ? ` (${props.CNTR_CODE})` : ''} · ${fmtInt(value)} milliers de bovins (2024)`,
            count: value,
            value,
            unit: 'milliers de têtes',
            level: 'NUTS 2',
            country: props.CNTR_CODE || '',
            year: 2024,
          }),
        }),
    },
  ]);
})();
