import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Worker as Thread} from 'node:worker_threads';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync('public/atlas/compute.js','utf8');
const workerSource=readFileSync('public/atlas/compute-worker.js','utf8');
const origin={lat:0,lon:179.9};
const radii=[5,25,100];
function setup(Worker){
  const window={navigator:{hardwareConcurrency:24}};
  vm.runInNewContext(source.replace('  let task;', '  window.run=run;let task;'),{
    document:{currentScript:{src:'https://example.test/atlas/compute.js?v=123'}},
    window,Worker,URL,DOMException,performance,setTimeout,clearTimeout
  });
  return window.run;
}
const sample=[{lat:0,lon:179.9},{lat:0,lon:-179.9},{lat:'0',lon:'179.25'},
 {lat:0,lon:150},{lat:90,lon:0},{lat:91,lon:0},{lat:null,lon:1},{lat:'',lon:0},{lat:false,lon:179}];
test('sequential mode counts exclusive rings, invalid positions and date line',async()=>{
  const r=await setup()(sample,origin,radii);
  assert.deepEqual([...r.counts],[1,1,1,2,4]);
  assert.equal(r.workers,0);
  await assert.rejects(setup()(sample,origin,[5,5,10]),/croissantes/);
});
test('browser worker protocol on real Node threads limits concurrency, transfers buffers, checks totals and releases threads',async()=>{
  let active=0,peak=0;
  class Worker {
    constructor(url){
      assert.equal(url.href,'https://example.test/atlas/compute-worker.js?v=123');
      const shim=`
      const {parentPort,workerData}=require('node:worker_threads');
      const self={location:{search:'?v=123'},postMessage:data=>parentPort.postMessage(data)};
      function importScripts(path){
        if(path!=='./compute.js?v=123')throw Error('script mismatch');
        eval(workerData.source);
      }
      parentPort.on('message',data=>self.onmessage({data}));`;
      this.thread=new Thread(shim+workerSource,{eval:true,workerData:{source}});
      this.thread.on('message',data=>this.onmessage?.({data}));
      this.thread.on('error',e=>{console.error(e);this.onerror?.(e)});
      peak=Math.max(peak,++active);
    }
    postMessage(msg,transfer){
      this.thread.postMessage(msg,transfer);
      assert.equal(msg.xy.byteLength,0);
    }
    terminate(){active--;this.thread.terminate()}
  }
  const points=Array.from({length:90000},(_,i)=>sample[i%sample.length]);
  const r=await setup(Worker)(points,origin,radii);
  assert.equal(r.workers,4);
  assert.deepEqual([...r.counts],[10000,10000,10000,20000,40000]);
  assert.ok(r.parallelMs>0&&r.serialMs>0);
  assert.equal(peak,4);assert.equal(active,0);
});
test('worker error falls back to a clean sequential run without double counting',async()=>{
  class Failed {
    postMessage(){this.onerror({})}
    terminate(){}
  }
  const r=await setup(Failed)(sample,origin,radii,{compare:false});
  assert.equal(r.workers,0);assert.deepEqual([...r.counts],[1,1,1,2,4]);
});
test('cancel immediately releases stalled workers and does not launch a fallback',async()=>{
  const ac=new AbortController();
  let terminated=0;
  class Stalled{postMessage(){}terminate(){terminated++}}
  const done=setup(Stalled)(sample,origin,radii,{signal:ac.signal});
  ac.abort();
  await assert.rejects(done,{name:'AbortError'});
  assert.equal(terminated,1);
});
test('cross check rejects a discrepancy even if total count agrees',async()=>{
  class Wrong{
    postMessage({id,xy}){this.onmessage({data:{id,counts:[xy.length/2,0,0,0,0]}})}
    terminate(){}
  }
  await assert.rejects(setup(Wrong)(sample,origin,radii),/divergents/);
});
