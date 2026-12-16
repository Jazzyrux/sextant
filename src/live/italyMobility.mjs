/**
 * Couches italiennes. Construire avec python3 scripts/it-mobilite.py.
 * Contrôle local : node src/live/italyMobility.mjs public/data/it-mobilite
 * Dans ATLAS : await italyMobility('fuel') ou await italyMobility('stops').
 */
import {normalizeGeoJson} from './adapters.mjs';

export async function italyMobility(layer, read = async file => {
  const response = await fetch('/data/it-mobilite/'+file);
  if(!response.ok) throw Error('Données italiennes non disponibles : '+response.status);
  return response.json();
}) {
  if(!['fuel','stops'].includes(layer)) throw RangeError(layer);
  const [manifest, geo] = await Promise.all([read('manifest.json'), read(layer+'.geojson')]);
  const features = normalizeGeoJson(geo);
  if(!features.length || features.length !== manifest.layers[layer] ||
     new Set(features.map(f => f.id)).size !== features.length ||
     features.some(f => !f.id.startsWith('it:') || !(f.lon>=6 && f.lon<=19 && f.lat>=35 && f.lat<=48))) {
    throw Error('Couche italienne incohérente : '+layer);
  }
  if(layer==='fuel' && features.reduce((n,p)=>n+p.props.offers.length,0)!==manifest.counts.prices_joined){
    throw Error('Jointure MIMIT incomplète');
  }
  return {features, meta:{protocol:'geojson', count:features.length, region:'IT',
    source:layer==='fuel'?'MIMIT':'MobilityData / GTFS CC BY 4.0',
    extract:layer==='fuel'?manifest.extract_mimit:null}};
}

if(typeof process!=='undefined' && process.argv?.[1]?.endsWith('/italyMobility.mjs')){
  const {readFile}=await import('node:fs/promises');
  const load=async name=>JSON.parse(await readFile((process.argv[2]||'public/data/it-mobilite')+'/'+name,'utf8'));
  for(const layer of ['fuel','stops'])console.log((await italyMobility(layer,load)).meta);
}
