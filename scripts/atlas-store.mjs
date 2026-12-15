import {validateOffer} from './atlas-market.mjs';
import { homedir } from 'node:os';
// Single transactional ledger shared by the web and execution services.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createHash } from 'node:crypto';

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function check(ok, message, status=422) {
  if (!ok) throw Object.assign(new Error(message),{status});
}
const text = v => typeof v==='string' && v.trim().length>0 && v.length<=2048;
const uuid = v => typeof v==='string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v);
const link = v => text(v) && /^https:\/\//i.test(v) && URL.canParse(v) && !new URL(v).username && !new URL(v).password;
const proof = v => link(v) || (text(v) && /^sha256:[0-9a-f]{64}$/i.test(v));
const cents = v => {
  check(Number.isFinite(v)&&v>=0&&v<=1e10&&Math.abs(v*100-Math.round(v*100))<1e-4,'Montant invalide');
  return Math.round(v*100);
};
function open(){
  const file=resolve(process.env.ATLAS_DB_FILE||resolve(homedir(),'.atlas','ledger.sqlite'));
  mkdirSync(dirname(file),{recursive:true,mode:0o700});
  const db=new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS atlas_docs (kind TEXT, id TEXT, body TEXT NOT NULL, PRIMARY KEY(kind,id)); CREATE TABLE IF NOT EXISTS atlas_events (kind TEXT,id TEXT,actor TEXT,action TEXT,at INTEGER,digest TEXT)');
  return db;
}
function read(db,kind,id){
  const row=db.prepare('SELECT body FROM atlas_docs WHERE kind=? AND id=?').get(kind,id);
  return row?JSON.parse(row.body):null;
}
export function readMission(id){
  const db=open();
  try{return read(db,'mission',id)}finally{db.close()}
}
function locationOf(where){
  if(where==null)return undefined;
  check(text(where.name)&&Number.isFinite(where.lat)&&Math.abs(where.lat)<=90&&
    Number.isFinite(where.lon)&&Math.abs(where.lon)<=180,'Lieu invalide');
  const result={name:where.name,lat:where.lat,lon:where.lon};
  for(const k of ['id','source','readAt','layerId']){
    const v=where[k];
    check(v==null||text(v)||Number.isFinite(v),'Provenance invalide');
    if(v!=null)result[k]=v;
  }
  return result;
}
// Client-declared comparison, distinct from a server-reviewed study or supplier proof.
function comparisonOf(run,loc){
  if(run==null)return undefined;
  const origin=locationOf(run.origin);
  check(origin&&loc&&origin.lat===loc.lat&&origin.lon===loc.lon&&
    origin.id===loc.id&&origin.layerId===loc.layerId,'Lieu du calcul différent de la mission');
  const {c,a,b,total,weight,algorithm,fingerprint,date,protocolId}=run;
  check(text(c?.kind)&&[c.radius,c.other].every(n=>Number.isFinite(n)&&n>0)&&
    [a,b,total].every(n=>Number.isSafeInteger(n)&&n>=0)&&a<=total&&b<=total&&
    text(algorithm)&&text(fingerprint)&&Number.isSafeInteger(date)&&date>0&&date<=Date.now()+60000&&
    (protocolId==null||uuid(protocolId)),'Comparaison invalide');
  check(!weight||[weight.a,weight.b,weight.total].every(Number.isFinite)&&text(weight.unit),'Unités invalides');
  const params={};
  for(const k of ['kind','label','type','radius','other','threshold','scope','country','readAt']){
    const value=c[k];
    if(value!=null&&(typeof value==='string'||Number.isFinite(value)))params[k]=value;
  }
  return {origin,c:params,a,b,total,weight:weight?{a:weight.a,b:weight.b,total:weight.total,unit:weight.unit}:null,
    algorithm,fingerprint,date,protocolId};
}
function createMission(m,actor,db){
  check(actor.role==='owner'&&actor.id===m.owner,'Responsable non autorisé',403);
  check(text(m.title)&&Number.isSafeInteger(m.pax)&&m.pax>0,'Titre ou passagers invalides');
  check(['ATLAS','STN-VENTURES'].includes(m.account),'Compte inconnu');
  const start=Date.parse(m.start),end=Date.parse(m.end);
  check(start<end&&end>Date.now()&&/^\d{4}-\d\d-\d\d$/.test(m.due)&&Number.isFinite(Date.parse(m.due)),'Créneau ou date invalide');
  check(Array.isArray(m.items)&&m.items.length&&Array.isArray(m.tasks||[]),'Ressources requises');
  const ids=new Set(),assets=new Set();
  let sum=0,capacity=0,crew=false;
  const items=m.items.map(x=>{
    check(x&&[x.id,x.name,x.providerId,x.assetId].every(text)&&link(x.source)&&['vessel','crew','other'].includes(x.kind),'Identifiant, source ou type invalide');
    check(actor.id!==x.providerId.trim(),'Le responsable ne confirme pas ses ressources');
    const asset=JSON.stringify([x.providerId.trim(),x.assetId.trim()]);
    check(!ids.has(x.id)&&!assets.has(asset),'Ressource en double');
    ids.add(x.id); assets.add(asset);
    if(x.kind==='vessel'){check(Number.isSafeInteger(x.capacity)&&x.capacity>0,'Capacité manquante');capacity+=x.capacity}
    if(x.kind==='crew')crew=true;
    sum+=cents(x.cost);
    if(x.offerId!=null)validateOffer(db,x,m);
    return {id:x.id,offerId:x.offerId,name:x.name,provider:x.provider,providerId:x.providerId.trim(),assetId:x.assetId.trim(),source:x.source,kind:x.kind,capacity:x.capacity,cost:x.cost,ok:false};
  });
  check(crew&&capacity>=m.pax,'Équipage absent ou capacité insuffisante');
  check(sum<=cents(m.budget),'Budget dépassé');
  const tasks=(m.tasks||[]).map(t=>{
    check(t&&text(t.id)&&!ids.has(t.id)&&text(t.goal),'Mandat invalide');ids.add(t.id);
    return {id:t.id,goal:t.goal,role:t.role,human:t.human,stop:t.stop,date:t.date,state:'À faire'};
  });
  const loc=locationOf(m.loc);
  return {id:m.id,title:m.title,owner:actor.id,pax:m.pax,budget:m.budget,account:m.account,loc,analysis:comparisonOf(m.analysis,loc),due:m.due,start:new Date(start).toISOString(),end:new Date(end).toISOString(),items,tasks,createdAt:Date.now()};
}
function missionAction(db,m,b,actor){
  const owner=actor.role==='owner'&&actor.id===m.owner;
  const supplier=actor.role==='provider'&&m.items.some(i=>i.providerId===actor.id);
  check(owner||supplier,'Accès refusé',403);
  if(b.action==='get')return;
  check(!m.proof,'Mission déjà clôturée',409);
  check(proof(b.proof),'Référence HTTPS ou empreinte SHA-256 requise');
  if(b.action==='confirm'){
    const item=m.items.find(i=>i.id===b.itemId);
    check(supplier&&item?.providerId===actor.id,'Fournisseur attendu',403);
    if(item.offerId!=null)validateOffer(db,item,m);
    check(!item.ok&&Date.parse(m.end)>Date.now(),'Créneau expiré ou déjà confirmé',409);
    for(const row of db.prepare("SELECT body FROM atlas_docs WHERE kind='mission' AND id<>?").iterate(m.id)){
      const other=JSON.parse(row.body);
      if(other.start<m.end&&m.start<other.end)
        check(!other.items.some(i=>i.ok&&i.assetId===item.assetId&&i.providerId===actor.id),'Ressource déjà réservée',409);
    }
    Object.assign(item,{ok:true,confirmedBy:actor.id,proof:b.proof,confirmedAt:Date.now()});
  }else if(b.action==='deliver'){
    const task=m.tasks.find(t=>t.id===b.taskId);
    check(supplier&&m.items.some(i=>i.ok&&i.providerId===actor.id),'Fournisseur confirmé requis',403);
    check(task&&!task.proof,'Mandat inconnu ou déjà livré',409);
    Object.assign(task,{proof:b.proof,deliveredBy:actor.id,deliveredAt:Date.now(),state:'Livré'});
  }else{
    check(owner&&b.action==='finish','Clôture non autorisée',403);
    check(m.items.every(i=>i.ok)&&m.tasks.every(t=>proof(t.proof)),'Confirmation ou livraison manquante',409);
    Object.assign(m,{proof:b.proof,closedBy:actor.id,closedAt:Date.now()});
  }
}
function studyAction(s,b,actor){
  const author=actor.role==='owner'&&s.author===actor.id;
  const reviewer=actor.role==='reviewer'&&s.author!==actor.id;
  check(author||reviewer,'Accès refusé',403);
  if(b.action==='get')return;
  if(b.action==='attach'){
    check(author,'Auteur requis',403);
    check(!s.run&&b.run?.protocolId===s.id&&text(b.run.fingerprint)&&Number.isFinite(b.run.date)&&b.run.date>=s.registeredAt&&b.run.date<=Date.now()+60000,'Calcul incompatible ou déjà joint',409);
    s.run=b.run;s.runHash=digest([s.hash,s.run]);
  }else{
    check(reviewer&&b.action==='review','Réviseur distinct requis',403);
    check(s.run&&!s.review&&text(b.review)&&text(b.decision),'Revue impossible',409);
    Object.assign(s,{review:b.review,reviewer:actor.id,decision:b.decision,reviewedAt:Date.now()});
  }
}
export function transact(kind,b,actor){
  const id=b?.action==='create'?b.mission?.id:b?.id;
  check(['study','mission'].includes(kind)&&uuid(id)&&text(actor?.id),'Identifiant invalide');
  const db=open();
  try{
    db.exec('BEGIN IMMEDIATE');
    let doc=read(db,kind,id);
    if(kind==='mission'&&b.action==='create'){
      check(!doc,'Mission existante',409);doc=createMission(b.mission,actor,db);
    }else if(kind==='study'&&b.action==='register'){
      check(actor.role==='owner','Auteur requis',403);
      check(!doc&&b.protocol&&typeof b.protocol==='object'&&text(b.protocol.question),'Protocole absent ou existant',409);
      doc={id,author:actor.id,protocol:b.protocol,registeredAt:Date.now(),hash:digest(b.protocol)};
    }else{
      check(doc,'Dossier introuvable',404);
      if(kind==='mission')missionAction(db,doc,b,actor);else studyAction(doc,b,actor);
    }
    if(b.action!=='get'){
      db.prepare('INSERT OR REPLACE INTO atlas_docs VALUES (?,?,?)').run(kind,id,JSON.stringify(doc));
      db.prepare('INSERT INTO atlas_events VALUES (?,?,?,?,?,?)').run(kind,id,actor.id,b.action,Date.now(),digest(doc));
    }
    db.exec('COMMIT');
    return {[kind]:doc};
  }finally{db.close()}
}
