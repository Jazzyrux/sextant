import {createHash} from 'node:crypto';
import {readFile,stat} from 'node:fs/promises';
import {resolve} from 'node:path';
import {Readable} from 'node:stream';
import site from './site-worker.mjs';
import {liveProxy} from './atlas-live-proxy.mjs';
import {readReceipt} from '../services/starnet/api/services/mandates.mjs';

// Cache mémoire du serveur local (même contrat que la liaison KV `AI_SESSIONS`).
const sessionStore=new Map();
const memorySessions={
  get:async(k)=>{const v=sessionStore.get(k);return v===undefined?null:{text:async()=>v};},
  put:async(k,v)=>{sessionStore.set(k,String(v));},
  delete:async(k)=>{sessionStore.delete(k);},
  list:async({prefix=''}={})=>({objects:[...sessionStore.keys()].filter((k)=>k.startsWith(prefix)).map((key)=>({key})),truncated:false}),
};

function reply(res,code,value){
  res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
  res.end(JSON.stringify(value));
}
function identify(req){
  const key=/^Bearer (\S+)$/i.exec(req.headers.authorization||'')?.[1];
  if(!key)return null;
  const id=createHash('sha256').update(key).digest('hex');
  const actor=JSON.parse(process.env.ATLAS_IDENTITIES||'{}')[id];
  return actor&&actor.id&&['provider','owner','reviewer'].includes(actor.role)?actor:null;
}
async function asset(req){
  const path=new URL(req.url).pathname;
  if(path.includes('..'))return Response.error();
  const allowed=/^\/data\/(layers|live-sources)\/[a-zA-Z0-9_.-]+\.json$/.test(path)
    ||/^\/data\/atlas-zones\/[a-zA-Z0-9_./-]+\.json$/.test(path)
    ||/^\/atlas\/referentiels\/[a-zA-Z0-9_./-]+\.json$/.test(path)
    ||/^\/atlas\/ai\/[a-zA-Z0-9_.-]+\.json$/.test(path)
    ||/^\/atlas\/taxis\/[a-zA-Z0-9_./-]+\.json$/.test(path)
    ||/^\/atlas\/catalogue-cas\/[a-zA-Z0-9_.-]+\.json$/.test(path)
  if(!allowed)return Response.error();
  try{
    const file=resolve('public'+path);
    const info=await stat(file);
    if(!info.isFile())return Response.error();
    return new Response(req.method==='HEAD'?null:await readFile(file),{headers:{'Content-Type':'application/json'}});
  }catch{return Response.error()}
}
/**
 * Origine publique de la requête reçue par le socle.
 *
 * Le Worker compare l'en-tête `Origin` du navigateur à l'origine de son
 * `request.url`. Le socle reconstruisait cette URL sur `http://localhost` :
 * toute requête d'assistant venant d'un nom public (Hetzner, tunnel) recevait
 * donc 403 « Origine refusée ». On garde l'origine réelle du proxy.
 */
