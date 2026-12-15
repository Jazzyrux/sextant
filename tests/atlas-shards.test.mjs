import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {createShardRunner} from '../scripts/atlas-shards.mjs';

const actor={role:'owner',id:'owner'};
const body={id:'public-demo',origin:{lat:0,lon:179.9},limits:[5,25,100],readAt:1797035080093};
const sample=[{lat:0,lon:179.9},{lat:0,lon:-179.9},{lat:'0',lon:'179.25'},
 {lat:0,lon:150},{lat:90,lon:0},{lat:91,lon:0},{lat:null,lon:1},{lat:'',lon:0},{lat:false,lon:179}];
const expected=[1,1,1,2,4];
async function make(t,parts=1){
  const directory=await mkdtemp(join(tmpdir(),'atlas-shards-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const save=(name,data)=>writeFile(join(directory,name+'.json'),JSON.stringify(data));
  await save('index',{layers:[{id:body.id,points:sample.length,parts,readAt:body.readAt}]});
  for(let i=0;i<parts;i++){
    const points=sample.slice(i*sample.length/parts,(i+1)*sample.length/parts);
    await save(body.id+(parts===1?'':'.part-0'+(i+1)),{points});
  }
  return directory;
}
async function peer(t,handle){
  const calls=[];
  const server=createServer(async(req,res)=>{
    const chunks=[];
    for await(const chunk of req)chunks.push(chunk);
    const data=JSON.parse(Buffer.concat(chunks));
    calls.push({data,url:req.url,auth:req.headers.authorization});
    try{
      const output=await handle(data);
      res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(output));
    }catch{res.writeHead(409);res.end()}
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close()});
  const config={origin:'http://127.0.0.1:'+server.address().port,token:'server-credential'};
  return {calls,config};
}
test('public single file and split releases match browser counts, with two distinct loopback peers',async t=>{
  for(const parts of [1,3]){
    const directory=await make(t,parts);
    const child=createShardRunner({directory,peers:'[]'});
    const urls=await Promise.all([1,2].map(()=>peer(t,x=>child(x,{role:'reviewer',id:'compute'}))));
    const coordinator=createShardRunner({directory,peers:JSON.stringify(urls.map(p=>p.config))});
    const report=await coordinator(body,actor);
    assert.equal(report.mode,'distributed');
    assert.equal(report.peers,2);assert.equal(report.remoteParts,2);assert.equal(report.localParts,1);
    assert.deepEqual(report.counts,expected);
    assert.deepEqual((await child(body,actor)).counts,expected);
    for(const {calls} of urls){
      assert.equal(calls.length,1);assert.equal(calls[0].auth,'Bearer server-credential');
      assert.equal(calls[0].url,'/api/atlas/shards');
      assert.deepEqual(Object.keys(calls[0].data).sort(),['fingerprint','id','limits','origin','part','readAt','slices']);
    }
  }
});
test('reject URL, path, raw data, stale snapshot, bad roles, invalid limits and unlisted layer',async t=>{
  const run=createShardRunner({directory:await make(t),peers:'[]'});
  for(const difference of [{url:'https://example.org'},{points:[]},{origin:{...body.origin,url:'x'}},{id:'../file'},{readAt:1},{limits:[2,0,1]},{id:'user-private'},{part:3,slices:4,fingerprint:'bad'}])
    await assert.rejects(run({...body,...difference},actor));
  await assert.rejects(run(body,{id:'provider',role:'provider'}),{status:403});
  assert.equal((await run(body,actor)).mode,'local');
});
test('timeout and invalid peer counts recompute locally without double counting',async t=>{
  const directory=await make(t);
  const bad=await peer(t,data=>({...data,counts:[1,1,1,1,1],mode:'part',total:3}));
  const late=await peer(t,()=>new Promise(resolve=>setTimeout(resolve,220)));
  const run=createShardRunner({directory,peers:JSON.stringify([bad.config,late.config]),timeout:50});
  const r=await run(body,actor);
  assert.equal(r.mode,'fallback');assert.equal(r.fallbackParts,2);assert.equal(r.remoteParts,0);
  assert.deepEqual(r.counts,expected);
});
test('changed peer bytes trigger local retry for that partition alone',async t=>{
  const directory=await make(t,3);
  const good=createShardRunner({directory,peers:'[]'});
  const other=await make(t,3);
  await writeFile(join(other,body.id+'.part-03.json'),JSON.stringify({points:sample.slice(0,3)}));
  const stale=createShardRunner({directory:other,peers:'[]'});
  const a=await peer(t,b=>good(b,actor)),b=await peer(t,b=>stale(b,actor));
  const run=createShardRunner({directory,peers:JSON.stringify([a.config,b.config])});
  const r=await run(body,actor);
  assert.equal(r.mode,'mixed');assert.equal(r.remoteParts,1);assert.equal(r.fallbackParts,1);
  assert.deepEqual(r.counts,expected);
});
