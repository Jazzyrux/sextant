import fs from 'node:fs';
import path from 'node:path';

/**
 * Régénère `src/worldFeeds/catalogue.json` depuis une copie de lecture amont.
 *
 * La copie amont n'entre jamais dans le dépôt : elle sert une fois à relever des
 * faits (identifiant de couche, libellé, adresse de flux, fournisseur, licence),
 * puis elle est jetée.
 *
 *   git init /tmp/wm && cd /tmp/wm && git remote add origin https://github.com/koala73/worldmonitor.git
 *   git fetch --depth 1 origin 9c010efef93229aa91ba00e3f4911321ec04e2da && git checkout FETCH_HEAD
 *   WM_ROOT=/tmp/wm node tools/world-feeds/gen.mjs
 *
 * Un flux mesuré non lisible (`tools/world-feeds/excluded-feeds.json`) n'entre
 * pas dans le catalogue : le registre ne liste que ce qu'il peut lire.
 */
const ROOT = process.env.WM_ROOT || 'refs/worldmonitor';
const OUT = 'src/worldFeeds/catalogue.json';
const EXCLUSIONS = 'tools/world-feeds/excluded-feeds.json';

const layersSrc = fs.readFileSync(`${ROOT}/src/config/map-layer-definitions.ts`, 'utf8');
const block = layersSrc.slice(layersSrc.indexOf('export const LAYER_REGISTRY'));
const rows = [...block.matchAll(/^\s+([a-zA-Z0-9_]+):\s+def\('([a-zA-Z0-9_]+)',\s+'([^']*)',\s+'([^']*)',\s+'([^']*)'(.*)$/gm)];
const kebab = (key) => key.replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2').toLowerCase();
const CATEGORY = {
  iranAttacks:'conflit',hotspots:'conflit',conflicts:'conflit',protests:'societe',ucdpEvents:'conflit',
  bases:'militaire',nuclear:'militaire',irradiators:'militaire',radiationWatch:'militaire',military:'militaire',
  spaceports:'infrastructure',aircraftEmergencies:'transport',sanctions:'conflit',ciiChoropleth:'conflit',
  resilienceScore:'conflit',displacement:'societe',ais:'transport',tradeRoutes:'transport',flights:'transport',
  liveTankers:'transport',waterways:'transport',hormuzBypass:'transport',canadaRoads:'transport',
  canadaAlerts:'societe',cables:'infrastructure',pipelines:'infrastructure',datacenters:'infrastructure',
  cloudRegions:'infrastructure',outages:'infrastructure',gpsJamming:'infrastructure',cyberThreats:'infrastructure',
  renewableInstallations:'infrastructure',storageFacilities:'infrastructure',fuelShortages:'infrastructure',
  miningSites:'economie',processingPlants:'economie',commodityPorts:'economie',natural:'environnement',
  fires:'environnement',climate:'environnement',weather:'environnement',no2Activity:'environnement',
  reservoirLevels:'environnement',speciesRecovery:'environnement',diseaseOutbreaks:'societe',economic:'economie',
  minerals:'economie',stockExchanges:'economie',financialCenters:'economie',centralBanks:'economie',
  commodityHubs:'economie',gulfInvestments:'economie',startupHubs:'economie',techHQs:'economie',
  accelerators:'economie',techEvents:'economie',aiLabs:'economie',webcams:'reference',dayNight:'reference',
  kindness:'societe',happiness:'societe',positiveEvents:'societe',satellites:'espace',stockPrices:'economie',
};
const LIVE = {
  natural:{provider:'NASA EONET',license:'Domaine public NASA (EONET)',attribution:'NASA Earth Observatory Natural Event Tracker',url:'https://eonet.gsfc.nasa.gov/api/v3/events?days=30',reader:'eonet',unit:'evenements'},
  weather:{provider:'US National Weather Service',license:'US Government work; NWS terms',attribution:'NWS active alerts (api.weather.gov), Etats-Unis seulement',url:'https://api.weather.gov/alerts/active?status=actual&severity=Severe&urgency=Immediate',reader:'geojson',unit:'alertes'},
  canadaRoads:{provider:'DriveBC (Open511)',license:'Open Government Licence - British Columbia',attribution:'DriveBC events, Province of British Columbia',url:'https://api.open511.gov.bc.ca/events?format=json',reader:'open511',unit:'evenements'},
  flights:{provider:'adsb.lol',license:'ODbL (adsb.lol)',attribution:'adsb.lol community ADS-B network',url:'https://api.adsb.lol/v2/lat/48.85/lon/2.35/dist/200',reader:'adsb',unit:'aeronefs',sample:'echantillon de 6 regions'},
  military:{provider:'adsb.lol',license:'ODbL (adsb.lol)',attribution:'adsb.lol community ADS-B network, drapeau militaire',url:'https://api.adsb.lol/v2/lat/48.85/lon/2.35/dist/200',reader:'adsb-military',unit:'aeronefs',sample:'echantillon de 6 regions'},
  satellites:{provider:'CelesTrak',license:'CelesTrak public GP data; terms of use',attribution:'CelesTrak GP catalog',url:'https://celestrak.org/NORAD/elements/gp.php?GROUP=stations&FORMAT=json',reader:'array',unit:'objets'},
};
const KEY = {
  ais:{provider:'AISStream',license:'AISStream terms',reason:'Cle AISStream requise (WebSocket).'},
  liveTankers:{provider:'AISStream',license:'AISStream terms',reason:'Cle AISStream requise (WebSocket).'},
  fires:{provider:'NASA FIRMS',license:'NASA FIRMS terms',reason:'Cle MAP_KEY FIRMS requise.'},
  ucdpEvents:{provider:'UCDP',license:'UCDP terms',reason:'Jeton UCDP requis: API repond 401 sans en-tete x-ucdp-access-token.'},
};
const STATIC_REASON = 'La source embarque ce jeu de donnees dans son application, sans flux public lisible ici.';
const manifest = JSON.parse(fs.readFileSync(`${ROOT}/shared/source-attribution-manifest.json`, 'utf8'));
const byHost = new Map();
for (const entry of manifest.entries) if (!byHost.has(entry.host)) byHost.set(entry.host, entry);
const layers = [];
const seen = new Set();
for (const row of rows) {
  const key = row[1];
  if (seen.has(key)) continue;
  seen.add(key);
  const id = kebab(key);
  const live = LIVE[key];
  const keyed = KEY[key];
  const layer = { id, key, label: row[5], category: CATEGORY[key] || 'reference', access: live ? 'live' : keyed ? 'key' : 'static' };
  if (live) Object.assign(layer, { provider: live.provider, license: live.license, attribution: live.attribution, sourceUrl: live.url, reader: live.reader, unit: live.unit });
  if (live?.sample) layer.sample = live.sample;
  if (!live && keyed) Object.assign(layer, { provider: keyed.provider, license: keyed.license, attribution: keyed.provider, reason: keyed.reason });
  if (!live && !keyed) Object.assign(layer, { provider: 'worldmonitor, jeu de donnees embarque', license: 'Non declaree dans le catalogue source; a verifier avant rediffusion', attribution: `Catalogue de couches worldmonitor, entree ${key}`, reason: STATIC_REASON });
  layers.push(layer);
}
const catalogSrc = fs.readFileSync(`${ROOT}/shared/news-catalog.server.generated.ts`, 'utf8');
const catalog = JSON.parse(catalogSrc.slice(catalogSrc.indexOf('= {') + 2).replace(/;\s*$/, ''));
const excluded = fs.existsSync(EXCLUSIONS)
  ? new Set(JSON.parse(fs.readFileSync(EXCLUSIONS, 'utf8')).excluded.map((entry) => entry.url))
  : new Set();
function kebabFeed(name, index) {
  const slug = String(name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
  return `${slug || 'flux'}-${index}`;
}
// One row per URL, once: the six editions repeat each other, and the full
// edition is read first so its identifiers stay the ones already published.
const feeds = [];
const seenUrl = new Set();
const skipped = [];
for (const [edition, groups] of Object.entries(catalog.variantFeeds)) {
  for (const [category, list] of Object.entries(groups)) {
    for (const feed of list) {
      if (seenUrl.has(feed.url)) continue;
      seenUrl.add(feed.url);
      let host = '';
      try { host = new URL(feed.url).hostname; } catch { continue; }
      if (excluded.has(feed.url)) { skipped.push(feed.url); continue; }
      const fact = byHost.get(host);
      feeds.push({
        id: kebabFeed(feed.name, feeds.length + skipped.length + 1),
        name: feed.name,
        url: feed.url,
        host,
        category: edition === 'full' ? kebab(category) : kebab(`${edition}-${category}`),
        edition,
        provider: fact?.provider || host,
        attribution: fact?.attribution || `Credit ${host} et lien vers le flux d'origine.`,
        license: fact?.license || 'Conditions de l editeur; a verifier avant rediffusion',
        access: 'live',
      });
    }
  }
}
const payload = { version: 1, origin: 'worldmonitor 2.11.11 : faits de catalogue (couches, flux, fournisseurs, licences). Aucun code repris.', layers, feeds };
fs.writeFileSync(OUT, JSON.stringify(payload, null, 1) + '\n');
const tally = layers.reduce((acc, l) => ({ ...acc, [l.access]: (acc[l.access] || 0) + 1 }), {});
const editions = feeds.reduce((acc, f) => ({ ...acc, [f.edition]: (acc[f.edition] || 0) + 1 }), {});
console.log(JSON.stringify({ layers: layers.length, feeds: feeds.length, editions, exclus: skipped.length, ...tally }));
