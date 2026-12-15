/* ATLAS — couches MCP open-meteo (serveur https://open-meteo.caseyjhand.com/mcp).
 *
 * Le MCP expose 11 outils sans clé, dont openmeteo_search_locations et
 * openmeteo_get_forecast. Les deux couches lisent l'API publique Open-Meteo
 * sous-jacente en lots de 400 points (limite mesurée : 500 points par requête,
 * HTTP 414 à 1 000) :
 * - France : toutes les communes de 25 000 habitants ou plus, au centre
 *   communal publié par l'API géo (376 communes sur 34 969) ;
 * - monde : toutes les capitales des pays membres de la Banque mondiale
 *   (211 capitales avec coordonnées) ;
 * pour chacune : température, temps, vent, pluie et prévision du jour.
 * Aucun plafond : tous les lots sont lus.
 */
(function () {
  'use strict';
  const mcp = window.ATLAS_MCP_BASES;
  if (!mcp) return;

  const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
  const CURRENT = 'temperature_2m,weather_code,wind_speed_10m,precipitation';
  const DAILY = 'temperature_2m_max,temperature_2m_min,precipitation_sum';
  const CHUNK = 400;
  const WEATHER = {
    0: 'Ciel dégagé',
    1: 'Principalement dégagé',
    2: 'Partiellement nuageux',
    3: 'Couvert',
    45: 'Brouillard',
    48: 'Brouillard givrant',
    51: 'Bruine légère',
    53: 'Bruine modérée',
    55: 'Bruine dense',
    56: 'Bruine verglaçante faible',
    57: 'Bruine verglaçante dense',
    61: 'Pluie faible',
    63: 'Pluie modérée',
    65: 'Pluie forte',
    66: 'Pluie verglaçante faible',
    67: 'Pluie verglaçante forte',
    71: 'Neige faible',
    73: 'Neige modérée',
    75: 'Neige forte',
    77: 'Grains de neige',
    80: 'Averses faibles',
    81: 'Averses modérées',
    82: 'Averses violentes',
    85: 'Averses de neige faibles',
    86: 'Averses de neige fortes',
    95: 'Orage',
    96: 'Orage avec grêle faible',
    99: 'Orage avec grêle forte',
  };

  const weatherLabel = (code) => WEATHER[code] || `Temps code ${code}`;
  const round1 = (value) => Math.round(Number(value) * 10) / 10;
  const round2 = (value) => Math.round(Number(value) * 100) / 100;

  /** Open-Meteo limite à 600 points par minute et par IP : on attend et on
   * refait le lot si HTTP 429 (Retry-After), au lieu de tronquer la couche. */
  async function fetchForecastPage(url) {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const res = await fetch(url, { cache: 'no-cache', headers: { accept: 'application/json' } });
      if (res.ok) return res.json();
      if (res.status === 429) {
        const wait = Number(res.headers.get('retry-after')) || 60;
        await new Promise((resolve) => setTimeout(resolve, Math.min(wait + 1, 90) * 1000));
        continue;
      }
      throw new Error(`HTTP ${res.status} sur ${url}`);
    }
    throw new Error(`Open-Meteo : quota de points toujours atteint sur ${url}`);
  }

  /**
   * Interroge Open-Meteo par lots de 400 points, dans l'ordre des points.
   * Renvoie un résultat par point demandé, avec le point de grille du modèle.
   */
  async function readForecast(points) {
    const out = [];
    for (let start = 0; start < points.length; start += CHUNK) {
      const slice = points.slice(start, start + CHUNK);
      const lat = slice.map((p) => p.lat.toFixed(4)).join(',');
      const lon = slice.map((p) => p.lon.toFixed(4)).join(',');
      const url =
        `${FORECAST_URL}?latitude=${lat}&longitude=${lon}` +
        `&current=${CURRENT}&daily=${DAILY}&forecast_days=1&timezone=auto`;
      const rows = await fetchForecastPage(url);
      if (!Array.isArray(rows)) throw new Error('Open-Meteo : réponse inattendue');
      if (rows.length < slice.length) {
        throw new Error(`Open-Meteo : ${rows.length} résultats pour ${slice.length} points`);
      }
      for (let i = 0; i < slice.length; i += 1) {
        const row = rows[i];
        const current = row && row.current;
        const daily = row && row.daily;
        if (!current || !Number.isFinite(Number(current.temperature_2m))) continue;
        const code = Number(current.weather_code);
        out.push({
          point: slice[i],
          modelLat: Number(row.latitude),
          modelLon: Number(row.longitude),
          timezone: row.timezone || '',
          time: current.time || '',
          temperature: round1(current.temperature_2m),
          weatherCode: Number.isFinite(code) ? code : null,
          weather: Number.isFinite(code) ? weatherLabel(code) : 'Temps inconnu',
          wind: Number.isFinite(Number(current.wind_speed_10m)) ? round1(current.wind_speed_10m) : null,
          precipitation: Number.isFinite(Number(current.precipitation)) ? round2(current.precipitation) : null,
          max: daily && Number.isFinite(Number(daily.temperature_2m_max && daily.temperature_2m_max[0]))
            ? round1(daily.temperature_2m_max[0])
            : null,
          min: daily && Number.isFinite(Number(daily.temperature_2m_min && daily.temperature_2m_min[0]))
            ? round1(daily.temperature_2m_min[0])
            : null,
          rain: daily && Number.isFinite(Number(daily.precipitation_sum && daily.precipitation_sum[0]))
            ? round1(daily.precipitation_sum[0])
            : null,
        });
      }
    }
    return out;
  }

  function toRecord(item, baseRecord) {
    const p = item.point;
    const details = [
      `${item.temperature.toFixed(1)} °C · ${item.weather}`,
      item.wind != null ? `vent ${item.wind.toFixed(0)} km/h` : null,
      item.min != null && item.max != null ? `min ${item.min.toFixed(1)} / max ${item.max.toFixed(1)} °C` : null,
      item.rain != null ? `pluie ${item.rain.toFixed(1)} mm` : null,
    ].filter(Boolean);
    return {
      ...baseRecord,
      lat: p.lat,
      lon: p.lon,
      value: item.temperature,
      label: `${p.label} · ${details.join(' · ')}`,
      temperature: item.temperature,
      weather: item.weather,
      weatherCode: item.weatherCode,
      wind: item.wind,
      precipitation: item.precipitation,
      min: item.min,
      max: item.max,
      rain: item.rain,
      time: item.time,
      timezone: item.timezone,
      modelLat: item.modelLat,
      modelLon: item.modelLon,
    };
  }

  async function readOpenMeteoFrance() {
    const all = await mcp.communes();
    const communes = all.records.filter((c) => c.population >= 25000);
    const points = communes.map((c) => ({
      lat: c.lat,
      lon: c.lon,
      label: `${c.label}${c.departement ? ` (${c.departement})` : ''}`,
      code: c.code,
      departement: c.departement,
      population: c.population,
    }));
    const forecast = await readForecast(points);
    const records = forecast.map((item) =>
      toRecord(item, {
        code: item.point.code,
        departement: item.point.departement,
        population: item.point.population,
        count: item.point.population,
      }),
    );
    return {
      kind: 'points',
      records,
      count: records.length,
      derived: {
        method:
          'centre communal publié par l’API géo (geo.api.gouv.fr), météo Open-Meteo interpolée au point (point de grille du modèle conservé dans modelLat/modelLon)',
        placed: records.length,
        total: all.total,
        note: `${records.length} communes de 25 000 habitants ou plus sur ${all.total} communes · ${all.records.length} centres valides · température, temps, vent, pluie et prévision du jour Open-Meteo · quota API 600 points/min respecté`,
      },
    };
  }

  async function readOpenMeteoMonde() {
    const raw = await mcp.json('https://api.worldbank.org/v2/country?format=json&per_page=400', { cache: 'force-cache' });
    const rows = Array.isArray(raw) && Array.isArray(raw[1]) ? raw[1] : [];
    const capitals = rows.filter(
      (row) =>
        row &&
        row.capitalCity &&
        row.region &&
        row.region.value !== 'Aggregates' &&
        Number.isFinite(Number(row.latitude)) &&
        Number.isFinite(Number(row.longitude)),
    );
    const points = capitals.map((row) => ({
      lat: Number(row.latitude),
      lon: Number(row.longitude),
      label: `${row.capitalCity} · ${row.name}`,
      countryCode: row.id || '',
      iso2: row.iso2Code || '',
      country: row.name || '',
      capital: row.capitalCity,
      region: row.region && row.region.value ? row.region.value : '',
    }));
    const forecast = await readForecast(points);
    const records = forecast.map((item) =>
      toRecord(item, {
        countryCode: item.point.countryCode,
        iso2: item.point.iso2,
        country: item.point.country,
        capital: item.point.capital,
        region: item.point.region,
        count: 1,
      }),
    );
    return {
      kind: 'points',
      records,
      count: records.length,
      derived: {
        method:
          'coordonnées de capitalCity publiées par l’API pays de la Banque mondiale, météo Open-Meteo interpolée au point (point de grille du modèle conservé dans modelLat/modelLon)',
        placed: records.length,
        total: capitals.length,
        note: `${records.length} capitales sur ${rows.length} entités Banque mondiale (hors agrégats) · température, temps, vent, pluie et prévision du jour Open-Meteo`,
      },
    };
  }

  mcp.register([
    {
      id: 'ouv-fr-meteo-communes',
      label: 'Météo actuelle et prévision du jour · communes de France (Open-Meteo)',
      unit: 'communes',
      source:
        'MCP open-meteo (openmeteo_search_locations, openmeteo_get_forecast), API publique Open-Meteo forecast en lots de 400 points ; centres communaux geo.api.gouv.fr',
      license: 'Open-Meteo — attribution requise (données CC BY 4.0) ; centres communaux Etalab',
      count: 376,
      bytes: 268115,
      readAt: '2026-12-15T12:45:00Z',
      color: 'rgba(255,205,120,.82)',
      read: readOpenMeteoFrance,
    },
    {
      id: 'ouv-monde-meteo-capitales',
      label: 'Météo actuelle et prévision du jour · capitales du monde (Open-Meteo)',
      unit: 'capitales',
      source:
        'MCP open-meteo (openmeteo_search_locations, openmeteo_get_forecast), API publique Open-Meteo forecast en un lot ; coordonnées de capitalCity de l’API pays Banque mondiale',
      license: 'Open-Meteo — attribution requise (données CC BY 4.0) ; Banque mondiale CC BY 4.0',
      count: 211,
      bytes: 151205,
      readAt: '2026-12-15T12:45:00Z',
      color: 'rgba(255,170,130,.82)',
      read: readOpenMeteoMonde,
    },
  ]);
})();
