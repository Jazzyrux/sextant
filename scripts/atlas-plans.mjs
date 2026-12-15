// One immutable revision per successful save, in the same transaction as the
// mission read. No runner, network call or supplier action is reachable here.
import {DatabaseSync} from 'node:sqlite';
import {existsSync} from 'node:fs';
import {homedir} from 'node:os';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';

function check(ok,message,status=422){
  if(!ok)throw Object.assign(new Error(message),{status});
}
function cents(value){
  check(typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=1e10&&Math.abs(value*100-Math.round(value*100))<1e-4,'Estimation en AUD invalide.');
  return Math.round(value*100);
}
function validate(mission,list){
  const tasks=new Map(mission.tasks.map(t=>[t.id,t]));
  check(Array.isArray(list)&&list.length>0&&list.length<=tasks.size,'Plan vide ou trop de mandats.');
  const free=cents(mission.budget)-mission.items.reduce((n,item)=>n+cents(item.cost),0);
  const byId=new Map();
  let total=0;
  for(const step of list){
    check(tasks.has(step?.id)&&!byId.has(step.id),'Mandat absent ou dupliqué.');
    const {id,agent,priority,cost,deps}=step;
    check(typeof agent==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(agent),'Identifiant d’agent invalide.');
    check([1,2,3].includes(priority),'Priorité invalide.');
    check(Array.isArray(deps)&&deps.every(d=>d!==id&&tasks.has(d))&&new Set(deps).size===deps.length,'Prérequis inconnus, répétés ou circulaires.');
    const price=cents(cost);
    total+=price;
    check(total<=free,'Les ressources et les fiches dépassent le plafond de la mission.');
    byId.set(id,{id,agent,priority,cost:price/100,deps:[...deps]});
  }
  check(mission.tasks.every(t=>t.proof||byId.has(t.id)),'Configure tous les mandats encore ouverts avant de publier.');
  const outgoing=new Map(),pending=new Map(),queue=[];
  for(const step of byId.values()){
    const deps=step.deps.filter(id=>byId.has(id));
    pending.set(step.id,deps.length);
    if(!deps.length)queue.push(step.id);
    for(const dep of deps){
      if(!outgoing.has(dep))outgoing.set(dep,[]);
      outgoing.get(dep).push(step.id);
    }
  }
  for(const id of queue)for(const child of outgoing.get(id)||[]){
    pending.set(child,pending.get(child)-1);
    if(pending.get(child)===0)queue.push(child);
  }
  check(queue.length===byId.size,'Cycle de dépendances. Retire au moins un prérequis.');
  return [...byId.values()];
}
export function plans(body,actor){
  const {action,missionId,version,steps}=body||{};
  check(['get','save'].includes(action)&&typeof missionId==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(missionId),'Demande de plan invalide.');
  const file=resolve(process.env.ATLAS_DB_FILE||resolve(homedir(),'.atlas','ledger.sqlite'));
  const denied='Plan réservé au propriétaire de la mission.';
  check(actor?.role==='owner'&&typeof actor.id==='string'&&actor.id.trim()&&existsSync(file),denied,403);
  const db=new DatabaseSync(file);
  try{
    db.exec('PRAGMA busy_timeout=5000; BEGIN IMMEDIATE');
    check(db.prepare("SELECT 1 FROM sqlite_master WHERE name='atlas_docs' AND type='table'").get(),denied,403);
    const row=db.prepare("SELECT body FROM atlas_docs WHERE kind='mission' AND id=?").get(missionId);
    const mission=row&&JSON.parse(row.body);
    check(mission?.owner===actor.id,denied,403);
    db.exec('CREATE TABLE IF NOT EXISTS atlas_plans(mission TEXT NOT NULL,revision INTEGER NOT NULL,body TEXT NOT NULL,PRIMARY KEY(mission,revision))');
    const latest=db.prepare('SELECT body FROM atlas_plans WHERE mission=? ORDER BY revision DESC LIMIT 1').get(missionId);
    let plan=latest?JSON.parse(latest.body):{missionId,version:0,steps:[],updatedAt:null};
    if(action==='save'){
      check(!mission.proof,'Mission clôturée. Le plan est en lecture seule.',409);
      check(version===plan.version,'Conflit de versions. Consulte la version '+plan.version+' avant de publier.',409);
      plan={missionId,version:version+1,steps:validate(mission,steps),updatedAt:Date.now()};
      const encoded=JSON.stringify(plan);
      db.prepare('INSERT INTO atlas_plans VALUES (?,?,?)').run(missionId,plan.version,encoded);
      db.prepare('INSERT INTO atlas_events VALUES (?,?,?,?,?,?)').run('plan',missionId,actor.id,'save',plan.updatedAt,createHash('sha256').update(encoded).digest('hex'));
    }
    db.exec('COMMIT');
    return {plan};
  }finally{db.close()}
}
