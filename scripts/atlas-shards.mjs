// Local coordination, optional independent Node peers with the same public files.
// ATLAS_SHARD_PEERS=[{"origin":"https://host","token":"service token"}].
// Never forward the caller's credentials, a file name supplied by a client,
// arbitrary destinations, or the content of a point layer.
import {readFile,realpath,stat} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {setImmediate as yieldTurn} from 'node:timers/promises';

function check(ok,message,status=422){
  if(!ok)throw Object.assign(new Error(message),{status});
}
function fields(o,allowed){
  return o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(k=>allowed.includes(k));
}
function validate(body,actor){
  check(actor?.id&&['owner','reviewer'].includes(actor.role),'Identité de calcul requise',403);
  check(fields(body,['id','origin','limits','readAt','part','slices','fingerprint']),'Paramètres de calcul invalides');
  const {id,origin,limits,readAt}=body;
  check(typeof id==='string'&&/^[A-Za-z0-9_-][A-Za-z0-9._-]{0,159}$/.test(id),'Identifiant de relevé invalide');
  check(fields(origin,['lat','lon'])&&Number.isFinite(origin.lat)&&Number.isFinite(origin.lon)&&Math.abs(origin.lat)<=90&&Math.abs(origin.lon)<=180,'Coordonnées invalides');
  check(Array.isArray(limits)&&limits.length===3&&limits.every((v,i)=>Number.isFinite(v)&&v>=0.001&&v<=20016&&(!i||v>limits[i-1])),'Rayons invalides');
  check(Number.isSafeInteger(readAt)&&readAt>0,'Horodatage de relevé requis');
  if(body.part===undefined)check(body.fingerprint===undefined&&body.slices===undefined,'Partition non demandée');
}
const digest=data=>createHash('sha256').update(data).digest('hex');
const valid=(v,max)=>(typeof v==='number'||(typeof v==='string'&&v.trim()))&&Math.abs(v)<=max;
async function count(points,start,end,{origin,limits}){
  const counts=[0,0,0,0,0],rad=Math.PI/180,cos=Math.cos(origin.lat*rad);
  for(let i=start;i<end;i++){
    if(i>start&&i%16384===0)await yieldTurn();
    const p=points[i];
    if(!valid(p?.lat,90)||!valid(p?.lon,180)){counts[4]++;continue}
    const h=Math.sin((p.lat-origin.lat)*rad/2)**2+cos*Math.cos(p.lat*rad)*Math.sin((p.lon-origin.lon)*rad/2)**2;
    const km=12742*Math.asin(Math.sqrt(Math.min(1,h)));
    counts[km<=limits[0]?0:km<=limits[1]?1:km<=limits[2]?2:3]++;
  }
  return counts;
}
function configured(raw){
  try{
    const unique=new Map();
    for(const p of JSON.parse(raw||'[]')){
      const url=new URL(p.origin);
      const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
      if(!(url.protocol==='https:'||(local&&url.protocol==='http:'))||
         url.username||url.password||url.pathname!=='/'||url.search||url.hash||
         typeof p.token!=='string'||!/^\S+$/.test(p.token))continue;
      unique.set(url.origin,{origin:url.origin,token:p.token});
      if(unique.size===3)break;
    }
    return [...unique.values()];
  }catch{return []}
}
async function ask(peer,body,expected,timeout){
  const response=await fetch(peer.origin+'/api/atlas/shards',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(timeout),
    headers:{authorization:'Bearer '+peer.token,'content-type':'application/json'},
    body:JSON.stringify(body)
  });
  check(response.ok&&response.headers.get('content-type')?.includes('application/json'),'Réponse illisible');
  let text='';
  const decoder=new TextDecoder();
  for await(const chunk of response.body){
    text+=decoder.decode(chunk,{stream:true});
    check(text.length<=4096,'Réponse trop longue');
  }
  const r=JSON.parse(text+decoder.decode());
  check(r.mode==='part'&&r.id===body.id&&r.readAt===body.readAt&&r.fingerprint===body.fingerprint&&
    r.part===body.part&&r.slices===body.slices&&r.total===expected&&
    Array.isArray(r.counts)&&r.counts.length===5&&
    r.counts.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=expected)&&
    r.counts.reduce((a,b)=>a+b,0)===expected,'Résultat de partition invalide');
  return r.counts;
}

