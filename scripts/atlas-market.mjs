// Listings describe availability, never an accepted commitment or a payment.
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  check,
  foldText,
  validId,
  validateOfferInput,
  searchOffersList,
  composeMarket,
  findOfferForItem,
} from './atlas-compute.mjs';

function offersOf(db){
  return db.prepare('SELECT body FROM atlas_market').all().map(row=>JSON.parse(row.body));
}
function missionsOf(db){
  const missions=[];
  if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='atlas_docs'").get()){
    for(const row of db.prepare("SELECT body FROM atlas_docs WHERE kind='mission'").iterate()){
      missions.push(JSON.parse(row.body));
    }
  }
  return missions;
}
function apply(db,b,actor){
  const now=Date.now();
  const offers=offersOf(db);
  if(b.action==='search')return searchOffersList(offers,b,actor,now);
  if(b.action==='compose'){
    return composeMarket({
      offers,
      missions:missionsOf(db),
      mission:b.mission,
      zone:b.zone,
      actor,
      now,
    });
  }
  if(b.action!=='get')check(actor.role==='provider','Accès fournisseur requis',403);
  if(b.action==='publish'){
    const offer=validateOfferInput(b.offer,actor,now);
    const {id,providerId,assetId,name,provider,kind,zone,capacity}=offer;
    const start=Date.parse(offer.start),end=Date.parse(offer.end);
    check(!db.prepare('SELECT 1 FROM atlas_market WHERE provider=? AND asset=? AND withdrawn IS NULL AND starts<? AND ends>?')
      .get(providerId,assetId,end,start),'Une offre existe déjà pour cette ressource sur ce créneau',409);
    db.prepare('INSERT INTO atlas_market (id,provider,asset,kind,zone,capacity,starts,ends,terms,body) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(id,providerId,assetId,kind,foldText(zone),capacity,start,end,foldText([name,provider,assetId,zone].join(' ')),JSON.stringify(offer));
    return {offer};
  }
  check(['get','withdraw'].includes(b.action)&&validId(b.id),'Demande invalide');
  const offer=offers.find(o=>o.id===b.id);
  check(offer,'Offre introuvable',404);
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
    db.exec(['get','search','compose'].includes(body.action)?'BEGIN':'BEGIN IMMEDIATE');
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
  const row=db.prepare('SELECT body FROM atlas_market WHERE id=?').get(item.offerId);
  const offers=row?[JSON.parse(row.body)]:[];
  return findOfferForItem(offers,item,mission,Date.now());
}
