import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const src=readFileSync(new URL('../public/atlas/orchestrator.js',import.meta.url),'utf8');
const context={window:{}};
vm.runInNewContext(src.replace('  function local(){','  window.schedule=schedule; function local(){'),context);
const schedule=context.window.schedule;
const date='2099-12-31';
const tasks=['a','b','c'].map(id=>({id,mid:'m',date,stop:'Stop',goal:id,receipt:null}));
const mission={id:'m',remote:true,due:date,items:[{cost:50}],budget:100,tasks};
const plan=[{id:'a',cost:20,agent:'alpha',priority:1},{id:'b',cost:12,agent:'beta',deps:['a']},{id:'c',cost:31,agent:'delta'}];
const receipt={verified:true,agentId:'alpha',runId:'run1',deliverable:{sha256:'0'.repeat(64)}};
test('Priority, dependency gates, cent arithmetic and arbitrage after reserving resource costs',()=>{
 const model=schedule(mission,plan);
 assert.equal(model.next.task.id,'a');
 assert.equal(model.remaining,3000);
 assert.match(model.nodes[1].reason,/Prérequis/);
 assert.match(model.nodes[2].reason,/enveloppe/);
 const reversed=schedule(mission,[{...plan[0],priority:3},...plan.slice(1)]);
 assert.equal(reversed.next.agent,'delta');
 assert.equal(reversed.remaining,1900);
});
test('Verified receipt unlocks next step without counting as supplier proof; incomplete hash excluded',()=>{
 const withReceipt=r=>({...mission,tasks:[{...tasks[0],receipt:r},...tasks.slice(1)]});
 const result=schedule(withReceipt(receipt),plan);
 assert.equal(result.next.task.id,'b');
 assert.equal(result.allocated,2000);
 assert.equal(result.remaining,1800);
 assert.match(result.nodes[0].reason,/livraison attendue/);
 assert.equal(schedule(withReceipt({...receipt,deliverable:{}}),plan).next.task.id,'a');
 assert.equal(schedule(withReceipt(receipt),plan.slice(1)).budgetOk,false);
 assert.equal(schedule(withReceipt(receipt),plan.slice(1)).next,undefined);
});
test('Cycles, absent dependencies, expired tasks and invalid estimates are blocked',()=>{
 const cycle=plan.map((p,i)=>i===0?{...p,deps:['b']}:i===2?{...p,deps:['unknown']}:p);
 const result=schedule(mission,cycle);
 assert.equal(result.next,undefined);
 assert.equal(result.nodes.filter(n=>n.reason.includes('Cycle')).length,2);
 assert.equal(schedule({...mission,due:'2000-01-01'},plan).next,undefined);
 assert.equal(schedule(mission,plan.map(p=>({...p,cost:-1}))).next,undefined);
});
test('Local plan restored, GET on request only, explicit mount needed, no automatic run',async()=>{
 const entries=new Map();
 const get=name=>{
  if(!entries.has(name))entries.set(name,{value:'0',isConnected:true});
  return entries.get(name);
 };
 const storage=new Map([['atlas.coordination.1',JSON.stringify({missions:[mission],tasks})],['atlas.orchestration.v1:m',JSON.stringify(plan)]]);
 let mounts=0;const calls=[];
 const window={atlasRequest:async(...args)=>{calls.push(args);return {mission:{...mission,tasks:[{...tasks[0],receipt},...tasks.slice(1)]}}},
   ATLAS_STARNET:{mount:(host,m,t)=>{mounts++;assert.equal(t.id,'b')}}};
 const panel=()=>({querySelector:()=>({querySelector:get})});
 get('[data-run]').querySelector=()=>null;
 vm.runInNewContext(src,{window,panel,localStorage:{getItem:k=>storage.get(k)}});
 window.atlasOrchestrator();
 assert.equal(calls.length,0);
 assert.match(get('[data-run]').innerHTML,/disabled/);
 await get('[data-sync]').onclick();
 assert.deepEqual(calls,[['/api/atlas/missions?id=m']]);
 assert.equal(mounts,0);
 get('[data-prepare]').onclick();
 assert.equal(mounts,1);
 assert.equal(calls.length,1);
});
