/**
 * Le Worker du site publié.
 *
 * Il sert `dist/` tel quel, et ajoute une seule route : le relais des morceaux
 * cadastraux, `/api/cadastre/asset?url=…`.
 *
 * GitHub ne donne aucun en-tête CORS à ses assets de Release : la carte en
 * ligne ne peut pas les lire en direct. Le Worker lit la même URL côté serveur,
 * refuse tout ce qui n'est pas `github.com/Jazzyrux/sextant/releases/download/`
 * et renvoie les octets du morceau avec `application/json`.
 */
const ROUTE = '/api/cadastre/asset';
// Le catalogue CKAN est publié de la même façon : des morceaux en Release,
// lus par le même relais, sous une route propre.
const ROUTE_CATALOGUE = '/api/catalogue/asset';
// Les services WFS et les archives Atom des PPRN / PLU n'envoient aucun en-tête
// CORS : même relais côté serveur, limité aux hôtes publics de ces services.
const ROUTE_WFS = '/api/atlas/wfs';
const HOTES_WFS = new Set([
  'ogc.geo-ide.developpement-durable.gouv.fr',
  'datacarto.open-datara.fr',
  'atom.geo-ide.developpement-durable.gouv.fr',
  'data.grandlyon.com',
  'ministere-culture.s3.sbg.io.cloud.ovh.net',
  'api.oura3.cityway.fr',
  'www.pigma.org',
  'tsi.grandest2.cityway.fr',
  'mobi-iti-pdl.okina.fr',
  'www.korrigo.bzh',
  'fr.ftp.opendatasoft.com',
  'static.data.gouv.fr',
  'eu.ftp.opendatasoft.com',
  'www.vigicrues.gouv.fr',
]);
const HOTE = 'github.com';
const CHEMIN = /^\/Jazzyrux\/sextant\/releases\/download\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+\.json$/;

/** L'URL de Release acceptée, ou `null`. */
export function releaseUrl(value) {
  let url;
  try {
    url = new URL(String(value || ''));
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.hostname !== HOTE) return null;
  if (!CHEMIN.test(url.pathname)) return null;
  if (url.search || url.hash) return null;
  return url;
}

/** L'URL WFS, Atom ou GeoJSON publique acceptée, ou `null`. */
export function donneesUrl(value) {
  let url;
  try {
    url = new URL(String(value || ''));
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (!HOTES_WFS.has(url.hostname)) return null;
  if (url.hostname === 'data.grandlyon.com' && !/^\/geoserver\//.test(url.pathname)) return null;
  if (url.hostname === 'atom.geo-ide.developpement-durable.gouv.fr' && !/^\/atomArchive\/GetResource$/.test(url.pathname))
    return null;
  if (url.hostname === 'datacarto.open-datara.fr' && !/^\/(?:wfs(?:\/[0-9a-f-]{36})?|cgi-bin\/mapservwfs)$/.test(url.pathname))
    return null;
  if (url.hostname === 'ogc.geo-ide.developpement-durable.gouv.fr' && !/^\/wxs$/.test(url.pathname)) return null;
  if (url.hostname === 'ministere-culture.s3.sbg.io.cloud.ovh.net' && !/^\/POP\/merimee\.csv$/.test(url.pathname))
    return null;
  if (url.hostname === 'api.oura3.cityway.fr' && !/^\/dataflow\/offre-tc\/download$/.test(url.pathname)) return null;
  if (url.hostname === 'www.pigma.org' && url.pathname !== '/public/opendata/nouvelle_aquitaine_mobilites/publication/naq-aggregated-gtfs.zip')
    return null;
  if (url.hostname === 'tsi.grandest2.cityway.fr' && url.pathname !== '/ftp/opendata/REGION_GRANDEST.gtfs.zip') return null;
  if (url.hostname === 'mobi-iti-pdl.okina.fr' && url.pathname !== '/static/mobiiti_technique/gtfs_global.zip') return null;
  if (url.hostname === 'www.korrigo.bzh' && url.pathname !== '/ftp/OPENDATA/KORRIGOBRET.gtfs.zip') return null;
  if (url.hostname === 'fr.ftp.opendatasoft.com' && url.pathname !== '/centrevaldeloire/OKINAGTFS/GTFS_AGREGE/JVMALIN.zip')
    return null;
  if (url.hostname === 'static.data.gouv.fr' && !/^\/resources\/base-de-donnees-multimodale-des-reseaux-de-transport-public-normands\/.*\.zip$/.test(url.pathname))
    return null;
  if (url.hostname === 'eu.ftp.opendatasoft.com' && url.pathname !== '/stif/GTFS/IDFM-gtfs.zip') return null;
  if (url.hostname === 'www.vigicrues.gouv.fr' && !/^\/services\/InfoVigiCru\.geojson$/.test(url.pathname))
    return null;
  return url;
}

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

async function relay(request, url) {
  const cible = releaseUrl(url.searchParams.get('url'));
  if (!cible) return json(400, { ok: false, reason: 'URL de Release refusée' });
  let erreur = null;
  const amont = await fetch(cible, {
    headers: { Accept: 'application/octet-stream' },
    redirect: 'follow',
  }).catch((error) => {
    erreur = String(error?.message || error);
    return null;
  });
  if (!amont?.ok || !amont.body)
    return json(502, {
      ok: false,
      reason: 'Release illisible',
      status: amont?.status ?? null,
      erreur,
    });
  const entetes = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'public, max-age=31536000, immutable',
  });
  const taille = amont.headers.get('Content-Length');
  if (taille) entetes.set('Content-Length', taille);
  return new Response(request.method === 'HEAD' ? null : amont.body, { status: 200, headers: entetes });
}

