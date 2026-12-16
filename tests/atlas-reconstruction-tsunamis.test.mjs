import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const window = {};
vm.runInNewContext(readFileSync(new URL('../public/atlas/reconstruction-tsunamis.js',import.meta.url),'utf8'),{window});
const [jp,th] = window.AtlasTsunamis;

test('les centres correspondent à des observations traçables',()=>{
  for(const event of [jp,th]){
    assert.ok(event.points.some(p=>p.lat===event.lat && p.lon===event.lon));
    assert.equal(new Set(event.points.map(p=>p.record)).size,event.points.length);
    for(const p of event.points){
      assert.ok(p.source && p.label && p.datum);
      assert.equal(new URL(p.url).protocol,'https:');
      assert.equal(p.reliability,'A');
      assert.ok(p.height>0 && Number.isFinite(p.height));
      assert.ok(['inundation','runup'].includes(p.kind));
    }
  }
});

test('PARI · la cote corrigée et la profondeur au sol sont distinctes',()=>{
  assert.equal(jp.date,'2011-03-11');
  assert.equal(jp.points.length,13);
  const byId=id=>jp.points.find(p=>p.record===id);
  assert.equal(byId('3-3').height,5.40);
  assert.equal(byId('3-3').depth,2.47);
  assert.equal(byId('3-5').kind,'runup');
  assert.equal(byId('3-5').height,13.37);
  assert.equal(byId('3-5').depth,0);
  assert.ok(Math.abs(byId('3-5').lat-40.182975)<1e-7);
  assert.ok(Math.abs(byId('3-5').lon-141.80294722)<1e-7);
  assert.equal(byId('4-7').kind,'inundation');
  assert.equal(byId('4-7').height,14.75);
  assert.ok(!('depth' in byId('4-7')));
});

test('Tsuji · conversion des minutes décimales et sélection des marques visibles',()=>{
  assert.equal(th.date,'2004-12-26');
  assert.equal(th.points.length,6);
  assert.ok(th.points.every(p=>p.kind==='inundation' && p.evidence.includes('W') && !('depth' in p)));
  const mark=th.points.find(p=>p.record==='25');
  assert.ok(Math.abs(mark.lat-8.85265)<1e-7);
  assert.ok(Math.abs(mark.lon-98.27245)<1e-7);
  assert.equal(mark.height,5.8);
  assert.equal(th.points.find(p=>p.record==='37').height,4);
});
