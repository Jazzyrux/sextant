import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const script = readFileSync(new URL('../public/atlas/live-layers.js', import.meta.url),'utf8');
async function scene(data={}, clock=()=>0) {
  const cam={W:1000,H:800,CX:500,CY:400,lat:0,lon:0,zoom:1,lens:'Carte'};
  const calls=[];
  const ctx={
    drawImage(){},setTransform(){},beginPath(){calls.push('begin')},
    fill(rule){calls.push(rule)},stroke(){calls.push('stroke')},
    lineTo(){},moveTo(){},arc(){},fillRect(){}
  };
  const document={
    readyState:'loading',addEventListener(){},getElementById(){return null},
    createElement:()=>({getContext:()=>ctx})
  };
  const window={ATLAS_LIVE_CAMERA:()=>cam};
  const fetch=async url=>{
    const payload=data[url.split('/').at(-1)];
    return {ok:Boolean(payload),status:404,json:async()=>payload};
  };
  const errors=[];
  vm.runInNewContext(script,{window,document,fetch,performance:{now:clock},
    setTimeout:()=>1,console:{warn:(_,e)=>errors.push(e)}});
  const api=window.ATLAS_LIVE;
  await api.toggle('fr-dvf-sales');
  const draw=()=>{api.draw(ctx);assert.deepEqual(errors,[])};
  const pick=(x=500,y=400,tolerance=0)=>api.pick(x,y,tolerance);
  return {api,cam,calls,window,draw,pick};
}
test('point carries observation, value zero, collection date, provenance and no geometry payload',async()=>{
  const {api,draw,pick}=await scene({'water.json':{
    provider:'City',license:'CC BY',readAt:1770000000000,sourceUrl:'https://example.org/a',
    points:[{lat:0,lon:0,title:'Station',id:2,value:0,unit:'mm',date:'2025-10-10',parts:[1],quality:true}]
  }});
  await api.toggle('water');
  assert.equal(pick(),null);
  draw();
  const p=pick();
  assert.equal(p.geometry,'point');
  assert.equal(p.layerId,'water');
  assert.equal(p.name,'Station');
  assert.equal(p.unit,'mm');
  assert.equal(p.value,0);
  assert.equal(p.readAt,1770000000000);
  assert.equal(p.date,'2025-10-10');
  assert.equal(p.sourceUrl,'https://example.org/a');
  assert.equal(p.provider,'City');
  assert.equal(p.license,'CC BY');
  assert.equal(p.attributes.quality,true);
  assert.equal(p.attributes.parts,undefined);
  assert.equal(pick(507,400,6).id,p.id);
  assert.equal(pick(508,400,6),null);
  await api.toggle('water');
  assert.equal(pick(),null);
});
test('globe omits rear hemisphere, respects shifted viewport and releases stale external layers',async()=>{
  const {api,cam,draw,pick}=await scene();
  cam.lens='Globe';
  api.setExternal('geofile:1',[{name:'Here',lat:0,lon:0},{name:'Rear',lat:0,lon:180}],{label:'File'});
  draw();
  assert.equal(pick().name,'Here');
  assert.equal(pick().nature,'local');
  cam.CX+=21;
  assert.equal(pick(),null);
  draw();
  assert.equal(pick(521).source,'File');
  api.setExternal('geofile:1',[]);
  assert.equal(pick(521),null);
});
test('line uses closest segment, not its bounding box or nearest endpoint',async()=>{
  const {api,draw,pick}=await scene({'rivers.json':{
    features:[{geometry:'line',parts:[[[-30,0],[30,0]],[[50,30],[55,30]]],properties:{name:'Creek',flow:8}}]
  }});
  await api.toggle('rivers');
  draw();
  const hit=pick(500,403,4);
  assert.equal(hit.geometry,'line');
  assert.equal(hit.name,'Creek');
  assert.equal(hit.attributes.flow,8);
  assert.ok(Math.abs(hit.lat)<1e-10 && Math.abs(hit.lon)<1e-10);
  assert.equal(pick(500,390,4),null);
  assert.equal(pick(500,400,-1).name,'Creek');
});
test('external point under a line: a click on the trace opens the line, nearest pointer wins', async()=>{
  const {api,draw,pick}=await scene();
  api.setExternal('starnet',[{name:'Lyon',lat:0,lon:0}],{label:'StarNet'});
  api.setExternal('line-test',[],{label:'Ligne',lines:[[[-5,0],[5,0]]]});
  draw();
  // Clic sur le tracé, à moins de 2,2 px du point : la ligne est plus proche.
  const onLine=pick(500.7,400.15,8);
  assert.equal(onLine.geometry,'line');
  assert.equal(onLine.name,'Ligne');
  assert.equal(onLine.layerId,'line-test');
  // À distance égale (centre du point sur le tracé), le calque du dessus, la ligne, gagne.
  const atCenter=pick(500,400,8);
  assert.equal(atCenter.geometry,'line');
  assert.equal(atCenter.name,'Ligne');
});
const ring=n=>[[-n,-n],[n,-n],[n,n],[-n,n],[-n,-n]];
test('fills and selects polygon shells, preserves same-winding holes and distinct parts',async()=>{
  const {api,draw,pick,calls}=await scene({'lakes.json':{
    features:[{geometry:'polygon',parts:[ring(20),ring(5),ring(2).map(([a,b])=>[a+40,b])],label:'Lake'}]
  }});
  await api.toggle('lakes');
  draw();
  assert.ok(calls.includes('evenodd'));
  assert.equal(pick(),null);
  assert.equal(pick(545).geometry,'polygon');
  assert.equal(pick(640).name,'Lake');
  assert.equal(pick(600),null);
});
test('long polygon preserves its canvas path across the frame budget before selection',async()=>{
  let now=0;
  const vertices=Array.from({length:2200},(_,i)=>[20*Math.cos(i/350),20*Math.sin(i/350)]);
  const {api,draw,pick,calls}=await scene({'area.json':{features:[{geometry:'polygon',parts:[vertices]}]}},()=>now+=1.5);
  await api.toggle('area');
  draw();
  assert.equal(api.progress('area').done,false);
  assert.equal(pick(),null);
  for(let i=0;i<8&&!api.progress('area').done;i++)draw();
  assert.equal(pick().geometry,'polygon');
  assert.deepEqual(calls,['begin','stroke','evenodd']);
});
test('incremental point index only exposes committed portions of a layer',async()=>{
  let now=0;
  const rows=Array(4000).fill({lat:10,lon:1});
  rows.push({name:'Last',lat:0,lon:0});
  const {api,draw,pick}=await scene({'grid.json':{points:rows}},()=>now+=1.3);
  await api.toggle('grid');
  draw();
  assert.ok(api.progress('grid').drawn>0);
  assert.equal(pick(),null);
  for(let i=0;i<8&&!api.progress('grid').done;i++)draw();
  assert.equal(pick().name,'Last');
});
test('external catalogue provenance, draw order, closure and dateline discontinuity',async()=>{
  const {api,window,draw,pick}=await scene();
  window.ATLAS_LIVE_DATASETS={entries:()=>[{id:'12',publisher:'Open',licence:'CC0',url:'https://example.org'}]};
  api.setExternal('ckan:12',[{lat:0,lon:0}],{label:'CKAN'});
  api.setExternal('geofile:2',[],{lines:[[[-10,-10],[10,-10],[10,10]]],closed:true});
  draw();
  assert.equal(pick(500,400,0.01).geometry,'line');
  api.setExternal('geofile:2',[],{lines:[[[179,0],[-179,0]]]});
  draw();
  assert.equal(pick().provider,'Open');
  assert.equal(pick().license,'CC0');
  assert.equal(pick().sourceUrl,'https://example.org');
});
test('reload invalidates old picks, preserves last successful data and signals refresh errors',async()=>{
  const data={'a.json':{points:[{lat:0,lon:0,name:'A'}]}};
  const {api,draw,pick}=await scene(data);
  await api.toggle('a');
  draw();
  assert.equal(pick().name,'A');
  data['a.json']={points:[{lat:0,lon:0,name:'B'}]};
  await api.load('a');
  assert.equal(pick(),null);
  draw();
  assert.equal(pick().name,'B');
  delete data['a.json'];
  await assert.rejects(api.load('a'));
  assert.equal(pick().name,'B');
  assert.match(pick().error,/404/);
});
test('an older fetch cannot replace a newer indexed observation',async()=>{
  const data={'station.json':{readAt:20,points:[{lat:0,lon:0,title:'39 cpm',meta:'2024-11-16T00:18:30.000Z'}]}};
  const {api,draw,pick}=await scene(data);
  await api.toggle('station');
  draw();
  data['station.json']={readAt:10,points:[{lat:0,lon:0,title:'Obsolete'}]};
  await assert.rejects(api.load('station'),/antérieur/);
  assert.equal(pick().name,'39 cpm');
  assert.equal(pick().date,'2024-11-16T00:18:30.000Z');
  assert.equal(pick().readAt,20);
  assert.match(pick().error,/antérieur/);
});
