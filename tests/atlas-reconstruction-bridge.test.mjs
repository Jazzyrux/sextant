import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const script=readFileSync(new URL('../public/atlas/reconstruction-bridge.js',import.meta.url),'utf8');
function bridge(rows=[],twins=[]) {
  const window={ATLAS_LIVE:{
    enabledIds:()=>['offline','observations'],
    inspect:id=>id==='observations'?{provider:'Station',sourceUrl:'https://example.org/'}:null,
    samples:()=>rows,
  }};
  vm.runInNewContext(script,{window,URL,localStorage:{getItem:key=>{
    assert.equal(key,'atlas.twin.1');
    if (!twins) throw Error('blocked');
    return JSON.stringify(twins);
  }}});
  return ()=>JSON.parse(JSON.stringify(window.AtlasHistoricalLayers()));
}
const a={lat:5,lon:6,time:'2026-02-02T12:00:00Z',objectId:'v1',altitudeM:10};
const b={...a,lat:7,time:'2026-02-02T13:00:00Z',altitudeM:undefined,altitude:45,depth:100};

test('Bhote Koshi references the documented days without timed witness paths or camera heights',()=>{
  const [pack]=bridge([],null)();
  assert.deepEqual(pack.events.map(e=>e.time),['2021-10-16','2026-08-26','2026-08-27']);
  assert.ok(pack.events.every(e=>!('altitude' in e)&&!('lat' in e)&&e.url.startsWith('https://')));
  assert.match(pack.description,/CC BY-NC/);
});
test('Live replay sorts, deduplicates and tracks a single identity from enabled samples only',()=>{
  const rows=[b,a,a,{...a,objectId:'v2'},{...b,objectId:'v3'}];
  const read=bridge(rows);
  const result=read();
  assert.equal(result.length,2);
  const track=result[1];
  assert.equal(track.lat,5);
  assert.deepEqual(track.events.map(e=>e.lat),[5,7]);
  assert.equal(track.events[0].altitude,10);
  assert.ok(!('altitude' in track.events[1]));
  rows.length=0;
  assert.equal(read().length,1);
});
test('Reject conflicting, undated, derived or unrelated coordinates and ambiguous times',()=>{
  for (const rows of [
    [a,b,{...b,lon:12}], [a,{...b,time:'2026-02-30'}], [a,{...b,time:'2026-01-05T00:01'}],
    [a,{...b,time:undefined,readAt:b.time}], [a,{...b,lat:null}], [a,{...b,derived:true}],
    [a,b].map(p=>({...p,id:'reused',objectId:undefined})),
  ]) assert.equal(bridge(rows)().length,1);
});
test('Twin counts follow source read times for one method, provider and perimeter without anonymous tracks',()=>{
  const snap={zone:{lat:10,lon:11,radius:8},id:'t',sample:[{lat:9,lon:12}],count:2,method:'v1',readAt:a.time};
  const newer={...snap,count:0,readAt:b.time};
  const result=bridge([],[newer,snap,{...snap,method:'v2'},{...snap,provider:'other'},
    {...snap,zone:{...snap.zone,radius:12}},{...snap,readAt:null,date:Date.now()}])();
  assert.equal(result.length,2);
  assert.equal(result[1].lat,10);
  assert.equal(result[1].events.length,2);
  assert.match(result[1].events[1].label,/^0 positions/);
  assert.ok(result[1].events.every(e=>!('lat' in e)));
  assert.equal(bridge([],[snap,newer,{...newer,count:1}])().length,1);
});
