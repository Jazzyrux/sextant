import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {test} from 'node:test';
import assert from 'node:assert/strict';

const source=readFileSync(new URL('../public/atlas/starnet-desk.js',import.meta.url),'utf8');
const receipt={verified:true,runId:'run-123',agentId:'agent',completedAt:'2026-12-10',deliverable:{sha256:'b'.repeat(64)}};
function mount(data,request){
  const elements=new Map();
  const get=key=>{
    if(!elements.has(key))elements.set(key,{value:''});
    return elements.get(key);
  };
  get('[data-filter]').value='all';
  get('[data-group]').value='mission';
  const localStorage={getItem:key=>{
    assert.equal(key,'atlas.coordination.1');
    return typeof data==='string'?data:JSON.stringify(data);
  }};
  const panel=(name,title,html)=>{
    assert.equal(name,'workqueue');
    assert.match(html,/Lecture seule/);
    return {querySelector:()=>({querySelector:get})};
  };
  const window={atlasRequest:request};
  runInNewContext(source,{localStorage,window,panel});
  window.atlasWorkQueue();
  return {get,window,html:()=>get('[data-results]').innerHTML};
}
const demo={
  missions:[{id:'m/1',remote:true,title:'Mission port'},{id:'m2',title:'<Autre>'}],
  tasks:[{mid:'m/1',human:'René',goal:'A',receipt,date:'2000-01-01'},
    {mid:'m/1',human:'Jules',goal:'B',proof:'https://example.org/proof',deliveredAt:123},
    {mid:'m2',human:'Jules',goal:'<img>',receipt}],
};
test('Queue filters, groups, escapes, distinguishes drafts from server receipts and opens matching mission',()=>{
  const {get,window,html}=mount(demo);
  assert.match(html(),/Livraison enregistrée/);
  assert.match(html(),/Fiche disponible · En retard/);
  assert.match(html(),/Brouillon/);
  assert.match(html(),/&lt;img&gt;/);
  assert.equal(html().split('run-123').length-1,1);
  get('input').value='rene agent';get('input').oninput();
  assert.doesNotMatch(html(),/Brouillon|Livraison enregistrée/);
  get('input').value='';
  get('[data-group]').value='human';get('[data-group]').onchange();
  assert.match(html(),/<h3>Jules<\/h3>/);
  get('[data-filter]').value='late';get('[data-filter]').onchange();
  assert.match(html(),/run-123/);assert.doesNotMatch(html(),/Livraison enregistrée/);
  let selected;
  window.atlasOpenMission=id=>{selected=id};
  get('[data-results]').onclick({target:{closest:()=>({dataset:{mission:'0'}})}});
  assert.equal(selected,'m/1');
});
test('Explicit GET only, no job, no duplicate, receipt removed on new read; wrong id never replaces data',async()=>{
  const calls=[];
  const {get,html}=mount(demo,async(...args)=>{
    calls.push(args);
    return {mission:{id:calls.length===1?'m/1':'wrong',tasks:[{goal:calls.length===1?'fresh':'wrong',receipt:null}]}};
  });
  assert.equal(calls.length,0);
  const refresh=get('[data-refresh]');
  await Promise.all([refresh.onclick(),refresh.onclick()]);
  assert.deepEqual(calls,[['/api/atlas/missions?id=m%2F1']]);
  assert.match(html(),/fresh/);assert.doesNotMatch(html(),/run-123/);
  await refresh.onclick();
  assert.match(html(),/fresh/);assert.doesNotMatch(html(),/wrong/);
  assert.match(get('[role=status]').textContent,/impossible/);
});
test('Unreadable registry and draft-only mode cannot initiate server calls',async()=>{
  for(const data of ['invalid',{missions:[demo.missions[1]],tasks:demo.tasks}]){
    let calls=0;
    const {get}=mount(data,()=>{calls++});
    assert.equal(get('[data-refresh]').disabled,true);
    await get('[data-refresh]').onclick();
    assert.equal(calls,0);
  }
});
