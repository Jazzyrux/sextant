import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const script=readFileSync('public/atlas/geo-files.js','utf8');
const file=(name,data)=>({name,text:async()=>typeof data==='string'?data:JSON.stringify(data)});
const point=coordinates=>({type:'Point',coordinates});
function setup(DOMParser){
 const layers=new Map(),moves=[],nodes={};
 const body={isConnected:true,querySelector:q=>nodes[q]??={}};
 const window={ATLAS_LIVE:{setExternal(id,points,options){
  if(!options)layers.delete(id);
  else layers.set(id,{points,...options});
 }}};
 const panel=(key,title,html)=>{
  assert.equal(key,'geofiles');
  assert.match(html,/multiple/);
  return {querySelector:()=>body};
 };
 vm.runInNewContext(script,{window,DOMParser,panel,focus:(p,zoom)=>moves.push({...p,zoom}),esc:s=>s.replaceAll('<','&lt;')});
 window.atlasGeoFiles();
 return {layers,moves,nodes,open:window.atlasGeoFiles,
   add:(...files)=>nodes.input.onchange({target:{files}}),
   click:(geo,op)=>body.onclick({target:{closest:()=>({dataset:{op},closest:()=>({dataset:{geo}})})}})};
}
test('mixed GeoJSON preserves points, paths, separate exterior and interior rings without sales',async()=>{
 const app=setup();
 const ring=[[1,2],[3,2],[2,4],[1,2]];
 const feature={type:'Feature',properties:{sales:1000},geometry:{type:'GeometryCollection',geometries:[
  point([1,2]),{type:'MultiPoint',coordinates:[[2,2],[4,5,7]]},
  {type:'LineString',coordinates:[[1,3],[4,2]]},
  {type:'MultiLineString',coordinates:[[[1,2],[2,2]],[[3,3],[4,4]]]},
  {type:'Polygon',coordinates:[ring,ring]},
  {type:'MultiPolygon',coordinates:[[ring],[ring]]}
 ]}};
 await app.add(file('<photo>.geojson',{type:'FeatureCollection',features:[feature]}));
 const item=[...app.layers.values()][0];
 assert.equal(item.points.length,3);assert.equal(item.lines.length,7);
 assert.equal(item.closed,false);assert.equal(item.points[0].sales,undefined);
 assert.match(app.nodes['.geo-list'].innerHTML,/&lt;photo>/);
});
test('batch isolates invalid files, permits same filenames, toggles and removes independently',async()=>{
 const app=setup();
 await app.add(file('a.json',point([1,2])),file('bad.json',point([null,2])),file('a.json',point([3,4])));
 const [a,b]=[...app.layers.keys()];
 assert.equal(app.layers.size,2);assert.match(app.nodes['[role=alert]'].textContent,/bad.json/);
 app.click(a,'toggle');assert.deepEqual([...app.layers.keys()],[b]);
 app.open();app.click(a,'center');assert.equal(app.moves.at(-1).lon,1);
 app.click(b,'remove');assert.deepEqual([...app.layers.keys()],[a]);
 app.click(a,'toggle');app.click(a,'toggle');assert.equal(app.layers.size,1);
});
test('date line centering, invalid line never bridges missing vertices',async()=>{
 const app=setup();
 await app.add(file('dateline.json',{type:'MultiLineString',coordinates:[[[179,2],[-179,4]],[[1,1],[null,2],[3,3]]]}));
 assert.equal(app.moves[0].lon,-180);assert.equal(app.moves[0].lat,3);
 assert.equal([...app.layers.values()][0].lines.length,1);
 assert.match(app.nodes['.geo-list'].innerHTML,/1 élément écarté/);
});
test('GPX DOM traversal keeps route and track segments distinct and rejects DTD',async()=>{
 const tag=(localName,children=[],attrs={})=>({localName,children,namespaceURI:'gpx',getAttribute:k=>attrs[k]??null});
 const pair=(tagName,x)=>tag(tagName,[],{lat:'-37.8',lon:String(x)});
 const track=()=>tag('trkseg',[pair('trkpt',144),pair('trkpt',145)]);
 const root=tag('gpx',[pair('wpt',144),tag('rte',[pair('rtept',144),pair('rtept',145)]),tag('trk',[track(),track()])]);
 const app=setup(class {parseFromString(xml){assert.equal(xml,'<gpx/>');return {documentElement:root,getElementsByTagNameNS:()=>[]}}});
 await app.add(file('test.gpx','<gpx/>'),file('bad.gpx','<!DOCTYPE gpx><gpx/>'));
 assert.match(app.nodes['[role=alert]'].textContent,/DTD/);
 const item=[...app.layers.values()][0];
 assert.equal(item.points.length,1);assert.equal(item.lines.length,3);
 assert.equal(item.points[0].lat,-37.8);assert.equal(item.points[0].lon,144);
});
