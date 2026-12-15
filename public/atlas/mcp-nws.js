/* ATLAS — couche MCP nws (serveur https://nws.caseyjhand.com/mcp).
 *
 * Le MCP expose 10 outils sans clé (nws_search_alerts, nws_get_alert,
 * nws_get_alert_counts, nws_get_forecast, nws_get_zone_forecast,
 * nws_get_observations, nws_get_observation_history, nws_find_stations,
 * nws_list_alert_types, nws_get_office_discussion). La couche lit l'API
 * publique NOAA/NWS `alerts/active` en GeoJSON complet (CORS *) : toutes les
 * alertes actives sont lues. Les polygones directs (`geometry`) sont conservés
 * tels quels ; les alertes uniquement zonales (geometry null) reçoivent la
 * géométrie publiée de chacune de leurs zones affectées
 * (`api.weather.gov/zones/<type>/<id>`), une requête par zone unique en série.
 * Tous les anneaux et sommets sont conservés ; aucune altération en point.
 * Les zones sans géométrie publiée sont listées et comptées dans la fiche.
 */
(function () {
  'use strict';
  const mcp = window.ATLAS_MCP_BASES;
  if (!mcp) return;

  const ALERTS_URL = 'https://api.weather.gov/alerts/active';
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  async function getJson(url, accept) {
    let lastError;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      let res;
      try {
        res = await fetch(url, { cache: 'no-cache', headers: { accept } });
      } catch (error) {
        lastError = error;
        await sleep(1500 * (attempt + 1));
        continue;
      }
      if (res.ok) return await res.json();
      lastError = new Error(`HTTP ${res.status}`);
      if (res.status !== 429 && res.status < 500) return { __error: res.status };
      const wait = Number(res.headers.get('retry-after')) || 3;
      await sleep(Math.min(wait + 1, 30) * 1000);
    }
    return { __error: lastError ? lastError.message : 'échec' };
  }

  async function readNwsAlerts() {
    const payload = await getJson(ALERTS_URL, 'application/geo+json');
    if (!payload || payload.__error) {
      throw new Error(`NWS alerts/active : ${payload && payload.__error ? payload.__error : 'réponse absente'}`);
    }
    const features = Array.isArray(payload.features) ? payload.features : [];

    // Une requête par zone unique, en série avec une courte pause.
    const zoneUrls = new Set();
    for (const feature of features) {
      const props = (feature && feature.properties) || {};
      if (feature && feature.geometry && mcp.pathsOf(feature.geometry).length) continue;
      for (const zone of props.affectedZones || []) zoneUrls.add(zone);
    }
    const zoneGeometries = new Map();
    const zoneMissing = [];
    const zoneErrors = [];
    const zoneTypes = {};
    let zoneRead = 0;
    for (const url of zoneUrls) {
      const match = String(url).match(/\/zones\/([^/]+)\/([^/]+)\/?$/);
      const type = match ? match[1] : 'inconnu';
      const code = match ? match[2] : String(url);
      zoneTypes[type] = (zoneTypes[type] || 0) + 1;
      const body = await getJson(url, 'application/geo+json');
      zoneRead += 1;
      const geometry = body && !body.__error ? body.geometry : null;
      const parts = geometry ? mcp.pathsOf(geometry) : [];
      if (parts.length) {
        zoneGeometries.set(url, parts);
      } else if (body && body.__error) {
        zoneErrors.push(`${type}/${code}:${body.__error}`);
      } else {
        zoneMissing.push(`${type}/${code}`);
      }
      if (zoneRead < zoneUrls.size) await sleep(110);
    }

    const records = [];
    let direct = 0;
    let zonal = 0;
    let zonalWithoutGeometry = 0;
    const byEvent = {};
    for (const feature of features) {
      const props = (feature && feature.properties) || {};
      const geometry = feature && feature.geometry;
      let parts = geometry ? mcp.pathsOf(geometry) : [];
      const hasDirect = parts.length > 0;
      if (!hasDirect) {
        const seen = new Set();
        for (const url of props.affectedZones || []) {
          if (seen.has(url)) continue;
          seen.add(url);
          const zoneParts = zoneGeometries.get(url);
          if (zoneParts) parts = parts.concat(zoneParts);
        }
        if (!parts.length) {
          zonalWithoutGeometry += 1;
          continue;
        }
        zonal += 1;
      } else {
        direct += 1;
      }
      const eventName = props.event || 'Alerte météo';
      byEvent[eventName] = (byEvent[eventName] || 0) + 1;
      const severity = props.severity || 'Unknown';
      const expires = props.expires || props.ends || '';
      const when = expires ? ` · jusqu’à ${String(expires).replace('T', ' ').replace(/([+-]\d\d:\d\d|Z)$/, '')}` : '';
      records.push({
        parts,
        label: `${eventName} · ${props.areaDesc || 'zone non nommée'} · ${severity}${when}`,
        count: 1,
        event: eventName,
        severity,
        urgency: props.urgency || '',
        certainty: props.certainty || '',
        areaDesc: props.areaDesc || '',
        senderName: props.senderName || '',
        sent: props.sent || '',
        effective: props.effective || '',
        onset: props.onset || '',
        expires,
        ends: props.ends || '',
        status: props.status || '',
        messageType: props.messageType || '',
        alertId: props.id || props['@id'] || '',
        source: hasDirect ? 'geometry' : 'zones',
        zones: hasDirect ? [] : (props.affectedZones || []),
      });
    }

    const zoneTypeText = Object.keys(zoneTypes)
      .sort()
      .map((type) => `${type} ${zoneTypes[type]}`)
      .join(', ');
    const missingText = zoneMissing.length
      ? ` ; zones sans géométrie publiée (${zoneMissing.length}) : ${zoneMissing.join(', ')}`
      : ' ; 0 zone sans géométrie publiée';
    const errorText = zoneErrors.length
      ? ` ; erreurs de lecture (${zoneErrors.length}) : ${zoneErrors.join(', ')}`
      : '';
    return {
      kind: 'polygons',
      records,
      count: records.length,
      derived: {
        method:
          'alertes actives publiées par la NOAA/NWS (alerts/active, GeoJSON, tous les anneaux et sommets conservés) ; polygones directs conservés et alertes zonales rattachées à la géométrie publiée de chaque zone affectée (api.weather.gov/zones/<type>/<id>, une requête par zone unique en série avec pause) ; aucune altération en point',
        placed: records.length,
        total: features.length,
        zoneCount: zoneUrls.size,
        zoneWithGeometry: zoneGeometries.size,
        zoneMissing,
        zoneErrors,
        zoneTypes,
        note: `${records.length} alertes avec polygone sur ${features.length} alertes actives lues · ${direct} alertes à polygone direct + ${zonal} alertes zonales rattachées à ${zoneGeometries.size} zones sur ${zoneUrls.size} lues (${zoneTypeText || 'aucune'})${missingText}${errorText} · ${zonalWithoutGeometry} alerte(s) zonal(e)s restée(s) sans polygone · mise à jour ${payload.updated || 'inconnue'} · NOAA/NWS (États-Unis)`,
      },
    };
  }

  mcp.register([
    {
      id: 'ouv-us-alertes-nws',
      label: 'Alertes météorologiques actives avec polygone · NOAA/NWS (États-Unis)',
      unit: 'alertes',
      source:
        'MCP nws (nws_search_alerts, nws_get_alert, nws_get_alert_counts), API publique NOAA/NWS alerts/active en GeoJSON complet et zones publiées api.weather.gov/zones/<type>/<id> ; toutes les alertes actives et toutes leurs zones lues, anneaux et sommets complets',
      license: 'Domaine public — NOAA / National Weather Service (gouvernement des États-Unis)',
      count: 697,
      bytes: 63909939,
      readAt: '2026-12-15T13:35:00Z',
      color: 'rgba(240,120,110,.70)',
      read: readNwsAlerts,
    },
  ]);
})();
