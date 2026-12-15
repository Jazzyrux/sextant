/* ATLAS — couches MCP open-meteo (serveur https://open-meteo.caseyjhand.com/mcp).
 *
 * Le MCP expose 11 outils sans clé (dont openmeteo_search_locations,
 * openmeteo_get_forecast, openmeteo_get_historical, openmeteo_get_air_quality,
 * openmeteo_get_marine, openmeteo_get_elevation, openmeteo_get_flood,
 * openmeteo_get_climate et openmeteo_get_ensemble). Neuf couches lisent les
 * API publiques Open-Meteo sous-jacentes par fenêtres de 60 s respectant le
 * quota mesuré (600 points/min par IP) :
 * - France : toutes les communes de 5 000 habitants ou plus, au centre
 *   communal publié par l'API géo (2 280 communes sur 34 969), météo du jour,
 *   altitude Open-Meteo Elevation (23 lots de 100) et débit fluvial prévu
 *   (grandes communes de 50 000 habitants ou plus, past_days 30) ;
 * - monde : les 211 capitales des pays membres de la Banque mondiale, dont
 *   3 capitales sans coordonnée publiée placées au point dérivé Wikidata P625
 *   (Willemstad Q132679, Marigot Q200605, Philipsburg Q30958), météo du jour,
 *   qualité de l'air et météo marine (capitales littorales seulement) ;
 * - température moyenne 2024 des communes françaises de 25 000 habitants ou plus
 *   (archive historique, année entière lue) ;
 * - normales 1991-2020 des 101 chefs-lieux (Open-Meteo Climate API, modèle
 *   MRI_AGCM3_2_S, 10 958 jours quotidiens lus par point et agrégés par mois) ;
 * - prévision d'ensemble à 7 jours des 101 chefs-lieux (Open-Meteo Ensemble,
 *   ECMWF IFS 0.25°, 51 membres, température maximale).
 * Aucun plafond : tous les lots sont lus, les points sans coordonnée publiée
 * sont placés au point dérivé déclaré dans la fiche.
 */
