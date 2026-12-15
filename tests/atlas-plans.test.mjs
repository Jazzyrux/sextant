import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {runInNewContext} from 'node:vm';
import {plans} from '../scripts/atlas-plans.mjs';
import {transact} from '../scripts/atlas-store.mjs';

function setup(t) {
  const dir=mkdtempSync(join(tmpdir(),'atlas-plans-'));
  const before=process.env.ATLAS_DB_FILE;
  process.env.ATLAS_DB_FILE=join(dir,'ledger.sqlite');
  t.after(()=>{if(before===undefined)delete process.env.ATLAS_DB_FILE;else process.env.ATLAS_DB_FILE=before;rmSync(dir,{recursive:true,force:true})});
  const actor={id:'alice',role:'owner'};
  const mission={id:randomUUID(),owner:'alice',title:'Mer',pax:5,budget:100,account:'ATLAS',due:'2099-01-01',start:'2099-01-01T01:00:00Z',end:'2099-01-01T03:00:00Z',
    items:['crew','vessel'].map(kind=>({name:kind,kind,id:kind,assetId:kind,cost:40,source:'https://example.org/test',providerId:'captain',capacity:5})),
    tasks:['a','b'].map(id=>({id,goal:'Objectif '+id,date:'2099-01-01',stop:'Limite'}))};
  transact('mission',{mission,action:'create'},actor);
  const get={action:'get',missionId:mission.id};
  const save={...get,action:'save',version:0,steps:[{id:'a',agent:'A',priority:1,cost:9.99,deps:[]},{id:'b',agent:'B',priority:2,cost:10.01,deps:['a']}]};
  return {actor,get,save,mission};
}

test('Versioned owner plans survive reopen, reject stale saves and preserve immutable history',t=>{
  const {actor,get,save}=setup(t);
  assert.equal(plans(get,actor).plan.version,0);
  const first=plans(save,actor);
  assert.deepEqual(plans(get,{...actor}),first);
  assert.throws(()=>plans(save,actor),{status:409});
  assert.throws(()=>plans(get,{id:'captain',role:'provider'}),{status:403});
  assert.throws(()=>plans(get,{id:'bob',role:'owner'}),{status:403});
  assert.equal(plans({...save,version:1},actor).plan.version,2);
  const db=new DatabaseSync(process.env.ATLAS_DB_FILE);
  try{
    assert.equal(db.prepare('select count(*) n from atlas_plans').get().n,2);
    assert.equal(db.prepare("select count(*) n from atlas_events where kind='plan'").get().n,2);
  }finally{db.close()}
});
test('Cycle, missing tasks, duplicated steps and all planned expenses rejected atomically',t=>{
  const {actor,get,save}=setup(t);
  const [a,b]=save.steps;
  for(const steps of [[a],[a,a],[{...a,deps:['b']},b],[{...a,cost:10},b],[a,{...b,deps:['missing']}],[a,{...b,cost:'0'}],[a,{...b,cost:0.001}]]){
    assert.throws(()=>plans({...save,steps},actor),{status:422});
  }
  assert.equal(plans(get,actor).plan.version,0);
});
test('A stale browser plan is retained until the operator explicitly loads the server revision',async t=>{
  const {actor,mission,save}=setup(t);
  plans(save,actor);
  const storage=new Map([['atlas.coordination.1',JSON.stringify({missions:[{...mission,remote:true}],tasks:mission.tasks.map(task=>({...task,mid:mission.id}))})]]);
  const key='atlas.orchestration.v1:'+mission.id;
  storage.set(key,JSON.stringify(save.steps.map(p=>({...p,agent:'local'}))));
  const elements=new Map();
  function select(s){
    if(!elements.has(s))elements.set(s,{value:'0',isConnected:true,querySelector:select});
    return elements.get(s);
  }
  const window={atlasRequest:async(path,body)=>{
    assert.equal(path,'/api/atlas/plans');
    return plans(body,actor);
  }};
  const localStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)};
  runInNewContext(readFileSync(new URL('../public/atlas/orchestrator.js',import.meta.url),'utf8'),{window,localStorage,panel:()=>({querySelector:select})});
  window.atlasOrchestrator();
  await select('[data-publish]').onclick();
  assert.match(select('[role=status]').textContent,/Conflit/);
  assert.equal(select('[data-publish]').disabled,true);
  await select('[data-fetch]').onclick();
  assert.equal(JSON.parse(storage.get(key))[0].agent,'local');
  select('[data-accept]').onclick();
  assert.equal(JSON.parse(storage.get(key))[0].agent,'A');
  assert.equal(storage.get(key+':base'),'1');
});