export function atlasRequestOrigin(req){
  const first=(name)=>String(req.headers?.[name]||'').split(',')[0].trim();
  const proto=first('x-forwarded-proto')==='https'?'https':'http';
  const host=first('x-forwarded-host')||first('host')||'localhost';
  // Derrière un proxy TLS qui termine HTTPS, le schéma annoncé peut différer
  // de l'en-tête Origin. Si l'hôte de l'Origin est bien celui du proxy, on
  // garde son origine exacte ; un Origin étranger reste comparé puis refusé.
  const origin=first('origin');
  if(origin&&origin!=='null'){
    try{
      const parsed=new URL(origin);
      const hosts=[first('x-forwarded-host'),first('host')].filter(Boolean);
      if((parsed.protocol==='https:'||parsed.protocol==='http:')&&hosts.includes(parsed.host))return parsed.origin;
    }catch{}
  }
  try{return new URL(`${proto}://${host}`).origin;}catch{return 'http://localhost';}
}
export async function atlasHttp(req,res,next){
  const url=new URL(req.url,atlasRequestOrigin(req));
  const path=url.pathname;
  if(path.startsWith('/api/atlas/live/')){
    try{
      const result=await liveProxy(new Request(url,{method:req.method}),{},url);
      if(result){
        res.writeHead(result.status,Object.fromEntries(result.headers));
        if(result.body)return Readable.fromWeb(result.body).on('error',()=>res.destroy()).pipe(res);
        return res.end();
      }
    }catch{return reply(res,503,{error:'Relais live indisponible'});}
  }
  if(['/api/ai/catalog','/api/ai/sessions','/api/ai/chat','/api/ai/mcp','/api/ai/dossier-suite','/api/ai/contexte-decisif','/api/ai/constructibilite','/api/ai/prechauffage','/api/ai/investissement'].includes(path)){
    try{
      const env={ASSETS:{fetch:asset},AI_SESSIONS:memorySessions};
      let body;
      if(req.method==='POST'||req.method==='PATCH'){
        let size=0;const chunks=[];
        for await(const chunk of req){size+=chunk.length;if(size>(path==='/api/ai/chat'||path==='/api/ai/mcp'?524288:600000))return reply(res,413,{error:'Corps trop grand'});chunks.push(chunk);}
        body=Buffer.concat(chunks);
      }
      const headers={};
      for(const key of ['content-type','accept','origin','x-atlas-workspace'])if(req.headers[key])headers[key]=req.headers[key];
      const result=await site.fetch(new Request(url,{method:req.method,headers,body}),env);
      res.writeHead(result.status,Object.fromEntries(result.headers));
      if(result.body)return Readable.fromWeb(result.body).on('error',()=>res.destroy()).pipe(res);
      return res.end();
    }catch{return reply(res,503,{error:'Service IA indisponible'});}
  }
    if(!['/api/atlas/inventory','/api/atlas/zones','/api/atlas/catalogue-cas','/api/atlas/simulation','/api/atlas/simulation-qualite','/api/atlas/wfs-zone','/api/atlas/zone-flux','/api/atlas/zone-sources','/api/atlas/zone-travel','/api/atlas/zone-referentials','/api/catalogue/asset','/api/atlas/wfs','/api/atlas/news','/api/atlas/air','/api/atlas/roads','/api/atlas/taxis','/api/atlas/gtfs','/api/atlas/plans','/api/atlas/shards','/api/atlas/market','/api/atlas/collab','/api/atlas/missions','/api/atlas/studies','/api/starnet/mandate'].includes(path))return next();
  try {
    if(path==='/api/atlas/inventory'||path==='/api/atlas/zones'||path==='/api/atlas/catalogue-cas'||path==='/api/atlas/simulation'||path==='/api/atlas/wfs-zone'||path==='/api/atlas/zone-flux'||path==='/api/atlas/zone-sources'||path==='/api/atlas/zone-travel'||path==='/api/atlas/zone-referentials'||path==='/api/catalogue/asset'||path==='/api/atlas/wfs'||path==='/api/atlas/news'||path==='/api/atlas/air'||path==='/api/atlas/roads'||path==='/api/atlas/taxis'||path==='/api/atlas/gtfs'){
      if(!['GET','HEAD'].includes(req.method))return reply(res,405,{error:'Lecture uniquement'});
      const env={ASSETS:{fetch:asset}};
      if(process.env.OPENSKY_CLIENT_ID&&process.env.OPENSKY_CLIENT_SECRET){env.OPENSKY_CLIENT_ID=process.env.OPENSKY_CLIENT_ID;env.OPENSKY_CLIENT_SECRET=process.env.OPENSKY_CLIENT_SECRET;}
      const result=await site.fetch(new Request(url,{method:req.method}),env);
      res.writeHead(result.status,Object.fromEntries(result.headers));
      if(result.body)return Readable.fromWeb(result.body).on('error',()=>res.destroy()).pipe(res);
      return res.end();
    }
    if(!process.env.ATLAS_IDENTITIES)return reply(res,503,{error:'Identités serveur non configurées. Les brouillons restent locaux.'});
    const actor=identify(req);
    if(!actor)return reply(res,401,{error:'Identité inconnue'});
    if(path==='/api/starnet/mandate'){
      const {mandateController}=await import('../services/starnet/api/controllers/mandates.mjs');
      return await mandateController(req,res,next);
    }
    let body;
    if(req.method==='GET')body={action:'get',id:url.searchParams.get('id')};
    else if(req.method==='POST'){
      if(!/^application\/json\b/i.test(req.headers['content-type']||''))return reply(res,415,{error:'JSON requis'});
      let size=0;const chunks=[];
      for await(const chunk of req){
        size+=chunk.length;
        if(size>131072)return reply(res,413,{error:'Dossier trop volumineux'});
        chunks.push(chunk);
      }
      try{body=JSON.parse(Buffer.concat(chunks).toString())}catch{return reply(res,400,{error:'JSON invalide'})}
    }else return reply(res,405,{error:'Méthode refusée'});
    if(['/api/atlas/plans','/api/atlas/shards','/api/atlas/market','/api/atlas/collab'].includes(path)){
      if(req.method!=='POST')return reply(res,405,{error:'POST requis'});
      if(!body||typeof body!=='object'||Array.isArray(body))return reply(res,400,{error:'Objet requis'});
      const handle=path.endsWith('/plans')?(await import('./atlas-plans.mjs')).plans:
        path.endsWith('/shards')?(await import('./atlas-shards.mjs')).shards:
        path.endsWith('/market')?(await import('./atlas-market.mjs')).market:(await import('./atlas-collab.mjs')).collaborate;
      return reply(res,200,await handle(body,actor));
    }
    const {transact}=await import('./atlas-store.mjs');
    const result=transact(path.endsWith('studies')?'study':'mission',body,actor);
    const mission=result.mission;
    // Verify on each owner read. Never persist a derived verification flag,
    // trust the browser's cached receipt, or make it a supplier's proof.
    if(mission)for(const task of mission.tasks||[]){
      delete task.receipt;
      if(actor.role!=='owner'||actor.id!==mission.owner)continue;
      const receipt=readReceipt(actor.id,mission.id,task.id);
      task.receipt=receipt?{
        verified:true,runId:receipt.runId,agentId:receipt.agentId,completedAt:receipt.completedAt,
        deliverable:{sha256:receipt.deliverable.sha256},
      }:null;
    }
    return reply(res,200,result);
  }catch(e){
    if(res.headersSent)return res.destroy();
    if([400,403,404,409,422].includes(e.status))return reply(res,e.status,{error:e.message});
    return reply(res,503,{error:'Service indisponible. Aucune confirmation reçue.'});
  }
}
export function atlasPlugin(){
  function mount(server){server.middlewares.use(atlasHttp)}
  return {name:'atlas-ledger',configureServer:mount,configurePreviewServer:mount};
}
