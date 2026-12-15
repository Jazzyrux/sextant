/* ATLAS — couches MCP open-meteo (serveur https://open-meteo.caseyjhand.com/mcp).
 *
 * Le MCP expose 11 outils sans clé (dont openmeteo_search_locations,
 * openmeteo_get_forecast, openmeteo_get_historical, openmeteo_get_air_quality
 * et openmeteo_get_marine). Cinq couches lisent les API publiques Open-Meteo
 * sous-jacentes par fenêtres de 60 s respectant le quota mesuré (600 points/min
 * par IP, coût 1 par point ; lot max 500 points, HTTP 414 à 1 000) :
 * - France : toutes les communes de 5 000 habitants ou plus, au centre
 *   communal publié par l'API géo (2 280 communes sur 34 969) ;
 * - monde : toutes les capitales des pays membres de la Banque mondiale
 *   (211 capitales avec coordonnées) ;
 * - qualité de l'air actuelle et météo marine actuelle de ces capitales ;
 * - température moyenne 2024 des communes françaises de 25 000 habitants ou plus
 *   (archive historique, année entière lue).
 * Aucun plafond : tous les lots sont lus.
 */
(function () {
  'use strict';
  const mcp = window.ATLAS_MCP_BASES;
  if (!mcp) return;

  const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
  const ARCHIVE_URL = 'https://archive-api.open-meteo.com/v1/archive';
  const AIR_URL = 'https://air-quality-api.open-meteo.com/v1/air-quality';
  const MARINE_URL = 'https://marine-api.open-meteo.com/v1/marine';
  const CURRENT = 'temperature_2m,weather_code,wind_speed_10m,precipitation';
  const DAILY = 'temperature_2m_max,temperature_2m_min,precipitation_sum';
  const MAX_BATCH = 500;
  const WINDOW_BUDGET = 590;
  const WINDOW_MS = 61000;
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
   * Interroge Open-Meteo par fenêtres de 60 s : au plus 590 points par fenêtre,
   * lots de 500 points au plus (ex. 500 + 90). Aucun point n'est coupé : on
   * attend la fenêtre suivante plutôt que de dépasser le quota.
   * Renvoie un résultat par point demandé, avec le point de grille du modèle.
   */
  async function readForecast(points) {
    const out = [];
    let windowStart = Date.now();
    let used = 0;
    let windows = 1;
    let batches = 0;
    let index = 0;
    while (index < points.length) {
      if (Date.now() - windowStart >= WINDOW_MS) {
        windowStart = Date.now();
        used = 0;
      }
      const room = WINDOW_BUDGET - used;
      const count = Math.min(points.length - index, MAX_BATCH, room);
      if (count <= 0) {
        const wait = windowStart + WINDOW_MS - Date.now();
        if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
        windowStart = Date.now();
        used = 0;
        windows += 1;
        continue;
      }
      const slice = points.slice(index, index + count);
      const lat = slice.map((p) => p.lat.toFixed(4)).join(',');
      const lon = slice.map((p) => p.lon.toFixed(4)).join(',');
      const url =
        `${FORECAST_URL}?latitude=${lat}&longitude=${lon}` +
        `&current=${CURRENT}&daily=${DAILY}&forecast_days=1&timezone=auto`;
      const rows = await fetchForecastPage(url);
      used += count;
      batches += 1;
      index += count;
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
    return { out, windows, batches };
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
    const communes = all.records.filter((c) => c.population >= 5000);
    const points = communes.map((c) => ({
      lat: c.lat,
      lon: c.lon,
      label: `${c.label}${c.departement ? ` (${c.departement})` : ''}`,
      code: c.code,
      departement: c.departement,
      population: c.population,
    }));
    const { out: forecast, windows, batches } = await readForecast(points);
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
        note: `${records.length} communes de 5 000 habitants ou plus sur ${all.total} communes · ${all.records.length} centres valides · ${batches} lots sur ${windows} fenêtres de 60 s (quota 600 points/min respecté) · température, temps, vent, pluie et prévision du jour Open-Meteo`,
      },
    };
  }

  async function readCapitals() {
    const raw = await mcp.json('https://api.worldbank.org/v2/country?format=json&per_page=400', { cache: 'force-cache' });
    const rows = Array.isArray(raw) && Array.isArray(raw[1]) ? raw[1] : [];
    const named = rows.filter(
      (row) => row && row.capitalCity && row.region && row.region.value !== 'Aggregates',
    );
    const capitals = named.filter((row) => {
      if (row.latitude === '' || row.latitude === null || row.longitude === '' || row.longitude === null) return false;
      const lat = Number(row.latitude);
      const lon = Number(row.longitude);
      return Number.isFinite(lat) && Number.isFinite(lon) && !(lat === 0 && lon === 0);
    });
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
    return { points, entityCount: rows.length, namedCount: named.length };
  }

  /** Lit un lot de points (500 au plus) et renvoie chaque point avec sa ligne. */
  async function fetchPointRows(points, buildUrl) {
    const paired = [];
    for (let start = 0; start < points.length; start += MAX_BATCH) {
      const slice = points.slice(start, start + MAX_BATCH);
      const rows = await fetchForecastPage(buildUrl(slice));
      const list = Array.isArray(rows) ? rows : [rows];
      if (list.length < slice.length) {
        throw new Error(`Open-Meteo : ${list.length} résultats pour ${slice.length} points`);
      }
      for (let i = 0; i < slice.length; i += 1) paired.push({ point: slice[i], row: list[i] });
    }
    return paired;
  }

  async function readOpenMeteoMonde() {
    const { points, entityCount, namedCount } = await readCapitals();
    const { out: forecast } = await readForecast(points);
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
        total: points.length,
        note: `${records.length} capitales géolocalisées sur ${namedCount} capitales publiées (${entityCount} entités Banque mondiale, hors agrégats) · ${namedCount - points.length} capitales sans latitude/longitude publiée exclues · température, temps, vent, pluie et prévision du jour Open-Meteo`,
      },
    };
  }

  const AQI_LEVELS = [
    [20, 'bon'],
    [40, 'moyen'],
    [60, 'dégradé'],
    [80, 'mauvais'],
    [100, 'très mauvais'],
  ];
  const aqiLabel = (aqi) => {
    for (const [limit, text] of AQI_LEVELS) if (aqi <= limit) return text;
    return 'extrêmement mauvais';
  };
  const finiteOrNull = (value) => (value !== null && value !== undefined && Number.isFinite(Number(value)) ? Number(value) : null);

  async function readOpenMeteoAirQuality() {
    const { points, entityCount, namedCount } = await readCapitals();
    const pairs = await fetchPointRows(
      points,
      (slice) =>
        `${AIR_URL}?latitude=${slice.map((p) => p.lat.toFixed(4)).join(',')}` +
        `&longitude=${slice.map((p) => p.lon.toFixed(4)).join(',')}` +
        '&current=european_aqi,pm10,pm2_5,ozone,nitrogen_dioxide&timezone=auto',
    );
    const records = [];
    let missing = 0;
    for (const { point, row } of pairs) {
      const current = row && row.current;
      const aqi = current ? finiteOrNull(current.european_aqi) : null;
      if (aqi === null) {
        missing += 1;
        continue;
      }
      const pm10 = finiteOrNull(current.pm10);
      const pm25 = finiteOrNull(current.pm2_5);
      const ozone = finiteOrNull(current.ozone);
      const no2 = finiteOrNull(current.nitrogen_dioxide);
      const parts = [`AQI européen ${Math.round(aqi)} (${aqiLabel(aqi)})`];
      if (pm25 !== null) parts.push(`PM2,5 ${round1(pm25)} µg/m³`);
      if (pm10 !== null) parts.push(`PM10 ${round1(pm10)} µg/m³`);
      if (ozone !== null) parts.push(`O₃ ${round1(ozone)} µg/m³`);
      if (no2 !== null) parts.push(`NO₂ ${round1(no2)} µg/m³`);
      records.push({
        lat: point.lat,
        lon: point.lon,
        count: 1,
        value: round1(aqi),
        aqi: round1(aqi),
        pm10: pm10 === null ? null : round1(pm10),
        pm25: pm25 === null ? null : round1(pm25),
        ozone: ozone === null ? null : round1(ozone),
        no2: no2 === null ? null : round1(no2),
        label: `${point.label} · ${parts.join(' · ')}`,
        time: current.time || '',
        timezone: row.timezone || '',
        modelLat: Number(row.latitude),
        modelLon: Number(row.longitude),
        countryCode: point.countryCode,
        iso2: point.iso2,
        country: point.country,
        capital: point.capital,
        region: point.region,
      });
    }
    return {
      kind: 'points',
      records,
      count: records.length,
      derived: {
        method:
          'coordonnées de capitalCity publiées par l’API pays de la Banque mondiale, qualité de l’air Open-Meteo interpolée au point (point de grille conservé dans modelLat/modelLon)',
        placed: records.length,
        total: points.length,
        note: `${records.length} capitales avec indice de qualité de l’air publié sur ${points.length} capitales géolocalisées (${namedCount} capitales publiées dans ${entityCount} entités Banque mondiale, hors agrégats ; ${namedCount - points.length} sans coordonnées exclues) · ${missing} sans valeur publiée par l’API · indice européen AQI, PM10, PM2,5, ozone et NO₂ (Open-Meteo Air Quality) · quota 600 points/min respecté avec attente sur 429`,
      },
    };
  }

  async function readOpenMeteoMarine() {
    const { points, entityCount, namedCount } = await readCapitals();
    const pairs = await fetchPointRows(
      points,
      (slice) =>
        `${MARINE_URL}?latitude=${slice.map((p) => p.lat.toFixed(4)).join(',')}` +
        `&longitude=${slice.map((p) => p.lon.toFixed(4)).join(',')}` +
        '&current=wave_height,wave_period,sea_surface_temperature,ocean_current_velocity&timezone=auto',
    );
    const records = [];
    let missing = 0;
    for (const { point, row } of pairs) {
      const current = row && row.current;
      const wave = current ? finiteOrNull(current.wave_height) : null;
      const sst = current ? finiteOrNull(current.sea_surface_temperature) : null;
      if (wave === null && sst === null) {
        missing += 1;
        continue;
      }
      const period = current ? finiteOrNull(current.wave_period) : null;
      const currentSpeed = current ? finiteOrNull(current.ocean_current_velocity) : null;
      const parts = [];
      if (sst !== null) parts.push(`mer ${round1(sst)} °C`);
      if (wave !== null) parts.push(`vagues ${round2(wave)} m`);
      if (period !== null) parts.push(`période ${round1(period)} s`);
      if (currentSpeed !== null) parts.push(`courant ${round2(currentSpeed)} m/s`);
      records.push({
        lat: point.lat,
        lon: point.lon,
        count: 1,
        value: sst === null ? round2(wave) : round1(sst),
        waveHeight: wave === null ? null : round2(wave),
        wavePeriod: period === null ? null : round1(period),
        seaTemperature: sst === null ? null : round1(sst),
        currentVelocity: currentSpeed === null ? null : round2(currentSpeed),
        label: `${point.label} · ${parts.join(' · ')}`,
        time: current.time || '',
        timezone: row.timezone || '',
        modelLat: Number(row.latitude),
        modelLon: Number(row.longitude),
        countryCode: point.countryCode,
        iso2: point.iso2,
        country: point.country,
        capital: point.capital,
        region: point.region,
      });
    }
    return {
      kind: 'points',
      records,
      count: records.length,
      derived: {
        method:
          'coordonnées de capitalCity publiées par l’API pays de la Banque mondiale, météo marine Open-Meteo interpolée au point (point de grille conservé dans modelLat/modelLon)',
        placed: records.length,
        total: points.length,
        note: `${records.length} capitales littorales avec donnée marine sur ${points.length} capitales géolocalisées (${namedCount} capitales publiées dans ${entityCount} entités Banque mondiale, hors agrégats ; ${namedCount - points.length} sans coordonnées exclues) · ${missing} capitales sans donnée marine publiée (point hors mer pour le modèle Open-Meteo Marine) · hauteur de vague, période, température de surface et courant · quota 600 points/min respecté avec attente sur 429`,
      },
    };
  }

  async function readOpenMeteoHistorical() {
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
    const pairs = await fetchPointRows(
      points,
      (slice) =>
        `${ARCHIVE_URL}?latitude=${slice.map((p) => p.lat.toFixed(4)).join(',')}` +
        `&longitude=${slice.map((p) => p.lon.toFixed(4)).join(',')}` +
        '&start_date=2024-01-01&end_date=2024-12-31&daily=temperature_2m_mean,temperature_2m_max,temperature_2m_min&timezone=auto',
    );
    const records = [];
    let missing = 0;
    let minDays = Infinity;
    let maxDays = 0;
    for (const { point, row } of pairs) {
      const daily = row && row.daily;
      const times = daily && Array.isArray(daily.time) ? daily.time : [];
      const clean = (values) => (Array.isArray(values) ? values.map(Number).filter(Number.isFinite) : []);
      const means = clean(daily && daily.temperature_2m_mean);
      const maxs = clean(daily && daily.temperature_2m_max);
      const mins = clean(daily && daily.temperature_2m_min);
      if (times.length < 365 || means.length < times.length) {
        missing += 1;
        continue;
      }
      const mean = round1(means.reduce((sum, value) => sum + value, 0) / means.length);
      const max = maxs.length ? round1(Math.max(...maxs)) : null;
      const min = mins.length ? round1(Math.min(...mins)) : null;
      minDays = Math.min(minDays, times.length);
      maxDays = Math.max(maxDays, times.length);
      const range = min !== null && max !== null ? `min ${min.toFixed(1)} / max ${max.toFixed(1)} °C` : 'amplitude non publiée';
      records.push({
        lat: point.lat,
        lon: point.lon,
        count: 1,
        value: mean,
        mean,
        min,
        max,
        days: times.length,
        year: 2024,
        label: `${point.label} · moyenne 2024 ${mean.toFixed(1)} °C (${range}, ${times.length} jours)`,
        code: point.code,
        departement: point.departement,
        population: point.population,
        modelLat: Number(row.latitude),
        modelLon: Number(row.longitude),
      });
    }
    return {
      kind: 'points',
      records,
      count: records.length,
      derived: {
        method:
          'centre communal publié par l’API géo (geo.api.gouv.fr), réanalyse historique Open-Meteo Archive lue jour par jour sur l’année 2024 entière (point de grille conservé dans modelLat/modelLon)',
        placed: records.length,
        total: all.total,
        note: `${records.length} communes de 25 000 habitants ou plus sur ${all.total} communes · ${all.records.length} centres valides · ${missing} sans série complète · ${minDays === Infinity ? 0 : minDays}-${maxDays} jours lus par commune (2024 entier, aucune valeur coupée) · température moyenne, minimale et maximale Open-Meteo Historical Archive`,
      },
    };
  }

  mcp.register([
    {
      id: 'ouv-fr-meteo-communes',
      label: 'Météo actuelle et prévision du jour · communes de France (Open-Meteo)',
      unit: 'communes',
      source:
        'MCP open-meteo (openmeteo_search_locations, openmeteo_get_forecast), API publique Open-Meteo forecast lue en fenêtres de 60 s (lots de 500 points au plus, quota mesuré 600 points/min respecté) ; centres communaux geo.api.gouv.fr',
      license: 'Open-Meteo — attribution requise (données CC BY 4.0) ; centres communaux Etalab',
      count: 2280,
      bytes: 1624388,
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
      count: 208,
      bytes: 104799,
      readAt: '2026-12-15T12:45:00Z',
      color: 'rgba(255,170,130,.82)',
      read: readOpenMeteoMonde,
    },
    {
      id: 'ouv-monde-qualite-air-capitales',
      label: 'Qualité de l’air actuelle · capitales du monde (Open-Meteo)',
      unit: 'capitales',
      source:
        'MCP open-meteo (openmeteo_get_air_quality), API publique Open-Meteo Air Quality (indice européen AQI, PM10, PM2,5, ozone, NO₂) ; coordonnées de capitalCity de l’API pays Banque mondiale',
      license: 'Open-Meteo — attribution requise (données CC BY 4.0) ; Banque mondiale CC BY 4.0',
      count: 208,
      bytes: 93843,
      readAt: '2026-12-15T14:00:00Z',
      color: 'rgba(200,160,245,.82)',
      read: readOpenMeteoAirQuality,
    },
    {
      id: 'ouv-monde-mer-capitales',
      label: 'Météo marine actuelle · capitales littorales du monde (Open-Meteo)',
      unit: 'capitales',
      source:
        'MCP open-meteo (openmeteo_get_marine), API publique Open-Meteo Marine (hauteur et période des vagues, température de surface, courant) ; coordonnées de capitalCity de l’API pays Banque mondiale',
      license: 'Open-Meteo — attribution requise (données CC BY 4.0) ; Banque mondiale CC BY 4.0',
      count: 104,
      bytes: 45485,
      readAt: '2026-12-15T14:00:00Z',
      color: 'rgba(120,205,235,.82)',
      read: readOpenMeteoMarine,
    },
    {
      id: 'ouv-fr-temperature-2024-communes',
      label: 'Température moyenne 2024 · communes de France de 25 000 habitants ou plus (Open-Meteo)',
      unit: 'communes',
      source:
        'MCP open-meteo (openmeteo_get_historical), API publique Open-Meteo Historical Archive, série quotidienne du 1er janvier au 31 décembre 2024 (moyenne, minimum, maximum) ; centres communaux geo.api.gouv.fr',
      license: 'Open-Meteo — attribution requise (données CC BY 4.0) ; centres communaux Etalab',
      count: 376,
      bytes: 109665,
      readAt: '2026-12-15T14:00:00Z',
      color: 'rgba(120,190,220,.82)',
      read: readOpenMeteoHistorical,
    },
  ]);
})();