async function relaisDonnees(request, url) {
  const cible = donneesUrl(url.searchParams.get('url'));
  if (!cible) return json(400, { ok: false, reason: 'URL de données refusée' });
  let erreur = null;
  const entetesAmont = { Accept: 'application/gml+xml, application/json, application/zip, */*' };
  const range = request.headers.get('Range');
  if (range) entetesAmont.Range = range;
  const amont = await fetch(cible, {
    headers: entetesAmont,
    redirect: 'follow',
  }).catch((error) => {
    erreur = String(error?.message || error);
    return null;
  });
  if (!amont?.ok || !amont.body)
    return json(502, {
      ok: false,
      reason: 'Source de données illisible',
      status: amont?.status ?? null,
      erreur,
    });
  const entetes = new Headers({
    'Content-Type': amont.headers.get('Content-Type') || 'application/octet-stream',
    'Cache-Control': 'no-store',
  });
  const taille = amont.headers.get('Content-Length');
  if (taille) entetes.set('Content-Length', taille);
  const contentRange = amont.headers.get('Content-Range');
  if (contentRange) entetes.set('Content-Range', contentRange);
  const acceptRanges = amont.headers.get('Accept-Ranges');
  if (acceptRanges) entetes.set('Accept-Ranges', acceptRanges);
  return new Response(request.method === 'HEAD' ? null : amont.body, { status: amont.status, headers: entetes });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (['/api/atlas/plans','/api/atlas/shards','/api/atlas/market','/api/atlas/collab','/api/atlas/missions','/api/atlas/studies','/api/starnet/mandate'].includes(url.pathname)) {
      if (!env.ATLAS_SERVICE?.fetch) return json(503,{error:'Service ATLAS non relié. Brouillon local conservé.'});
      const headers = new Headers();
      for(const key of ['authorization','content-type']) if(request.headers.has(key))headers.set(key,request.headers.get(key));
      return env.ATLAS_SERVICE.fetch(new Request(request,{headers,redirect:'manual'}));
    }
    if (url.pathname === "/api/atlas/inventory") return request.method === "GET" ? inventory(request,env) : json(405,{ok:false});
    if (url.pathname === ROUTE || url.pathname === ROUTE_CATALOGUE) {
      if (request.method !== 'GET' && request.method !== 'HEAD')
        return json(405, { ok: false, reason: 'GET ou HEAD seulement' });
      return relay(request, url);
    }
    if (url.pathname === ROUTE_WFS) {
      if (request.method !== 'GET' && request.method !== 'HEAD')
        return json(405, { ok: false, reason: 'GET ou HEAD seulement' });
      return relaisDonnees(request, url);
    }
    return env.ASSETS.fetch(request);
  },
};

// Audit borné des index et de quatre en-têtes de fichiers au maximum.
async function inventory(request, env) {
  const read = async path => {
    const res = await env.ASSETS.fetch(new Request(new URL(path,request.url)));
    if (!res.ok) throw Error(String(res.status));
    return res.json();
  };
  const [layers,sources] = await Promise.allSettled([
    read('/data/layers/index.json'), read('/data/live-sources/index.json')
  ]);
  const list = layers.value?.layers;
  const live = sources.value;
  const ids = new Set(), groups=Object.create(null), paths=[], names=new Set();
  let dated=0,duplicates=0,invalid=0, licensed=0;
  for(const row of Array.isArray(list)?list:[]){
    if(typeof row?.id!=='string'||!/^[a-zA-Z0-9._-]+$/.test(row.id)){invalid++;continue}
    if(ids.has(row.id)){duplicates++;continue}
    ids.add(row.id);
    if(row.readAt && Number.isFinite(+new Date(row.readAt))) dated++;
    if(row.license)licensed++;
    const unit=String(row.unit||'inconnue');
    groups[unit]=(groups[unit]||0)+1;
    paths.push('/data/layers/'+row.id+(row.parts>1?'.part-01':'')+'.json');
  }
  const chunks=Array.isArray(live?.shards)?live.shards:[];
  let declared=0;
  for(const c of chunks){
    if(!/^live-sources\/[a-zA-Z0-9_-]+$/.test(c?.nom)||!Number.isSafeInteger(c.entrees)||c.entrees<0)continue;
    names.add(c.nom);declared+=c.entrees;
  }
  const reports=ids.size?{count:ids.size,dated,duplicates,invalid,licensed,groups,at:layers.value.writtenAt}:null;
  const feeds=chunks.length?{count:live.count,parts:chunks.length,at:live.auditDate,
    consistent:names.size===chunks.length&&declared===live.count}:null;
  const toCheck=new Set();
  for(const files of [paths,Array.from(names,n=>'/data/'+n+'.json')]){
    if(files.length){toCheck.add(files[0]);toCheck.add(files.at(-1))}
  }
  const checks=await Promise.all([...toCheck].map(async path=>{
    try{
      const res=await env.ASSETS.fetch(new Request(new URL(path,request.url),{method:'HEAD'}));
      return res.ok && /json/i.test(res.headers.get('content-type')||'');
    }catch{return false}
  }));
  const sample={tested:checks.length,ok:checks.filter(Boolean).length};
  const consistent=Boolean(reports&&feeds?.consistent&&!duplicates&&!invalid&&dated===ids.size);
  // Aucun certificat de disponibilité globale sur un simple échantillon.
  const complete=consistent&&sample.ok===sample.tested&&sample.tested===paths.length+names.size&&!list.some(row=>row?.parts>1);
  return json(reports||feeds?200:503,{version:1,reports,feeds,consistent,sample,complete});
}
