import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const window={};
Function('window',readFileSync('public/atlas/spatial-join.js','utf8'))(window);
const join=window.atlasSpatialJoin;
const box=(x,y,d)=>[[x,y],[x+d,y],[x+d,y+d],[x,y+d],[x,y]];
const zone={geometry:'polygon',geometryType:'MultiPolygon',parts:[box(0,0,8),box(1,1,4),box(20,20,5)]};
test('flat publication rings, disjoint islands, hole rims, repeated observation and shared border',()=>{
 const points=[[0,0],[2,2],[1,2],[21,22],[8,2],[8,2],[9,3],[60,20]].map(([lon,lat])=>({lon,lat}));
 assert.deepEqual(join(points,[zone,{parts:[box(6,0,5)]}]),{inside:6,outside:2,invalid:0,invalidPolygons:0});
});
test('GeoJSON multipolygon and polygons respect holes and anti-meridian',async()=>{
 const geo={type:'Feature',geometry:{type:'MultiPolygon',coordinates:[[box(0,0,8),box(1,1,4)],[box(20,20,5)]]}};
 const date={type:'Polygon',coordinates:[[[179,0],[-179,0],[-179,4],[179,4],[179,0]]]};
 const pts=[[0,0],[2,2],[21,22],[-179.5,1],[179.5,1],[0,10],[0,3],[180,1]];
 const expected={inside:6,outside:2,invalid:0,invalidPolygons:0};
 assert.deepEqual(join(pts,[geo,date]),expected);
 assert.deepEqual(await join.async(pts,[geo,date]),expected);
});
test('invalid ring invalidates the entire feature and malformed points stay separate',()=>{
 const bad=[{parts:[box(0,0,8),[[1,1],[2,2],[3,3]]]},null,{parts:[]},{parts:[[[-10,1],[0,0],[null,3]]]}];
 assert.deepEqual(join([[0,0],null,[null,1],['',0],{lat:91,lon:0},[181,1],{lat:3,lon:2}],bad),{inside:0,outside:2,invalid:5,invalidPolygons:4});
});
test('indexed result matches an independent rectangle union on many cells',async()=>{
 const pts=Array.from({length:20000},(_,i)=>[(i%200)/10,Math.floor(i/200)/10]);
 const rects=Array.from({length:100},(_,i)=>[i%15,i%7]);
 const n=pts.filter(([x,y])=>rects.some(([a,b])=>a<=x&&x<=a+2&&b<=y&&y<=b+2)).length;
 const zones=rects.map(([a,b])=>({parts:[box(a,b,2)]}));
 assert.deepEqual(await join.async(pts,zones),{inside:n,outside:pts.length-n,invalid:0,invalidPolygons:0});
 const c=new AbortController();c.abort();
 await assert.rejects(join.async(pts,zones,{signal:c.signal}),{name:'AbortError'});
});
