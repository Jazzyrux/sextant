import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const window={};
for(const suffix of ['-events','-tsunamis','']){
  vm.runInNewContext(readFileSync(new URL('../public/atlas/reconstruction'+suffix+'.js',import.meta.url),'utf8'),{window});
}
const {parseSeries,track,phases,envelopes,threshold,survey}=window.AtlasReconstructionTools;
test('Les jalons ne deviennent jamais des positions ni des trajectoires inventées',()=>{
  assert.equal(window.AtlasEvents.length,2);
  for(const {events} of window.AtlasEvents){
    assert.equal(track(events).length,0);
    assert.ok(events.every((e,i)=>e.source&&e.url&&(!i||Date.parse(events[i-1].time)<Date.parse(e.time))));
  }
  const flight=window.AtlasEvents[0].events;
  assert.equal(flight.length,25);
  assert.equal(flight[0].altitude,304.8);
  assert.equal(flight.at(-1).altitude,1.524);
});
test('Chaque station conserve sa cote et sa position horizontale aux deux échelles',()=>{
  for(const site of window.AtlasTsunamis){
    const a=survey(site.points,site)[1],b=survey(site.points,site,1000)[1];
    assert.equal(a.positions.length,site.points.length*3);
    site.points.forEach((p,i)=>{
      assert.equal(a.positions[3*i+1],Math.fround(p.height));
      assert.equal(b.positions[3*i+1],Math.fround(p.height*1000));
      assert.equal(a.positions[3*i],b.positions[3*i]);
    });
  }
});
test('Série datée, passage du méridien 180 et refus des données incomplètes',()=>{
  const p={lat:0,lon:179.99,time:'2021-01-01T00:00:00Z',altitude:1};
  const read=events=>parseSeries(JSON.stringify({name:'Test',source:'test',events}));
  const data=read([p,{...p,lon:-179.99,time:'2021-01-01T00:00:01Z'}]);
  assert.ok(Math.abs(track(data.events)[0].positions[3]-2223.9)<1);
  for(const events of [[p,p],[{...p,lat:91}],[{...p,altitude:null}],[{...p,time:'2021-01-01'}]])assert.throws(()=>read(events));
});
test('Pont Revit, repère Y haut, retrait, ajout et simulation de seuil sans modifier la référence',()=>{
  const box=id=>({id,min:[1,2,3],max:[4,5,6]});
  const read=(...ids)=>envelopes({etat:'ok',primitives:ids.map(box)});
  assert.throws(()=>read('a','a'));
  assert.throws(()=>envelopes({etat:'injoignable'}));
  const base=read('a','b'),next=read('a','c');
  assert.deepEqual([...base[0].positions.slice(0,3)],[1,3,-2]);
  assert.equal(phases(base,next).removed,1);
  assert.equal(phases(base,next).added,1);
  assert.equal(threshold(base,2).count,0);
  assert.equal(threshold(base,3).count,2);
  assert.equal(base[0].color,'#95d7ff');
});
test('Un relevé 3D antérieur reste distinct des projets, simulations et révisions sans heure',()=>{
  const models=['Relevé','Projet','Simulation','Relevé'].map((type,i)=>({time:'2019-04-1'+i,type}));
  const {phaseAt}=window.AtlasReconstructionTools;
  assert.equal(phaseAt(models,'2019-04-13T18:00+02:00'),models[0]);
  assert.equal(phaseAt(models,'2019-04-10'),null);
  assert.equal(phaseAt(models,'2019-04-15'),models[3]);
});
