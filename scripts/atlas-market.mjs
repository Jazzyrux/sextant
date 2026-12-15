// Listings describe availability, never an accepted commitment or a payment.
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const kinds = new Set(['vessel','crew','other']);
const fold = s => s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
const validId = id => typeof id === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id);
function check(ok,message,status=422){
  if(!ok) throw Object.assign(new Error(message),{status});
}
function text(s,limit=160){
  check(typeof s==='string' && s.trim().length>0 && s.length<=limit,'Champ manquant ou trop long');
  return s.trim();
}
function instant(s){
  check(typeof s==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{1,3})?)?(Z|[+-]\d\d:\d\d)$/.test(s)
    && Number.isFinite(Date.parse(s)) && new Date(s.slice(0,10)).toISOString().startsWith(s.slice(0,10)), 'Date ou fuseau invalide');
  return Date.parse(s);
}
function validate(o,actor,now){
  check(o && kinds.has(o.kind),'Type de ressource invalide');
  const source=text(o.source,2048);
  const url=URL.canParse(source)?new URL(source):null;
  check(url?.protocol==='https:' && !url.username && !url.password,'Lien HTTPS public requis');
  check(Number.isSafeInteger(o.capacity) && (o.kind==='vessel'?o.capacity>0:o.capacity===0),'Capacité invalide');
  check(Number.isFinite(o.cost) && o.cost>=0 && o.cost<=1e10 && Math.abs(o.cost*100-Math.round(o.cost*100))<1e-4,'Prix en AUD invalide');
  const start=instant(o.start),end=instant(o.end);
  check(start<end && end>now,'Créneau expiré ou inversé');
  return {id:randomUUID(),name:text(o.name),kind:o.kind,providerId:actor.id,provider:text(o.provider),
    assetId:text(o.assetId),cost:Math.round(o.cost*100)/100,capacity:o.capacity,source,zone:text(o.zone),
    start:new Date(start).toISOString(),end:new Date(end).toISOString(),createdAt:now,withdrawnAt:null};
}
function search(db,b,actor,now){
  const args=[],where=[];
  if(b.mine){
    check(actor.role==='provider','Accès fournisseur requis',403);
    where.push('provider=?');args.push(actor.id);
  }else{
    where.push('withdrawn IS NULL AND ends>?');args.push(now);
  }
  if(b.kind){
    check(kinds.has(b.kind),'Type inconnu');
    where.push('kind=?');args.push(b.kind);
  }
  if(b.capacity!=null){
    check(Number.isSafeInteger(b.capacity)&&b.capacity>=0,'Capacité invalide');
    where.push('capacity>=?');args.push(b.capacity);
  }
  if(b.start||b.end){
    const start=instant(b.start),end=instant(b.end);
    check(start<end,'Créneau inversé');
    where.push('starts<=? AND ends>=?');args.push(start,end);
  }
  if(b.zone){where.push('instr(zone,?)>0');args.push(fold(text(b.zone)))}
  if(b.q)for(const word of fold(text(b.q)).split(/\s+/)){
    where.push('instr(terms,?)>0');args.push(word);
  }
  const offset=b.offset??0,limit=20;
  check(Number.isSafeInteger(offset)&&offset>=0,'Page invalide');
  const clause=' FROM atlas_market WHERE '+where.join(' AND ');
  const total=db.prepare('SELECT COUNT(*) AS n'+clause).get(...args).n;
  const offers=db.prepare('SELECT body'+clause+' ORDER BY starts,id LIMIT ? OFFSET ?')
    .all(...args,limit,offset).map(row=>JSON.parse(row.body));
  return {total,offers,offset,limit};
}
function apply(db,b,actor){
  const now=Date.now();
  if(b.action==='search')return search(db,b,actor,now);
  if(b.action!=='get')check(actor.role==='provider','Accès fournisseur requis',403);
  if(b.action==='publish'){
    const offer=validate(b.offer,actor,now);
    const {id,providerId,assetId,name,provider,kind,zone,capacity}=offer;
    const start=Date.parse(offer.start),end=Date.parse(offer.end);
    check(!db.prepare('SELECT 1 FROM atlas_market WHERE provider=? AND asset=? AND withdrawn IS NULL AND starts<? AND ends>?')
      .get(providerId,assetId,end,start),'Une offre existe déjà pour cette ressource sur ce créneau',409);
    db.prepare('INSERT INTO atlas_market (id,provider,asset,kind,zone,capacity,starts,ends,terms,body) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(id,providerId,assetId,kind,fold(zone),capacity,start,end,fold([name,provider,assetId,zone].join(' ')),JSON.stringify(offer));
    return {offer};
  }
  check(['get','withdraw'].includes(b.action)&&validId(b.id),'Demande invalide');
  const row=db.prepare('SELECT body FROM atlas_market WHERE id=?').get(b.id);
  check(row,'Offre introuvable',404);
  const offer=JSON.parse(row.body);
  if(b.action==='withdraw'){
    check(actor.id===offer.providerId,'Retrait réservé au fournisseur de cette offre',403);
    if(!offer.withdrawnAt){
      offer.withdrawnAt=now;
      db.prepare('UPDATE atlas_market SET withdrawn=?, body=? WHERE id=?').run(now,JSON.stringify(offer),b.id);
    }
  }else check(!offer.withdrawnAt&&Date.parse(offer.end)>now,'Offre retirée ou expirée',409);
  return {offer};
}
export function market(body,actor){
  check(actor && typeof actor.id==='string' && actor.id.trim() && ['owner','provider'].includes(actor.role),'Compte propriétaire ou fournisseur requis',403);
  check(body&&typeof body==='object','Demande invalide');
  const file=resolve(process.env.ATLAS_DB_FILE||resolve(homedir(),'.atlas','ledger.sqlite'));
  mkdirSync(dirname(file),{recursive:true,mode:0o700});
  const db=new DatabaseSync(file);
  try{
    db.exec(`PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS atlas_market (
        id TEXT PRIMARY KEY,provider TEXT NOT NULL,asset TEXT NOT NULL,kind TEXT NOT NULL,
        zone TEXT NOT NULL,capacity INTEGER NOT NULL,starts INTEGER NOT NULL,ends INTEGER NOT NULL,
        withdrawn INTEGER,terms TEXT NOT NULL,body TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS atlas_market_asset ON atlas_market(provider,asset,starts,ends) WHERE withdrawn IS NULL;
      CREATE INDEX IF NOT EXISTS atlas_market_dates ON atlas_market(starts,id);`);
    db.exec(['get','search'].includes(body.action)?'BEGIN':'BEGIN IMMEDIATE');
    const result=apply(db,body,actor);
    db.exec('COMMIT');
    return result;
  }catch(e){if(db.isTransaction)db.exec('ROLLBACK');throw e}
  finally{db.close()}
}

// Caller owns the mission transaction. Never open a second connection here.
export function validateOffer(db,item,mission){
  check(validId(item?.offerId),'Identifiant d’offre invalide');
  check(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='atlas_market'").get(),'Offre introuvable',409);
  const {offer}=apply(db,{action:'get',id:item.offerId},null);
  check(['name','assetId','providerId','provider','kind','capacity','cost','source'].every(k=>offer[k]===item[k]) &&
    ['zone','start','end'].every(k=>item[k]==null||offer[k]===item[k]),'Les conditions diffèrent de l’offre publiée',409);
  const start=instant(mission.start),end=instant(mission.end);
  check(start<end&&Date.parse(offer.start)<=start&&Date.parse(offer.end)>=end,'Créneau non couvert par l’offre',409);
  return offer;
}
