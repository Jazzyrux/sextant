// node scripts/aggregate-italy.mjs [public/data/it] [detail|overview]
// Input: italy_territories.py, optional joined/*.geojson from join_italy.py,
// optional catalogues.json (it-catalogues.mjs) and services.json (import-it-services.py).
import {baseline} from './it-catalogues.mjs';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,existsSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const root=resolve(process.argv[2]||'public/data/it'), variant=process.argv[3]||'detail';
assert(['detail','overview'].includes(variant));
const read=p=>JSON.parse(readFileSync(resolve(root,p)));
const path='istat/'+variant+'/';
const istat=read(path+'manifest.json');
const raw=readFileSync(resolve(root,path+'regions.geojson'));
const hash=b=>createHash('sha256').update(b).digest('hex');
assert.equal(hash(raw),istat.layers.find(l=>l.file==='regions.geojson').sha256);
const geo=JSON.parse(raw);
const cat=existsSync(root+'/catalogues.json')?read('catalogues.json'):baseline;
const areas=new Map(cat.areas.map(a=>[a.code,a]));
assert.equal(areas.size,20);
const byCode=new Map();
for(const {properties:p} of geo.features){
 const a=areas.get(p.code);
 assert(a&&!byCode.has(p.code));
 // Publisher domicile is not the spatial extent of a dataset.
 p.it_regione=p.code;p.catalogue_publishers=a.publishers;p.catalogue_entries=a.count;
 p.observed_layers={};byCode.set(p.code,p);
}
assert.equal(byCode.size,20);
const report={country:'IT',variant,vintage:istat.date,istat:istat.source,attribution:istat.attribution,catalogue:cat.evidence[0],nationalEntries:cat.national,regionalPublisherEntries:cat.areas.reduce((n,a)=>n+a.count,0),layers:[],services:existsSync(root+'/services.json')?read('services.json').sources:[]};
if(existsSync(root+'/joined'))for(const file of readdirSync(root+'/joined').filter(f=>f.endsWith('.geojson')).sort()){
 const bytes=readFileSync(resolve(root,'joined',file));
 const features=JSON.parse(bytes).features;
 let located=0;
 for(const f of features){
 const p=byCode.get(f.properties?.it_regione);
 if(!p)continue;
 p.observed_layers[file]=(p.observed_layers[file]||0)+1;located++;
 }
 report.layers.push({file,sha256:hash(bytes),count:features.length,located,unmatched:features.length-located});
}
const out=JSON.stringify(geo);
report.regions={file:'regions-catalogues.geojson',count:geo.features.length,sha256:hash(out)};
writeFileSync(root+'/'+report.regions.file,out);
writeFileSync(root+'/aggregation.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report.layers));
const rows=geo.features.map(({properties:{name,it_regione,catalogue_entries,observed_layers}})=>({name,it_regione,catalogue_entries,observed_layers}));
writeFileSync(root+'/regional-summary.json',JSON.stringify(rows)+'\n');
