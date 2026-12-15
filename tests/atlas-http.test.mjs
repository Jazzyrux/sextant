import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHash, randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtempSync,rmSync} from 'node:fs';
import {atlasHttp} from '../scripts/atlas-http.mjs';
import worker from '../scripts/site-worker.mjs';
import {readStripeRevenue} from '../services/starnet/core/revenue.js';
import {goalStatus} from '../services/starnet/core/goal.js';

function sandbox(t){
  const path=mkdtempSync(join(tmpdir(),'atlas-test-'));
  t.after(()=>rmSync(path,{recursive:true,force:true}));
  return path;
}
test('HTTP • separate accounts, capacity, unique reservation, supplier evidence, owner approval and scientific review',async t=>{
  const path=sandbox(t);
  const accounts={};
  const tokens={};
  for(const role of ['owner','provider','reviewer']){
    const token=randomUUID();
    tokens[role]=token;
    accounts[createHash('sha256').update(token).digest('hex')]={role,id:role};
  }
  const env={...process.env};
  t.after(()=>{for(const k of ['ATLAS_DB_FILE','ATLAS_IDENTITIES','ATLAS_STARNET_EXECUTION']){if(k in env)process.env[k]=env[k];else delete process.env[k]}});
  process.env.ATLAS_DB_FILE=join(path,'ledger.sqlite');
  delete process.env.ATLAS_STARNET_EXECUTION;
  delete process.env.ATLAS_IDENTITIES;
  const server=createServer((req,res)=>atlasHttp(req,res,()=>{res.writeHead(404);res.end()}));
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>server.close());
  async function send(role,body,status=200,route='/api/atlas/missions'){
    const response=await fetch('http://127.0.0.1:'+server.address().port+route,{
      method:body?'POST':'GET',headers:{authorization:'Bearer '+tokens[role],'content-type':'application/json'},
      body:body?JSON.stringify(body):undefined
    });
    const json=await response.json();
    assert.equal(response.status,status,JSON.stringify(json));return json;
  }
  await send('owner',null,503);
  process.env.ATLAS_IDENTITIES=JSON.stringify(accounts);
  await send('anonymous',null,401);
  const id=randomUUID(),proof='sha256:'+'a'.repeat(64);
  const offer={cost:90,source:'https://example.org/offer',providerId:'provider',provider:'Vendor'};
  const mission={id,title:'Melbourne',owner:'owner',account:'ATLAS',pax:12,budget:200,
    start:'2098-03-01T12:00:00Z',end:'2098-03-01T16:00:00Z',due:'2098-03-01',
    items:[{...offer,id:'v',assetId:'v',kind:'vessel',capacity:10,name:'Ferry',ok:true},{...offer,id:'crew',assetId:'c',kind:'crew',name:'Crew'}],
    tasks:[{id:'task',goal:'Check',proof:'untrusted',date:'2098-03-01',stop:'time'}]};
  const request={action:'create',mission};
  await send('owner',request,422);
  mission.items[0].capacity=12;
  const saved=await send('owner',request);
  assert.equal(saved.mission.items[0].ok,false);
  const plan={action:'save',version:0,missionId:id,steps:[{id:'task',agent:'A',priority:1,cost:10,deps:[]}]};
  await send('provider',plan,403,'/api/atlas/plans');
  const synced=await send('owner',plan,200,'/api/atlas/plans');
  assert.equal(synced.plan.version,1);
  await send('owner',plan,409,'/api/atlas/plans');
  await send('provider',{id:'port'},403,'/api/atlas/shards');
  await send('owner',{id:'port'},422,'/api/atlas/shards');
  assert.equal(saved.mission.tasks[0].proof,undefined);
  await send('owner',request,409);
  await send('reviewer',null,403,'/api/atlas/missions?id='+id);
  const confirm={action:'confirm',itemId:'v',id,proof};
  await send('owner',confirm,403);
  await send('provider',confirm);
  const other=randomUUID();
  await send('owner',{action:'create',mission:{...mission,id:other}});
  await send('provider',{...confirm,id:other},409);
  await send('provider',{...confirm,itemId:'crew'});
  await send('owner',{action:'finish',id,proof},409);
  await send('owner',{missionId:id,taskId:'task',agentId:'demo',confirm:true},503,'/api/starnet/mandate');
  await send('provider',{action:'deliver',id,taskId:'task',proof});
  await send('provider',{action:'finish',id,proof},403);
  await send('owner',{action:'finish',id,proof});
  const read=await send('provider',null,200,'/api/atlas/missions?id='+id);
  assert.equal(read.mission.closedBy,'owner');
  const study=(role,b,status)=>send(role,b,status,'/api/atlas/studies');
  const {study:s}=await study('owner',{id,action:'register',protocol:{question:'count?'}});
  const run={protocolId:id,fingerprint:'set1',date:s.registeredAt};
  await study('owner',{id,action:'attach',run:{...run,date:run.date-1}},409);
  await study('owner',{id,action:'attach',run});
  const review={id,action:'review',decision:'Acceptée',review:'Test'};
  await study('owner',review,403);
  const result=await study('reviewer',review);
  assert.equal(result.study.reviewer,'reviewer');
  await study('reviewer',review,409);
});
test('Worker • no service means no implied success or forwarding to static assets',async()=>{
 const req=new Request('https://example.org/api/atlas/missions');
 assert.equal((await worker.fetch(req,{})).status,503);
 const res=await worker.fetch(req,{ATLAS_SERVICE:{fetch:r=>Response.json({path:new URL(r.url).pathname})}});
 assert.equal((await res.json()).path,'/api/atlas/missions');
});
test('Accounting • no consolidation on partial pages or mixed currencies',async t=>{
 const root=sandbox(t);
 const row={id:'a',paid:true,status:'succeeded',currency:'usd',amount:900,amount_refunded:100,metadata:{atlas_account:'ATLAS'},created:1700000000};
 const get=(data,has_more)=>readStripeRevenue({env:{STRIPE_SECRET_KEY:'fixture'},maxPages:1,fetchImpl:async()=>Response.json({data,has_more})});
 for(const revenue of [await get([row],true),await get([row,{...row,id:'b',currency:'eur'}],false)]){
   assert.equal(goalStatus({root,revenue}).progress,null);
 }
 const revenue=await get([row],false);
 assert.equal(revenue.grossUsd,8);
 assert.equal(revenue.breakdown[0].netCents,800);
 assert.equal(goalStatus({root,revenue}).observedUsd,8);
});
test('Build receipt • missing and modified assets are detected',async t=>{
 const {inventoryReceipt}=await import('../scripts/atlas-integrity.mjs');
 const {mkdir,writeFile}=await import('node:fs/promises');
 const root=sandbox(t);
 for(const p of ['layers','live-sources'])await mkdir(join(root,'data',p),{recursive:true});
 const write=(p,d)=>writeFile(join(root,'data',p+'.json'),JSON.stringify(d));
 await write('layers/index',{layers:[{id:'a',bytes:3,parts:0}]});
 await write('live-sources/index',{count:1,shards:[{nom:'live-sources/part-01',entrees:1}]});
 await write('live-sources/part-01',{sources:[{id:'p'}]});
 await assert.rejects(inventoryReceipt(root),{code:'ENOENT'});
 await write('layers/a',{points:[]});
 const x=await inventoryReceipt(root);
 assert.equal(x.series.a.bytesDiffer,true);
 await write('layers/a',{points:[1]});
 assert.notEqual((await inventoryReceipt(root)).series.a.fingerprint,x.series.a.fingerprint);
})
