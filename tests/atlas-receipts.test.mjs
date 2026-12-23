import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createHash,randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {mkdtempSync,mkdirSync,copyFileSync,writeFileSync,rmSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

test('A second owner device sees only a verified receipt; a supplier never sees it and a changed artifact invalidates it',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'atlas-receipts-'));
  const files=['scripts/atlas-http.mjs','scripts/atlas-store.mjs','scripts/atlas-compute.mjs','scripts/atlas-market.mjs','scripts/atlas-collab.mjs','services/starnet/api/services/mandates.mjs','scripts/site-worker.mjs','scripts/atlas-dossier-metier.mjs','scripts/atlas-ai-outils.mjs','scripts/atlas-case-catalogue.mjs','scripts/atlas-ai-catalog.mjs','scripts/atlas-service.mjs','scripts/atlas-zones.mjs','scripts/atlas-taxis.mjs','scripts/atlas-wfs-zone.mjs','scripts/atlas-zone-flux.mjs','scripts/atlas-simulation.mjs','scripts/atlas-simulation-qualite.mjs','src/layers/atlas/caseCatalogue.js','src/layers/franceIgn/wfsFlux.js','src/layers/franceIgn/zoneFlux.js','src/layers/franceIgn/zoneDiscovery.js','src/layers/franceIgn/zoneBusiness.js','src/layers/atlas/simulationEngine.js','src/layers/atlas/simulationExport.js','src/layers/atlas/simulationGeoJson.js','src/layers/atlas/simulationPdf.js','src/layers/atlas/geocodageMonde.js','src/layers/atlas/sourcesMonde.js','src/layers/atlas/simulationQualite.js','src/layers/atlas/simulationQualiteSnapshot.js','src/layers/atlas/choropleth.js','src/layers/atlas/simulationPrimitives.js','src/data/bundledJson.js','src/data/adminBoundaries.js','src/i18n/marker.js','src/data/retryableLoad.js','src/services/aiProviders.js','scripts/atlas-live-proxy.mjs'];
  const env={...process.env};
  t.after(()=>{
    for(const key of ['ATLAS_DB_FILE','ATLAS_IDENTITIES','ATLAS_STARNET_EXECUTION']){
      if(key in env)process.env[key]=env[key];else delete process.env[key];
    }
    rmSync(dir,{recursive:true,force:true});
  });
  for(const path of files){
    mkdirSync(dirname(join(dir,path)),{recursive:true});
    copyFileSync(new URL('../'+path,import.meta.url),join(dir,path));
  }
  const [http,store,,,,service]=await Promise.all(files.map(path=>import(pathToFileURL(join(dir,path)).href)));
  const hash=value=>createHash('sha256').update(value).digest('hex');
  const accounts={};
  const tokens=[randomUUID(),randomUUID(),randomUUID(),randomUUID()];
  for(const [i,id] of ['owner','owner','provider','other'].entries()){
    accounts[hash(tokens[i])]={id,role:id==='provider'?'provider':'owner'};
  }
  process.env.ATLAS_IDENTITIES=JSON.stringify(accounts);
  process.env.ATLAS_DB_FILE=join(dir,'db','ledger.sqlite');
  const server=createServer((req,res)=>http.atlasHttp(req,res,()=>{res.writeHead(404);res.end()}));
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>server.close());
  const id=randomUUID();
  async function send(device,body,expected=200){
    const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/atlas/missions?id='+id,{
      method:body?'POST':'GET',headers:{Authorization:'Bearer '+tokens[device],'Content-Type':'application/json'},
      body:body?JSON.stringify(body):undefined,
    });
    const data=await r.json();
    assert.equal(r.status,expected,JSON.stringify(data));
    return data.mission?.tasks[0];
  }
  const date='2099-01-01';
  const mission={id,owner:'owner',title:'Test',pax:8,budget:200,account:'ATLAS',
    due:date,start:date+'T10:00:00Z',end:date+'T12:00:00Z',
    items:['vessel','crew'].map(kind=>({id:kind,name:kind,assetId:kind,kind,capacity:10,providerId:'provider',source:'https://example.org/offer',cost:80})),
    tasks:[{id:'task',goal:'Document',stop:'No data',date,receipt:{verified:true}}]};
  assert.equal((await send(0,{action:'create',mission})).receipt,null);
  const file='.gev/starnet/city-runs/receipt.md';
  mkdirSync(dirname(join(dir,file)),{recursive:true});
  const artifact='Fiche test';
  writeFileSync(join(dir,file),artifact);
  process.env.ATLAS_STARNET_EXECUTION='1';
  let runs=0;
  const receipt=await service.executeMandate('owner',{missionId:id,taskId:'task',confirm:true,agentId:'demo'},{
    readMission:store.readMission,
    produceCell:async({agentId},job)=>{
      runs++;
      return {model:'private',deliverable:{...job,agentId,file,runId:'run-1',sha256:hash(artifact)}};
    },
  });
  delete process.env.ATLAS_STARNET_EXECUTION;
  const task=await send(1);
  assert.deepEqual(task.receipt,{verified:true,runId:'run-1',agentId:'demo',completedAt:receipt.completedAt,deliverable:{sha256:hash(artifact)}});
  assert.equal(task.proof,undefined);
  assert.equal(store.readMission(id).tasks[0].receipt,undefined);
  assert.equal('receipt' in await send(2),false);
  await send(3,null,403);
  writeFileSync(join(dir,file),'Modified');
  assert.equal((await send(1)).receipt,null);
  assert.equal(runs,1);
});
