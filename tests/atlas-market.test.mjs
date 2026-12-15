import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {market} from '../scripts/atlas-market.mjs';
import {transact} from '../scripts/atlas-store.mjs';
import {atlasHttp} from '../scripts/atlas-http.mjs';

const owner={role:'owner',id:'manager'},vendor={role:'provider',id:'v1'},other={role:'provider',id:'v2'};
const offer={kind:'vessel',provider:'Marina',providerId:'spoof',name:'Étoile',zone:'Port de Melbourne',
  assetId:'star',source:'https://example.org/offers/1',cost:120.55,capacity:12,
  start:'2098-05-07T10:00:00+10:00',end:'2098-05-07T16:00:00+10:00'};
const publish=(changes={},actor=vendor)=>market({action:'publish',offer:{...offer,...changes}},actor).offer;
const search=(changes={},actor=owner)=>market({action:'search',...changes},actor);
function sandbox(t){
  const path=mkdtempSync(join(tmpdir(),'atlas-market-'));
  const env=['ATLAS_DB_FILE','ATLAS_IDENTITIES'].map(k=>[k,process.env[k]]);
  process.env.ATLAS_DB_FILE=join(path,'ledger.sqlite');
  t.after(()=>{
    for(const [k,v] of env) if(v===undefined)delete process.env[k];else process.env[k]=v;
    rmSync(path,{recursive:true,force:true});
  });
}
test('Marché · fournisseur identifié, prix, disponibilité et exclusivité des offres',t=>{
  sandbox(t);
  assert.throws(()=>publish({},owner),{status:403});
  for(const invalid of [{capacity:0},{cost:2.005},{cost:-1},{start:offer.end},{end:'2098-02-30T00:00Z'},{source:'http://example.org'},{source:'https://user@example.org'},{kind:'unknown'}])
    assert.throws(()=>publish(invalid),{status:422});
  const saved=publish();
  assert.equal(saved.providerId,vendor.id);
  assert.equal(saved.start,'2098-05-07T00:00:00.000Z');
  assert.throws(()=>publish(),{status:409});
  publish({start:offer.end,end:'2098-05-07T17:00+10:00'});
  assert.equal(search({q:'etoile marina',zone:'melbourne',capacity:12,start:offer.start,end:offer.end}).total,1);
  assert.equal(search({capacity:13}).total,0);
  assert.equal(search({zone:'Nice'}).total,0);
  assert.equal(search({start:offer.start,end:'2098-05-07T17:00+10:00'}).total,0);
  assert.equal(search({mine:true},other).total,0);
  assert.throws(()=>market({action:'withdraw',id:saved.id},other),{status:403});
  market({action:'withdraw',id:saved.id},vendor);
  assert.throws(()=>market({action:'get',id:saved.id},owner),{status:409});
  assert.equal(search().total,1);
  assert.equal(search({mine:true},vendor).total,2);
});
test('Marché · conditions vérifiées à la création et à la signature',t=>{
  sandbox(t);
  const vessel=publish(),crew=publish({kind:'crew',capacity:0,assetId:'crew',name:'Personnel'});
  const items=[vessel,crew].map(o=>({...o,offerId:o.id}));
  const mission={id:randomUUID(),owner:owner.id,title:'Sortie',account:'ATLAS',pax:12,budget:300,due:'2098-05-07',
    start:'2098-05-07T01:00Z',end:'2098-05-07T04:00Z',items};
  const create=m=>transact('mission',{action:'create',mission:m},owner).mission;
  assert.throws(()=>create({...mission,end:'2098-05-07T08:00Z'}),{status:409});
  for(const patch of [{cost:0},{providerId:'someone'},{capacity:14},{assetId:'another'},{source:'https://example.org/other'}]){
    assert.throws(()=>create({...mission,items:[{...items[0],...patch},items[1]]}),{status:409});
  }
  const saved=create(mission);
  assert.equal(saved.items[0].offerId,vessel.id);
  assert.equal(saved.items[0].ok,false);
  const confirm=itemId=>transact('mission',{id:mission.id,action:'confirm',itemId,proof:'https://example.org/evidence'},vendor);
  assert.equal(confirm(crew.id).mission.items[1].ok,true);
  market({action:'withdraw',id:vessel.id},vendor);
  assert.throws(()=>confirm(vessel.id),{status:409});
});
test('Marché HTTP · accès protégé et recherche paginée',async t=>{
  sandbox(t);
  const token=randomUUID();
  process.env.ATLAS_IDENTITIES=JSON.stringify({[createHash('sha256').update(token).digest('hex')]:owner});
  const server=createServer((req,res)=>atlasHttp(req,res,()=>{res.writeHead(404);res.end()}));
  server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
  const send=(body,key=token)=>fetch('http://127.0.0.1:'+server.address().port+'/api/atlas/market',{
    method:'POST',body:JSON.stringify(body),headers:{'Content-Type':'application/json',Authorization:'Bearer '+key}
  });
  assert.equal((await send({action:'search'},'invalid')).status,401);
  assert.equal((await send({action:'publish',offer})).status,403);
  for(let i=0;i<21;i++)publish({assetId:'boat-'+i});
  const first=await (await send({action:'search'})).json();
  const next=await (await send({action:'search',offset:20})).json();
  assert.deepEqual([first.total,first.offers.length,next.offers.length],[21,20,1]);
  assert.ok(first.offers.every(o=>o.id!==next.offers[0].id));
});