(function () {
  'use strict';
  const mcp = window.ATLAS_MCP_BASES;
  if (!mcp) return;

  const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
  const ARCHIVE_URL = 'https://archive-api.open-meteo.com/v1/archive';
  const AIR_URL = 'https://air-quality-api.open-meteo.com/v1/air-quality';
  const MARINE_URL = 'https://marine-api.open-meteo.com/v1/marine';
  const ELEVATION_URL = 'https://api.open-meteo.com/v1/elevation';
  const FLOOD_URL = 'https://flood-api.open-meteo.com/v1/flood';
  const ENSEMBLE_URL = 'https://ensemble-api.open-meteo.com/v1/ensemble';
  const CLIMATE_REF_URL = '/atlas/referentiels/open-meteo-normales-1991-2020.json';
  /** Les 3 capitales dont l'API pays de la Banque mondiale ne publie pas de
   * coordonnée : point dérivé du centre administratif publié sur Wikidata P625. */
  const DERIVED_CAPITALS = {
    CW: { wikidata: 'Q132679', lat: 12.108, lon: -68.935, label: 'Willemstad' },
    MF: { wikidata: 'Q200605', lat: 18.0666667, lon: -63.0847222, label: 'Marigot' },
    SX: { wikidata: 'Q30958', lat: 18.0241667, lon: -63.0433333, label: 'Philipsburg' },
  };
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
    const points = [];
    const derived = [];
    const missing = [];
    for (const row of named) {
      let lat = Number(row.latitude);
      let lon = Number(row.longitude);
      const published =
        row.latitude !== '' && row.latitude !== null &&
        row.longitude !== '' && row.longitude !== null &&
        Number.isFinite(lat) && Number.isFinite(lon) && !(lat === 0 && lon === 0);
      let derivedPoint = false;
      let pointSource = 'Banque mondiale (latitude/longitude publiées)';
      if (!published) {
        const fix = DERIVED_CAPITALS[row.iso2Code || ''] || null;
        if (!fix) {
          missing.push(`${row.capitalCity} · ${row.name}`);
          continue;
        }
        lat = fix.lat;
        lon = fix.lon;
        derivedPoint = true;
        pointSource = `point dérivé — centre administratif Wikidata P625 (${fix.wikidata})`;
        derived.push({ capital: row.capitalCity, country: row.name, iso2: row.iso2Code || '', wikidata: fix.wikidata, lat, lon });
      }
      points.push({
        lat,
        lon,
        label: `${row.capitalCity} · ${row.name}`,
        countryCode: row.id || '',
        iso2: row.iso2Code || '',
        country: row.name || '',
        capital: row.capitalCity,
        region: row.region && row.region.value ? row.region.value : '',
        derivedPoint,
        pointSource,
      });
    }
    return {
      points,
      entityCount: rows.length,
      namedCount: named.length,
      derivedCount: derived.length,
      derived,
      missing,
    };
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
    const { points, entityCount, namedCount, derivedCount, missing } = await readCapitals();
    const { out: forecast } = await readForecast(points);
    const records = forecast.map((item) =>
      toRecord(item, {
        countryCode: item.point.countryCode,
        iso2: item.point.iso2,
        country: item.point.country,
        capital: item.point.capital,
        region: item.point.region,
        count: 1,
        pointDerived: item.point.derivedPoint,
        pointSource: item.point.pointSource,
      }),
    );
    return {
      kind: 'points',
      records,
      count: records.length,
      derived: {
        method:
          'coordonnées de capitalCity publiées par l’API pays de la Banque mondiale (208 capitales) ; 3 capitales sans latitude/longitude publiée placées au point dérivé du centre administratif publié sur Wikidata P625 (Willemstad Q132679, Marigot Q200605, Philipsburg Q30958) ; météo Open-Meteo interpolée au point (point de grille du modèle conservé dans modelLat/modelLon)',
        placed: records.length,
        total: namedCount,
        note: `${records.length} capitales posées sur ${namedCount} capitales publiées (${entityCount} entités Banque mondiale, hors agrégats) · ${derivedCount} points dérivés Wikidata P625 (Willemstad, Marigot, Philipsburg) · ${missing.length} sans point · température, temps, vent, pluie et prévision du jour Open-Meteo`,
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
    const { points, entityCount, namedCount, derivedCount, missing: missingPoints } = await readCapitals();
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
        pointDerived: point.derivedPoint,
        pointSource: point.pointSource,
      });
    }
    return {
      kind: 'points',
      records,
      count: records.length,
      derived: {
        method:
          'coordonnées de capitalCity publiées par l’API pays de la Banque mondiale (208 capitales) ; 3 capitales sans latitude/longitude publiée placées au point dérivé du centre administratif publié sur Wikidata P625 (Willemstad Q132679, Marigot Q200605, Philipsburg Q30958) ; qualité de l’air Open-Meteo interpolée au point (point de grille conservé dans modelLat/modelLon)',
        placed: records.length,
        total: points.length,
        note: `${records.length} capitales avec indice de qualité de l’air publié sur ${points.length} capitales posées (${derivedCount} points dérivés Wikidata P625 ; ${namedCount} capitales publiées dans ${entityCount} entités Banque mondiale, hors agrégats ; ${missingPoints.length} sans point) · ${missing} sans valeur publiée par l’API · indice européen AQI, PM10, PM2,5, ozone et NO₂ (Open-Meteo Air Quality) · quota 600 points/min respecté avec attente sur 429`,
      },
    };
  }

  async function readOpenMeteoMarine() {
    const { points, entityCount, namedCount, derivedCount, missing: missingPoints } = await readCapitals();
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
        pointDerived: point.derivedPoint,
        pointSource: point.pointSource,
      });
    }
    return {
      kind: 'points',
      records,
      count: records.length,
      derived: {
        method:
          'coordonnées de capitalCity publiées par l’API pays de la Banque mondiale (208 capitales) ; 3 capitales sans latitude/longitude publiée placées au point dérivé du centre administratif publié sur Wikidata P625 (Willemstad Q132679, Marigot Q200605, Philipsburg Q30958) ; météo marine Open-Meteo interpolée au point (point de grille conservé dans modelLat/modelLon), seules les capitales réellement littorales avec donnée marine sont posées',
        placed: records.length,
        total: points.length,
        note: `${records.length} capitales littorales avec donnée marine sur ${points.length} capitales posées (${derivedCount} points dérivés Wikidata P625 ; ${namedCount} capitales publiées dans ${entityCount} entités Banque mondiale, hors agrégats ; ${missingPoints.length} sans point) · ${missing} capitales hors mer du modèle (aucune donnée marine publiée) · hauteur de vague, période, température de surface et courant · quota 600 points/min respecté avec attente sur 429`,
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

  /** Altitude Open-Meteo Elevation : 100 points au plus par requête, 590 points
   * par fenêtre de 60 s (quota 600 points/min), 23 lots pour les 2 280 communes. */
  async function readOpenMeteoElevation() {
    const all = await mcp.communes();
    const communes = all.records.filter((c) => c.population >= 5000);
    const records = [];
    let missing = 0;
    let batches = 0;
    let windows = 1;
    let windowStart = Date.now();
    let used = 0;
    for (let start = 0; start < communes.length; start += 100) {
      if (Date.now() - windowStart >= WINDOW_MS) {
        windowStart = Date.now();
        used = 0;
      }
      if (used + 100 > WINDOW_BUDGET) {
        const wait = windowStart + WINDOW_MS - Date.now();
        if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
        windowStart = Date.now();
        used = 0;
        windows += 1;
      }
      const slice = communes.slice(start, start + 100);
      const url =
        `${ELEVATION_URL}?latitude=${slice.map((c) => c.lat.toFixed(4)).join(',')}` +
        `&longitude=${slice.map((c) => c.lon.toFixed(4)).join(',')}`;
      const row = await fetchForecastPage(url);
      used += slice.length;
      batches += 1;
      const values = row && Array.isArray(row.elevation) ? row.elevation : [];
      for (let i = 0; i < slice.length; i += 1) {
        const altitude = Number(values[i]);
        if (!Number.isFinite(altitude)) {
          missing += 1;
          continue;
        }
        const c = slice[i];
        records.push({
          code: c.code,
          departement: c.departement,
          population: c.population,
          lat: c.lat,
          lon: c.lon,
          count: c.population,
          value: altitude,
          elevation: altitude,
          label: `${c.label}${c.departement ? ` (${c.departement})` : ''} · altitude ${Math.round(altitude)} m`,
        });
      }
    }
    return {
      kind: 'points',
      records,
      count: records.length,
      sourceUrl: 'https://open-meteo.com/en/docs/elevation-api',
      derived: {
        method:
          'centre communal publié par l’API géo (geo.api.gouv.fr), altitude Open-Meteo Elevation (modèle numérique de terrain) au point demandé ; l’API Elevation ne renvoie pas de coordonnée de grille',
        placed: records.length,
        total: all.total,
        note: `${records.length} communes de 5 000 habitants ou plus sur ${all.total} communes · ${all.records.length} centres valides · ${batches} lots de 100 points sur ${windows} fenêtres de 60 s (quota 600 points/min respecté) · ${missing} altitude non publiée · Open-Meteo Elevation`,
      },
    };
  }

  /** Statistiques de débit d'une réponse Flood (30 jours passés + 7 jours prévus). */
  function floodSummary(row) {
    const daily = row && row.daily;
    const times = daily && Array.isArray(daily.time) ? daily.time : [];
    if (!times.length) return null;
    const cut = Math.max(0, times.length - 7);
    const maxSeries = daily && Array.isArray(daily.river_discharge_max) ? daily.river_discharge_max : [];
    const nums = maxSeries.map((value) =>
      value === null || value === undefined || value === '' ? NaN : Number(value),
    );
    const future = [];
    for (let i = cut; i < nums.length; i += 1) {
      if (Number.isFinite(nums[i])) future.push({ value: nums[i], date: times[i] || '' });
    }
    if (!future.length) return null;
    const peak = future.reduce((a, b) => (b.value > a.value ? b : a));
    const past = nums.slice(0, cut).filter(Number.isFinite);
    const pastMax = past.length ? Math.max(...past) : null;
    const meanSeries = daily && Array.isArray(daily.river_discharge_mean) ? daily.river_discharge_mean : [];
    const meanValues = meanSeries.slice(cut)
      .map((value) => (value === null || value === undefined || value === '' ? NaN : Number(value)))
      .filter(Number.isFinite);
    const futureMean = meanValues.length ? meanValues.reduce((a, b) => a + b, 0) / meanValues.length : null;
    const ratio = pastMax !== null && pastMax > 0 ? peak.value / pastMax : null;
    return { peak: peak.value, peakDate: peak.date, pastMax, futureMean, ratio };
  }

  /** Débit fluvial prévu des grandes communes (50 000 habitants ou plus) :
   * 30 jours passés + 7 jours prévus ; 135 communes en un lot, et pour les
   * cellules GloFAS sans débit, la cellule voisine la plus proche à 0,05°. */
  async function readOpenMeteoFlood() {
    const all = await mcp.communes();
    const communes = all.records.filter((c) => c.population >= 50000);
    const urlFor = (list) =>
      `${FLOOD_URL}?latitude=${list.map((c) => c.lat.toFixed(4)).join(',')}` +
      `&longitude=${list.map((c) => c.lon.toFixed(4)).join(',')}` +
      '&daily=river_discharge,river_discharge_max,river_discharge_mean&forecast_days=7&past_days=30&timezone=auto';
    const first = await fetchForecastPage(urlFor(communes));
    const list = Array.isArray(first) ? first : [first];
    if (list.length < communes.length) {
      throw new Error(`Open-Meteo Flood : ${list.length} résultats pour ${communes.length} communes`);
    }
    const stats = communes.map((c, index) => floodSummary(list[index]));
    const missingIdx = [];
    stats.forEach((value, index) => {
      if (!value) missingIdx.push(index);
    });
    let fallbackCount = 0;
    if (missingIdx.length) {
      const candidates = [];
      const offsets = [];
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (dy || dx) offsets.push([dy, dx]);
        }
      }
      for (const index of missingIdx) {
        const c = communes[index];
        for (const [dy, dx] of offsets) {
          candidates.push({
            index,
            lat: c.lat + dy * 0.05,
            lon: c.lon + dx * 0.05,
            dist: Math.hypot(dy, dx),
          });
        }
      }
      const fallbackRows = await fetchForecastPage(urlFor(candidates));
      const fallbackList = Array.isArray(fallbackRows) ? fallbackRows : [fallbackRows];
      const best = new Map();
      for (let i = 0; i < candidates.length && i < fallbackList.length; i += 1) {
        const candidate = candidates[i];
        const summary = floodSummary(fallbackList[i]);
        if (!summary) continue;
        const previous = best.get(candidate.index);
        if (!previous || candidate.dist < previous.candidate.dist) {
          best.set(candidate.index, { candidate, summary });
        }
      }
      for (const index of missingIdx) {
        const picked = best.get(index);
        if (!picked) continue;
        stats[index] = {
          ...picked.summary,
          cellFallback: true,
          cellLat: picked.candidate.lat,
          cellLon: picked.candidate.lon,
        };
        fallbackCount += 1;
      }
    }
    const records = [];
    let missing = 0;
    for (let i = 0; i < communes.length; i += 1) {
      const c = communes[i];
      const st = stats[i];
      if (!st) {
        missing += 1;
        continue;
      }
      const ratioText =
        st.ratio !== null && Number.isFinite(st.ratio)
          ? ` · ×${round2(st.ratio)} le max 30 j passé (${round1(st.pastMax)} m³/s)`
          : '';
      records.push({
        code: c.code,
        departement: c.departement,
        population: c.population,
        lat: c.lat,
        lon: c.lon,
        count: c.population,
        value: round2(st.peak),
        peak: round2(st.peak),
        pastMax: st.pastMax === null ? null : round2(st.pastMax),
        futureMean: st.futureMean === null ? null : round2(st.futureMean),
        ratio: st.ratio === null ? null : round2(st.ratio),
        peakDate: st.peakDate,
        cellFallback: !!st.cellFallback,
        cellLat: st.cellLat ?? null,
        cellLon: st.cellLon ?? null,
        label:
          `${c.label}${c.departement ? ` (${c.departement})` : ''} · débit max prévu 7 j ${round2(st.peak)} m³/s` +
          ratioText + (st.cellFallback ? ' · cellule GloFAS voisine' : ''),
        modelLat: Number(list[i] && list[i].latitude),
        modelLon: Number(list[i] && list[i].longitude),
      });
    }
    return {
      kind: 'points',
      records,
      count: records.length,
      sourceUrl: 'https://open-meteo.com/en/docs/flood-api',
      derived: {
        method:
          'centre communal publié par l’API géo (geo.api.gouv.fr) ; débit fluvial GloFAS Open-Meteo Flood à la cellule 0,05° la plus proche, 30 jours passés et 7 jours prévus lus jour par jour ; si la cellule du centre est sans débit, valeur lue dans la cellule voisine la plus proche à 0,05° (champ cellFallback) ; indicateur de pression de crue, aucune vigilance officielle',
        placed: records.length,
        total: communes.length,
        note: `${records.length} communes de 50 000 habitants ou plus sur ${communes.length} (${all.total} communes) · ${fallbackCount} valeurs en cellule GloFAS voisine à 0,05° · ${missing} sans débit publié · débit maximal prévu à 7 jours, maximal des 30 jours passés et moyenne prévue · Open-Meteo Flood (GloFAS)`,
      },
    };
  }

  /** Normales 1991-2020 des 101 chefs-lieux : référence complète produite à partir
   * des 10 958 jours quotidiens lus par point via Open-Meteo Climate API. */
  async function readOpenMeteoClimate() {
    const ref = await mcp.referentiel('open-meteo-normales-1991-2020.json');
    const rows = Array.isArray(ref && ref.records) ? ref.records : [];
    const records = rows.map((r) => ({
      code: r.code,
      departement: r.dep,
      nomDep: r.nomDep,
      population: r.population,
      lat: r.lat,
      lon: r.lon,
      count: 1,
      value: r.annualTemp,
      annualTemp: r.annualTemp,
      monthlyTemp: r.monthlyTemp,
      variable: r.variable || 'temperature_2m_mean',
      model: r.model,
      days: r.days,
      period: ref.period || '1991-2020',
      label: `${r.nom} (${r.dep}) · normale thermique 1991-2020 ${r.annualTemp} °C`,
      modelLat: r.gridLat,
      modelLon: r.gridLon,
      elevation: r.elevation,
    }));
    return {
      kind: 'points',
      records,
      count: records.length,
      sourceUrl: 'https://open-meteo.com/en/docs/climate-api',
      derived: {
        method:
          'chef-lieu de département (commune chefLieu de geo.api.gouv.fr) au centre communal publié ; normales thermiques mensuelles et annuelles calculées sur les 10 958 jours quotidiens de température moyenne 1991-2020 lus intégralement par point via Open-Meteo Climate API (modèle MRI_AGCM3_2_S, variable temperature_2m_mean) ; fichier de référence complet /atlas/referentiels/open-meteo-normales-1991-2020.json ; les précipitations ne sont pas incluses dans cette couche',
        placed: records.length,
        total: ref.departmentCount || 101,
        note: `${records.length} chefs-lieux sur ${ref.departmentCount || 101} départements · ${ref.days || 10958} jours par point (${ref.period || '1991-2020'}) · modèle climatique MRI_AGCM3_2_S (CMIP6), pas des normales observées Météo-France · température moyenne annuelle et 12 normales mensuelles par point`,
      },
    };
  }

  /** Prévision d'ensemble à 7 jours des 101 chefs-lieux : ECMWF IFS 0.25°,
   * 51 membres, température maximale ; volume 541 Ko, un lot de 101 points. */
  async function readOpenMeteoEnsemble() {
    const chefs = await mcp.chefsLieux();
    const url =
      `${ENSEMBLE_URL}?latitude=${chefs.map((c) => c.lat.toFixed(4)).join(',')}` +
      `&longitude=${chefs.map((c) => c.lon.toFixed(4)).join(',')}` +
      '&daily=temperature_2m_max&forecast_days=7&models=ecmwf_ifs025&timezone=auto';
    const raw = await fetchForecastPage(url);
    const list = Array.isArray(raw) ? raw : [raw];
    if (list.length < chefs.length) {
      throw new Error(`Open-Meteo Ensemble : ${list.length} résultats pour ${chefs.length} chefs-lieux`);
    }
    const records = [];
    let missing = 0;
    let memberCount = 0;
    for (let i = 0; i < chefs.length; i += 1) {
      const c = chefs[i];
      const row = list[i];
      const daily = row && row.daily ? row.daily : {};
      const keys = Object.keys(daily).filter(
        (key) => key === 'temperature_2m_max' || /^temperature_2m_max_member\d+$/.test(key),
      );
      const times = Array.isArray(daily.time) ? daily.time : [];
      const days = [];
      for (let d = 0; d < times.length; d += 1) {
        const values = keys
          .map((key) => Number(daily[key] && daily[key][d]))
          .filter(Number.isFinite)
          .sort((a, b) => a - b);
        if (!values.length) continue;
        const median = values.length % 2
          ? values[(values.length - 1) / 2]
          : (values[values.length / 2 - 1] + values[values.length / 2]) / 2;
        days.push({ min: values[0], max: values[values.length - 1], median });
      }
      if (!days.length) {
        missing += 1;
        continue;
      }
      memberCount = Math.max(memberCount, keys.length);
      const peak = days.reduce((a, b) => (b.median > a.median ? b : a), days[0]);
      const spread = peak.max - peak.min;
      const meanSpread = days.reduce((sum, day) => sum + (day.max - day.min), 0) / days.length;
      records.push({
        code: c.code,
        departement: c.dep,
        nomDep: c.nomDep,
        population: c.population,
        lat: c.lat,
        lon: c.lon,
        count: 1,
        value: round1(peak.median),
        peakMedian: round1(peak.median),
        peakMin: round1(peak.min),
        peakMax: round1(peak.max),
        spread: round1(spread),
        meanSpread: round1(meanSpread),
        members: keys.length,
        days: times.length,
        model: 'ECMWF IFS 0.25° (ecmwf_ifs025)',
        label:
          `${c.label}${c.dep ? ` (${c.dep})` : ''} · max 7 j ${round1(peak.median)} °C · membres ${round1(peak.min)}–${round1(peak.max)} °C` +
          ` (écart ${round1(spread)} °C) · ${keys.length} membres ECMWF`,
        modelLat: Number(row.latitude),
        modelLon: Number(row.longitude),
      });
    }
    return {
      kind: 'points',
      records,
      count: records.length,
      sourceUrl: 'https://open-meteo.com/en/docs/ensemble-api',
      derived: {
        method:
          'chef-lieu de département (commune chefLieu de geo.api.gouv.fr) au centre communal publié ; prévision d’ensemble Open-Meteo Ensemble interpolée au point (point de grille conservé dans modelLat/modelLon), modèle ECMWF IFS 0.25° (ecmwf_ifs025), 51 membres contrôle inclus, 7 jours ; valeur = médiane inter-membres du maximum sur 7 jours de la température maximale, écart = max − min des membres ce jour-là',
        placed: records.length,
        total: chefs.length,
        note: `${records.length} chefs-lieux sur ${chefs.length} · ${memberCount} membres ECMWF (contrôle inclus) · 7 jours lus par point · ${missing} sans série d’ensemble · volume 541 Ko en un lot · valeur = médiane des membres du maximum 7 jours, dispersion associée`,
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
        'MCP open-meteo (openmeteo_search_locations, openmeteo_get_forecast), API publique Open-Meteo forecast ; coordonnées de capitalCity de l’API pays Banque mondiale et 3 points dérivés du centre administratif Wikidata P625 (Willemstad Q132679, Marigot Q200605, Philipsburg Q30958)',
      license: 'Open-Meteo — attribution requise (données CC BY 4.0) ; Banque mondiale CC BY 4.0 ; Wikidata CC0',
      count: 211,
      bytes: 123118,
      readAt: '2026-12-15T12:45:00Z',
      color: 'rgba(255,170,130,.82)',
      read: readOpenMeteoMonde,
    },
    {
      id: 'ouv-monde-qualite-air-capitales',
      label: 'Qualité de l’air actuelle · capitales du monde (Open-Meteo)',
      unit: 'capitales',
      source:
        'MCP open-meteo (openmeteo_get_air_quality), API publique Open-Meteo Air Quality (indice européen AQI, PM10, PM2,5, ozone, NO₂) ; coordonnées de capitalCity de l’API pays Banque mondiale et 3 points dérivés du centre administratif Wikidata P625 (Willemstad Q132679, Marigot Q200605, Philipsburg Q30958)',
      license: 'Open-Meteo — attribution requise (données CC BY 4.0) ; Banque mondiale CC BY 4.0 ; Wikidata CC0',
      count: 211,
      bytes: 110060,
      readAt: '2026-12-15T14:00:00Z',
      color: 'rgba(200,160,245,.82)',
      read: readOpenMeteoAirQuality,
    },
    {
      id: 'ouv-monde-mer-capitales',
      label: 'Météo marine actuelle · capitales littorales du monde (Open-Meteo)',
      unit: 'capitales',
      source:
        'MCP open-meteo (openmeteo_get_marine), API publique Open-Meteo Marine (hauteur et période des vagues, température de surface, courant) ; coordonnées de capitalCity de l’API pays Banque mondiale et 3 points dérivés du centre administratif Wikidata P625, seules les capitales littorales avec donnée marine sont posées',
      license: 'Open-Meteo — attribution requise (données CC BY 4.0) ; Banque mondiale CC BY 4.0 ; Wikidata CC0',
      count: 107,
      bytes: 56580,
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
    {
      id: 'ouv-fr-altitude-communes',
      label: 'Altitude · communes de France de 5 000 habitants ou plus (Open-Meteo)',
      unit: 'communes',
      source:
        'MCP open-meteo (openmeteo_get_elevation), API publique Open-Meteo Elevation lue en 23 lots de 100 points sur des fenêtres de 60 s (quota 600 points/min respecté) ; centres communaux geo.api.gouv.fr',
      license: 'Open-Meteo — attribution requise (données CC BY 4.0) ; centres communaux Etalab',
      count: 2280,
      bytes: 379277,
      readAt: '2026-12-15T14:30:00Z',
      color: 'rgba(170,210,150,.82)',
      read: readOpenMeteoElevation,
    },
    {
      id: 'ouv-fr-inondation-communes',
      label: 'Débit fluvial prévu et pression de crue · grandes communes (Open-Meteo Flood)',
      unit: 'communes',
      source:
        'MCP open-meteo (openmeteo_get_flood), API publique Open-Meteo Flood (GloFAS) lue sur 30 jours passés et 7 jours prévus, cellule 0,05° voisine déclarée si la cellule du centre est sans débit ; centres communaux geo.api.gouv.fr',
      license: 'Open-Meteo — attribution requise (données CC BY 4.0) ; centres communaux Etalab',
      count: 135,
      bytes: 52831,
      readAt: '2026-12-15T14:30:00Z',
      color: 'rgba(110,180,235,.82)',
      read: readOpenMeteoFlood,
    },
    {
      id: 'ouv-fr-normales-1991-2020-chefs-lieux',
      label: 'Normales thermiques 1991-2020 · 101 chefs-lieux de département (Open-Meteo Climate)',
      unit: 'chefs-lieux',
      source:
        'MCP open-meteo (openmeteo_get_climate), Open-Meteo Climate API, modèle MRI_AGCM3_2_S, 10 958 jours quotidiens 1991-2020 de température moyenne lus intégralement par point et agrégés par mois et par an ; chefs-lieux geo.api.gouv.fr',
      license: 'Open-Meteo — attribution requise (données CC BY 4.0) ; centres communaux Etalab',
      count: 101,
      bytes: 39218,
      readAt: '2026-12-15T14:22:00Z',
      color: 'rgba(240,180,120,.82)',
      read: readOpenMeteoClimate,
    },
    {
      id: 'ouv-fr-ensemble-7j-chefs-lieux',
      label: 'Prévision d’ensemble à 7 jours · 101 chefs-lieux (Open-Meteo Ensemble)',
      unit: 'chefs-lieux',
      source:
        'MCP open-meteo (openmeteo_get_ensemble), API publique Open-Meteo Ensemble, modèle ECMWF IFS 0.25° (ecmwf_ifs025), 51 membres contrôle inclus, température maximale à 7 jours ; chefs-lieux geo.api.gouv.fr',
      license: 'Open-Meteo — attribution requise (données CC BY 4.0) ; centres communaux Etalab',
      count: 101,
      bytes: 41106,
      readAt: '2026-12-15T14:30:00Z',
      color: 'rgba(220,160,220,.82)',
      read: readOpenMeteoEnsemble,
    },
  ]);
})();
