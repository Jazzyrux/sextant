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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/atlas/inventory") return request.method === "GET" ? inventory(request,env) : json(405,{ok:false});
    if (url.pathname === ROUTE || url.pathname === ROUTE_CATALOGUE) {
      if (request.method !== 'GET' && request.method !== 'HEAD')
        return json(405, { ok: false, reason: 'GET ou HEAD seulement' });
      return relay(request, url);
    }
    return env.ASSETS.fetch(request);
  },
};

// Lecture indépendante des deux index publiés. Aucun téléchargement de paquet.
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
  const ids = new Set();
  const groups = {};
  let dated=0;
  if (Array.isArray(list)) for(const row of list){
    if(!row?.id || ids.has(row.id)) continue;
    ids.add(row.id);
    if(row.readAt) dated++;
    const unit=String(row.unit||'inconnue');
    if(!Object.hasOwn(groups,unit)) Object.defineProperty(groups,unit,{value:0,writable:true,enumerable:true});
    groups[unit]++;
  }
  const chunks=Array.isArray(live?.shards)?live.shards:null;
  const reports=ids.size?{count:ids.size,dated,groups,at:layers.value.writtenAt}:null;
  const feeds=chunks?.length?{count:live.count,parts:chunks.length,at:live.auditDate,
    consistent:chunks.reduce((n,p)=>n+Number(p?.entrees||0),0)===live.count}:null;
  return json(reports||feeds?200:503,{version:1,reports,feeds,complete:Boolean(reports&&feeds?.consistent)});
}
