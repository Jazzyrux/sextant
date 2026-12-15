// Durable, single-volume deduplication. A stale claim requires reconciliation,
// never automatic re-execution after a timeout or a process crash.
import {createHash,randomUUID} from 'node:crypto';
import {mkdirSync,writeFileSync,readFileSync,renameSync,existsSync,unlinkSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../../../../',import.meta.url));
const hash=data=>createHash('sha256').update(data).digest('hex');
const identifier=value=>typeof value==='string'&&/^[a-z0-9][a-z0-9._:-]{0,119}$/i.test(value);
function fail(status,message){throw Object.assign(new Error(message),{status});}
function fileFor(owner,missionId,taskId){
  const dir=process.env.ATLAS_DB_FILE?dirname(process.env.ATLAS_DB_FILE):join(root,'.gev');
  return join(dir,'mandates',hash(JSON.stringify([owner,missionId,taskId]))+'.json');
}
export function readReceipt(owner,missionId,taskId){
  try{
    const r=JSON.parse(readFileSync(fileFor(owner,missionId,taskId),'utf8'));
    if(r.owner!==owner||r.missionId!==missionId||r.taskId!==taskId||!r.runId||
       !/^\.gev\/starnet\/city-runs\/[a-z0-9_.-]+\.md$/i.test(r.deliverable.file))return null;
    return hash(readFileSync(join(root,r.deliverable.file)))===r.deliverable.sha256?r:null;
  }catch{return null;}
}
export async function executeMandate(owner,body,{readMission,produceCell}){
  const {missionId,taskId,agentId}=body||{};
  if(!owner||![missionId,taskId,agentId].every(identifier))fail(400,'Identifiants invalides.');
  const mission=readMission(missionId);
  if(!mission||mission.owner!==owner)fail(403,'Mandant non autorisé.');
  const task=mission.tasks?.find(t=>t.id===taskId);
  if(!task)fail(404,'Mandat absent.');
  const request={missionId,taskId,goal:task.goal,stop:task.stop,date:task.date};
  const model=String(body.model||'').trim();
  if(model&&!/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}$/.test(model))fail(400,'Modèle invalide.');
  const fingerprint=hash(JSON.stringify({request,agentId,model}));
  const file=fileFor(owner,missionId,taskId);
  if(existsSync(file)){
    const receipt=readReceipt(owner,missionId,taskId);
    if(!receipt||receipt.fingerprint!==fingerprint)fail(409,'Mandat occupé ou à rapprocher du journal.');
    return receipt;
  }
  if(process.env.ATLAS_STARNET_EXECUTION!=='1')fail(503,'Exécution désactivée sur ce serveur.');
  if(body.confirm!==true||mission.proof||task.proof||!['À faire','En cours'].includes(task.state))fail(409,'Mandat non exécutable.');
  if(![task.goal,task.stop].every(v=>typeof v==='string'&&v.trim()&&v.length<=1000))fail(400,'Objectif et condition d’arrêt obligatoires.');
  const expired=date=>!/^\d{4}-\d\d-\d\d$/.test(date)||!(Date.parse(date+'T23:59:59.999Z')>=Date.now());
  if(expired(mission.due)||expired(task.date))fail(409,'Échéance dépassée ou invalide.');
  const costs=(mission.items||[]).map(i=>Number(i.cost));
  if(!Number.isFinite(+mission.budget)||costs.some(c=>!Number.isFinite(c)||c<0)||costs.reduce((a,b)=>a+b,0)>+mission.budget+1e-8)fail(409,'Budget non conforme.');
  mkdirSync(dirname(file),{recursive:true,mode:0o700});
  try{writeFileSync(file,JSON.stringify({fingerprint,startedAt:Date.now()}),{flag:'wx',mode:0o600});}
  catch(err){if(err.code==='EEXIST')fail(409,'Mandat déjà réservé.');throw err;}
  let result;
  try {result=await produceCell({agentId,model},request);}
  catch(err){
    // Only pre-dispatch refusals release a claim. A timed-out process may
    // already have run and must never be replayed automatically.
    const status={ProduceInvalidAgent:400,ProduceInvalidModel:400,ProduceConflict:409,
      ProduceUnknownAgent:404,ProduceRosterUnreadable:503}[err?.constructor?.name];
    if(status){unlinkSync(file);fail(status,err.message);}
    throw err;
  }
  const d=result.deliverable;
  if(!d?.runId||d.agentId!==agentId||d.taskId!==taskId||d.missionId!==missionId||!d.sha256)fail(502,'Livrable non corrélé.');
  const receipt={owner,missionId,taskId,agentId,model:result.model,fingerprint,runId:d.runId,
    deliverable:{file:d.file,sha256:d.sha256},completedAt:new Date().toISOString()};
  const temp=file+'.'+randomUUID();
  writeFileSync(temp,JSON.stringify(receipt),{flag:'wx',mode:0o600});renameSync(temp,file);
  const verified=readReceipt(owner,missionId,taskId);
  if(!verified)fail(502,'Preuve indisponible ou modifiée.');
  return verified;
}
