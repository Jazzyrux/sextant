/* ATLAS — couche MCP nws (serveur https://nws.caseyjhand.com/mcp).
 *
 * Le MCP expose 10 outils sans clé (nws_search_alerts, nws_get_alert,
 * nws_get_alert_counts, nws_get_forecast, nws_get_zone_forecast,
 * nws_get_observations, nws_get_observation_history, nws_find_stations,
 * nws_list_alert_types, nws_get_office_discussion). La couche lit l'API
 * publique NOAA/NWS `alerts/active` en GeoJSON complet (CORS *) : toutes les
 * alertes actives sont lues ; celles qui portent un polygone publié
 * (`geometry`, anneaux et sommets complets) sont tracées en polygones.
 * Les alertes uniquement zonales (geometry null) sont comptées dans la fiche.
 */
(function () {
  'use strict';
  const mcp = window.ATLAS_MCP_BASES;
  if (!mcp) return;

  const ALERTS_URL = 'https://api.weather.gov/alerts/active';

  async function readNwsAlerts() {
    let lastError;
    let payload = null;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const res = await fetch(ALERTS_URL, {
        cache: 'no-cache',
        headers: { accept: 'application/geo+json' },
      });
      if (res.ok) {
        payload = await res.json();
        break;
      }
      lastError = new Error(`NWS HTTP ${res.status}`);
      if (res.status !== 429 && res.status < 500) throw lastError;
      const wait = Number(res.headers.get('retry-after')) || 5;
      await new Promise((resolve) => setTimeout(resolve, Math.min(wait + 1, 30) * 1000));
    }
    if (!payload) throw lastError || new Error('NWS : réponse absente');
    const features = Array.isArray(payload.features) ? payload.features : [];
    const records = [];
    const zones = new Set();
    let zoneOnly = 0;
    const byEvent = {};
    for (const feature of features) {
      const props = (feature && feature.properties) || {};
      for (const zone of props.affectedZones || []) zones.add(zone);
      const geometry = feature && feature.geometry;
      const parts = geometry ? mcp.pathsOf(geometry) : [];
      if (!parts.length) {
        zoneOnly += 1;
        continue;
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
      });
    }
    return {
      kind: 'polygons',
      records,
      count: records.length,
      derived: {
        method:
          'polygones publiés par la NOAA/NWS dans alerts/active (geometry GeoJSON, tous les anneaux et sommets conservés) ; aucune altération en point',
        placed: records.length,
        total: features.length,
        note: `${records.length} alertes avec polygone sur ${features.length} alertes actives lues · ${zoneOnly} alertes uniquement zonales sans géométrie publiée (${zones.size} zones affectées) · mise à jour ${payload.updated || 'inconnue'} · NOAA/NWS (États-Unis)`,
      },
    };
  }

  mcp.register([
    {
      id: 'ouv-us-alertes-nws',
      label: 'Alertes météorologiques actives avec polygone · NOAA/NWS (États-Unis)',
      unit: 'alertes',
      source:
        'MCP nws (nws_search_alerts, nws_get_alert, nws_get_alert_counts), API publique NOAA/NWS alerts/active en GeoJSON complet ; toutes les alertes actives lues, polygones publiés tracés',
      license: 'Domaine public — NOAA / National Weather Service (gouvernement des États-Unis)',
      count: 41,
      bytes: 3107542,
      readAt: '2026-12-15T13:05:00Z',
      color: 'rgba(240,120,110,.70)',
      read: readNwsAlerts,
    },
  ]);
})();
