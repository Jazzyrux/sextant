import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {mkdtemp, rm} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {atlasHttp} from '../scripts/atlas-http.mjs';

async function start() {
  const server = createServer((req,res)=>atlasHttp(req,res,()=>{res.writeHead(404);res.end()}));
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  return {
    async stop() {
      if (!server.listening) return;
      await new Promise(resolve=>server.close(resolve));
    },
    async request(token, payload, status=200) {
      const get = typeof payload==='string';
      const url = 'http://127.0.0.1:'+server.address().port+'/api/atlas/missions';
      const response = await fetch(url+(get?'?id='+encodeURIComponent(payload):''), {
        method:get?'GET':'POST',
        headers:{authorization:'Bearer '+token,'content-type':'application/json'},
        body:get?undefined:JSON.stringify(payload),
      });
      const result = await response.json();
      assert.equal(response.status,status,JSON.stringify(result));
      return result.mission;
    }
  };
}

test('HTTP • A saves a mission, B resumes after listener restart with location and optional analysis',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'atlas-cross-device-'));
  const vars=['ATLAS_IDENTITIES','ATLAS_DB_FILE'].map(k=>[k,process.env[k]]);
  const first=randomUUID(),second=randomUUID(),outsider=randomUUID();
  const digest=key=>createHash('sha256').update(key).digest('hex');
  const owner={id:'jules',role:'owner'};
  process.env.ATLAS_IDENTITIES=JSON.stringify({
    [digest(first)]:owner,[digest(second)]:owner,[digest(outsider)]:{role:'owner',id:'other'}
  });
  process.env.ATLAS_DB_FILE=join(dir,'ledger.sqlite');
  let server;
  t.after(async()=>{
    await server?.stop();
    for(const [k,v] of vars) if(v===undefined)delete process.env[k];else process.env[k]=v;
    await rm(dir,{recursive:true,force:true});
  });
  const loc={id:'pier-4',name:'Docklands',lat:-37.815,lon:144.94,source:'Fixture',readAt:1797035079728,layerId:'ports'};
  const analysis={
    origin:{...loc},c:{kind:'obs:ports',radius:2,other:5},a:2,b:4,total:6,
    date:1797035080000,algorithm:'haversine-v1',fingerprint:'sha256:'+digest('fixture')
  };
  const offer={cost:90,source:'https://example.org/offer',providerId:'provider',provider:'Vendor'};
  const mission={id:randomUUID(),title:'Melbourne',owner:owner.id,account:'ATLAS',pax:12,budget:200,
    start:'2098-03-01T12:00:00Z',end:'2098-03-01T16:00:00Z',due:'2098-03-01',loc,
    items:[{...offer,id:'v',assetId:'v',kind:'vessel',capacity:12,name:'Ferry'},
      {...offer,id:'c',assetId:'c',kind:'crew',name:'Crew'}],tasks:[]};
  server=await start();
  for (const change of [{id:'pier-5'},{layerId:'roads'},{lon:144.93},{lat:-37.8}]) {
    const altered={...analysis,origin:{...loc,...change}};
    await server.request(first,{action:'create',mission:{...mission,analysis:altered}},422);
  }
  await server.request(first,{action:'create',mission});
  const id=randomUUID();
  await server.request(first,{action:'create',mission:{...mission,id,analysis}});
  await server.stop();
  server=await start();
  await server.request(outsider,id,403);
  const bare=await server.request(second,mission.id);
  assert.deepEqual(bare.loc,loc);
  assert.equal(bare.analysis??null,null);
  const saved=await server.request(second,id);
  assert.deepEqual(saved.loc,loc);
  assert.ok(saved.analysis,'Analysis missing after restart');
  for(const field of ['a','b','total','date','algorithm','fingerprint'])assert.equal(saved.analysis[field],analysis[field],field);
  for(const field of ['lat','lon','id'])assert.equal(saved.analysis.origin[field],loc[field],field);
  for(const field of ['kind','radius','other'])assert.equal(saved.analysis.c[field],analysis.c[field],field);
});