// Factory for server-side injection and isolated integration tests. The HTTP
// route only calls shards(body,actor) with the two arguments validated above.
export function createShardRunner({directory=resolve('public/data/layers'),peers,timeout=4500}={}){
  let active=0;
  return async function run(body,actor){
    validate(body,actor);
    const {id,origin,limits,readAt,part}=body;
    const start=performance.now();
    check(active<5,'Serveur de calcul occupé',409);
    active++;
    try{
      const folder=await realpath(directory);
      async function read(name){
        const path=await realpath(resolve(folder,name));
        check(dirname(path)===folder,'Fichier public indisponible',404);
        const info=await stat(path);
        check(info.isFile()&&info.size<=64*1024*1024,'Fichier trop volumineux pour ce calcul');
        return readFile(path);
      }
      const {layers}=JSON.parse(await read('index.json'));
      const layer=layers.find(d=>d.id===id);
      check(layer&&Number.isSafeInteger(layer.points)&&layer.points>0,'Relevé ponctuel embarqué requis',404);
      check(readAt===layer.readAt,'Version différente du relevé',409);
      const parts=layer.parts||1;
      check(Number.isInteger(parts)&&parts>0&&parts<=32,'Découpage non pris en charge');
      const endpoints=part===undefined?configured(peers??process.env.ATLAS_SHARD_PEERS):[];
      const slices=part===undefined?(parts===1?Math.min(layer.points,1+endpoints.length):parts):body.slices;
      check(Number.isInteger(slices)&&(parts===1?slices>=1&&slices<=Math.min(4,layer.points):slices===parts),'Nombre de partitions invalide');
      async function load(i){
        const bytes=await read(id+(parts===1?'':'.part-'+String(i+1).padStart(2,'0'))+'.json');
        const data=JSON.parse(bytes);
        check(Array.isArray(data.points)&&data.ok!==false&&(!data.id||data.id===id),'Contenu du relevé invalide',409);
        return {points:data.points,hash:digest(bytes)};
      }
      if(part!==undefined)check(Number.isInteger(part)&&part>=0&&part<slices&&typeof body.fingerprint==='string','Partition invalide');
      const common=parts===1?await load(0):null;
      const counts=[0,0,0,0,0];
      let remoteParts=0,fallbackParts=0,total=0;
      const workers=new Set();
      async function processPart(i,peer){
        const {points,hash}=common||await load(i);
        const begin=common?Math.floor(points.length*i/slices):0;
        const end=common?Math.floor(points.length*(i+1)/slices):points.length;
        const fingerprint=digest(JSON.stringify([hash,id,readAt,origin.lat,origin.lon,limits,i,slices]));
        if(part!==undefined){
          check(fingerprint===body.fingerprint,'Empreinte différente',409);
          return {mode:'part',id,readAt,fingerprint,part:i,slices,total:end-begin,counts:await count(points,begin,end,body)};
        }
        let result;
        if(peer){
          try{
            result=await ask(peer,{id,origin,limits,readAt,part:i,slices,fingerprint},end-begin,timeout);
            remoteParts++;workers.add(peer.origin);
          }catch{fallbackParts++}
        }
        if(!result)result=await count(points,begin,end,body);
        for(let k=0;k<5;k++)counts[k]+=result[k];
        total+=end-begin;
      }
      if(part!==undefined)return await processPart(part);
      // Only one in-flight part per peer, one local lane. Never count a failed
      // attempt twice; every rejected part is recomputed against the same bytes.
      const lanes=Math.min(slices,endpoints.length+1);
      const jobs=Array.from({length:lanes},async(_,lane)=>{
        for(let i=lane;i<slices;i+=lanes)await processPart(i,endpoints[lane-1]);
      });
      const failed=(await Promise.allSettled(jobs)).find(r=>r.status==='rejected');
      if(failed)throw failed.reason;
      check(total===layer.points,'Nombre de positions différent du manifeste',409);
      const mode=remoteParts?(fallbackParts?'mixed':'distributed'):(fallbackParts?'fallback':'local');
      return {id,readAt,mode,total,counts,remoteParts,localParts:slices-remoteParts,fallbackParts,peers:workers.size,ms:performance.now()-start};
    }finally{active--}
  };
}
export const shards=createShardRunner();
