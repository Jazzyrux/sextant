/* ATLAS — couches MCP worldbank (serveur https://worldbank.caseyjhand.com/mcp).
 *
 * Le MCP expose 9 outils sans clé (dont worldbank_get_data, worldbank_search_indicators).
 * Cinq indicateurs complets de la Banque mondiale sont branchés en plus de la
 * population déjà présente dans open-bases.js :
 * - PIB par habitant (NY.GDP.PCAP.CD, dollars courants) ;
 * - espérance de vie à la naissance (SP.DYN.LE00.IN, années) ;
 * - taux de chômage (SL.UEM.TOTL.ZS, % de la population active) ;
 * - inflation des prix à la consommation (FP.CPI.TOTL.ZG, % annuel) ;
 * - dépenses courantes de santé (SH.XPD.CHEX.GD.ZS, % du PIB).
 * Chaque couche lit toutes les pages de l'indicateur (per_page=20000), garde
 * la dernière valeur non nulle de chaque pays et pose le point du pays publié
 * par l'API pays de la Banque mondiale.
 */
(function () {
  'use strict';
  const mcp = window.ATLAS_MCP_BASES;
  if (!mcp) return;

  const COUNTRIES_URL = 'https://api.worldbank.org/v2/country?format=json&per_page=400';
  const INDICATOR_URL = 'https://api.worldbank.org/v2/country/all/indicator/';

  let placesPromise = null;
  function readPlaces() {
    if (!placesPromise) {
      placesPromise = mcp.json(COUNTRIES_URL, { cache: 'force-cache' }).then((payload) => {
        const rows = Array.isArray(payload) && Array.isArray(payload[1]) ? payload[1] : [];
        const places = new Map();
        for (const row of rows) {
          const lat = Number(row.latitude);
          const lon = Number(row.longitude);
          if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) continue;
          if (row.region && row.region.value === 'Aggregates') continue;
          places.set(String(row.id), {
            lat,
            lon,
            name: row.name || row.id,
            region: (row.region && row.region.value) || '',
            income: (row.incomeLevel && row.incomeLevel.value) || '',
          });
        }
        return { places, total: rows.length };
      });
    }
    return placesPromise;
  }

  async function readIndicator(code) {
    const rows = [];
    let pages = 1;
    for (let page = 1; page <= pages && page <= 60; page += 1) {
      const payload = await mcp.json(
        `${INDICATOR_URL}${encodeURIComponent(code)}?format=json&per_page=20000&page=${page}`,
        { cache: 'force-cache' },
      );
      pages = Number(payload && payload[0] && payload[0].pages) || 1;
      if (payload && Array.isArray(payload[1])) rows.push(...payload[1]);
      if (!payload || !Array.isArray(payload[1]) || !payload[1].length) break;
    }
    const latest = new Map();
    for (const row of rows) {
      if (!row || row.value === null || row.value === undefined || row.value === '') continue;
      const value = Number(row.value);
      if (!Number.isFinite(value)) continue;
      const iso3 = String(row.countryiso3code || (row.country && row.country.id) || '');
      if (!iso3) continue;
      const year = Number(row.date);
      const kept = latest.get(iso3);
      if (!kept || year > kept.year) latest.set(iso3, { year, value, code: iso3 });
    }
    return { rows, latest };
  }

  async function readWorldBankSeries(code, options) {
    const [{ places, total }, { rows, latest }] = await Promise.all([readPlaces(), readIndicator(code)]);
    const records = [];
    let minYear = Infinity;
    let maxYear = -Infinity;
    for (const [iso3, reading] of latest) {
      const place = places.get(iso3);
      if (!place) continue;
      minYear = Math.min(minYear, reading.year);
      maxYear = Math.max(maxYear, reading.year);
      records.push({
        lat: place.lat,
        lon: place.lon,
        count: reading.value,
        value: reading.value,
        iso3,
        year: reading.year,
        label: `${place.name} · ${options.format(reading.value)} ${options.unit} (${reading.year})`,
        region: place.region,
        income: place.income,
      });
    }
    return {
      kind: 'points',
      records,
      count: records.length,
      derived: {
        method:
          'point du pays publié par l’API pays de la Banque mondiale (latitude et longitude) ; dernière valeur non nulle de l’indicateur, toutes pages lues',
        placed: records.length,
        total: rows.length,
        note: `${records.length} pays sur ${total} entités Banque mondiale (hors agrégats) · ${rows.length} valeurs pays-année lues · dernière valeur par pays (${minYear}-${maxYear}) · ${options.title}`,
      },
    };
  }

  const fmtInt = (value) => Math.round(value).toLocaleString('fr-FR');
  const fmtOne = (value) => Number(value).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  mcp.register([
    {
      id: 'ouv-monde-pib-habitant',
      label: 'PIB par habitant · pays du monde (Banque mondiale)',
      unit: 'pays',
      source:
        'MCP worldbank (worldbank_get_data), API ouverte WDI de la Banque mondiale, indicateur NY.GDP.PCAP.CD (PIB par habitant, dollars US courants), toutes les pages ; points de l’API pays',
      license: 'Banque mondiale — données ouvertes CC BY 4.0',
      count: 209,
      bytes: 3777777,
      readAt: '2026-12-15T12:55:00Z',
      color: 'rgba(157,214,140,.82)',
      read: () =>
        readWorldBankSeries('NY.GDP.PCAP.CD', {
          title: 'PIB par habitant en dollars US courants',
          unit: '$ US/hab.',
          format: fmtInt,
        }),
    },
    {
      id: 'ouv-monde-esperance-vie',
      label: 'Espérance de vie à la naissance · pays du monde (Banque mondiale)',
      unit: 'pays',
      source:
        'MCP worldbank (worldbank_get_data), API ouverte WDI de la Banque mondiale, indicateur SP.DYN.LE00.IN (espérance de vie à la naissance, années), toutes les pages ; points de l’API pays',
      license: 'Banque mondiale — données ouvertes CC BY 4.0',
      count: 211,
      bytes: 3893178,
      readAt: '2026-12-15T12:55:00Z',
      color: 'rgba(160,200,245,.82)',
      read: () =>
        readWorldBankSeries('SP.DYN.LE00.IN', {
          title: 'espérance de vie à la naissance en années',
          unit: 'ans',
          format: fmtOne,
        }),
    },
    {
      id: 'ouv-monde-chomage',
      label: 'Taux de chômage · pays du monde (Banque mondiale)',
      unit: 'pays',
      source:
        'MCP worldbank (worldbank_get_data), API ouverte WDI de la Banque mondiale, indicateur SL.UEM.TOTL.ZS (chômage, % de la population active, estimation OIT), toutes les pages ; points de l’API pays',
      license: 'Banque mondiale — données ouvertes CC BY 4.0',
      count: 185,
      bytes: 33798,
      readAt: '2026-12-15T13:20:00Z',
      color: 'rgba(240,170,150,.82)',
      read: () =>
        readWorldBankSeries('SL.UEM.TOTL.ZS', {
          title: 'taux de chômage en % de la population active',
          unit: '%',
          format: fmtOne,
        }),
    },
    {
      id: 'ouv-monde-inflation',
      label: 'Inflation des prix à la consommation · pays du monde (Banque mondiale)',
      unit: 'pays',
      source:
        'MCP worldbank (worldbank_get_data), API ouverte WDI de la Banque mondiale, indicateur FP.CPI.TOTL.ZG (inflation des prix à la consommation, % annuel), toutes les pages ; points de l’API pays',
      license: 'Banque mondiale — données ouvertes CC BY 4.0',
      count: 190,
      bytes: 38918,
      readAt: '2026-12-15T13:20:00Z',
      color: 'rgba(245,205,140,.82)',
      read: () =>
        readWorldBankSeries('FP.CPI.TOTL.ZG', {
          title: 'inflation des prix à la consommation en % annuel',
          unit: '%',
          format: fmtOne,
        }),
    },
    {
      id: 'ouv-monde-depenses-sante',
      label: 'Dépenses de santé · pays du monde (Banque mondiale)',
      unit: 'pays',
      source:
        'MCP worldbank (worldbank_get_data), API ouverte WDI de la Banque mondiale, indicateur SH.XPD.CHEX.GD.ZS (dépenses courantes de santé, % du PIB), toutes les pages ; points de l’API pays',
      license: 'Banque mondiale — données ouvertes CC BY 4.0',
      count: 192,
      bytes: 38296,
      readAt: '2026-12-15T13:20:00Z',
      color: 'rgba(190,190,245,.82)',
      read: () =>
        readWorldBankSeries('SH.XPD.CHEX.GD.ZS', {
          title: 'dépenses courantes de santé en % du PIB',
          unit: '% du PIB',
          format: fmtOne,
        }),
    },
  ]);
})();
