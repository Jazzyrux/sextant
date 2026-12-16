// node scripts/import-it-mimit.mjs [--dir <cached CSV directory>] [--db .gev/census.sqlite]
// MIMIT, Osservaprezzi Carburanti • IODL 2.0 https://www.dati.gov.it/iodl/2.0/
// Sectoral establishments only. idImpianto is not a business registration number.
// Each run upserts a dated observation. Absence does not establish closure.
import { readFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { openBusinessStore } from '../services/starnet/agents/store.js'
const {values:{dir,db}}=parseArgs({options:{dir:{type:'string'},db:{type:'string',default:'.gev/census.sqlite'}}})
const base='https://www.mimit.gov.it/images/exportCSV/'
async function load(name,header){
 const file=name+'.csv'
 let bytes
 if(dir) bytes=await readFile(dir+'/'+file)
 else {
  const response=await fetch(base+file,{signal:AbortSignal.timeout(60000)})
  if(!response.ok)throw Error(file+' HTTP '+response.status)
  bytes=await response.arrayBuffer()
 }
 const [stamp,fields,...rows]=new TextDecoder('utf-8',{fatal:true}).decode(bytes).trim().split(/\r?\n/)
 const date=/^Estrazione del (\d{4}-\d\d-\d\d)$/.exec(stamp)?.[1]
 if(!date||fields!==header||!rows.length) throw Error('Unexpected MIMIT feed: '+name)
 return {date,rows}
}
const [sites,prices]=await Promise.all([
 load('anagrafica_impianti_attivi','idImpianto|Gestore|Bandiera|Tipo Impianto|Nome Impianto|Indirizzo|Comune|Provincia|Latitudine|Longitudine'),
 load('prezzo_alle_8','idImpianto|descCarburante|prezzo|isSelf|dtComu')
])
if(sites.date!==prices.date)throw Error('Mismatched snapshots')
const bySite=new Map(),seen=new Set(),records=[]
let located=0,matched=0,rejected=0
for(const row of prices.rows){
 const [id,fuel,value,self,at]=row.split('|')
 if(!/^\d+$/.test(id)||!fuel||!(Number(value)>0)||!['0','1'].includes(self)||!at)continue
 if(!bySite.has(id))bySite.set(id,new Set())
 bySite.get(id).add(fuel.trim())
}
for(const row of sites.rows){
 const parts=row.split('|').map(s=>s.trim())
 const [sourceId,operator,brand,type]=parts
 const [address,city,region,y,x]=parts.slice(-5)
 const name=parts.slice(4,-5).join(' | ')||brand||operator
 if(parts.length<10||!/^\d+$/.test(sourceId)||!name||seen.has(sourceId)||!/^([A-Z]{2})$/.test(region)){rejected++;continue}
 seen.add(sourceId)
 const lat=Number(y.replace(',','.')),lon=Number(x.replace(',','.'))
 const ok=lat>=35.4&&lat<=47.2&&lon>=6.6&&lon<=18.6
 if(ok)located++
 const fuels=bySite.get(sourceId)
 if(fuels)matched++
 records.push({id:'it-mimit:'+sourceId,source:'it-mimit',sourceId,country:'IT',name,
 registry:'MIMIT Osservaprezzi Carburanti',registryUrl:base+'anagrafica_impianti_attivi.csv',
 address,city,region,lat:ok?lat:null,lon:ok?lon:null,industry:'Distribuzione carburanti',
 sector:'energy',products:fuels?[...fuels].join(', '):null,
 description:[type,brand,operator&&'Gestore: '+operator,'MIMIT · IODL 2.0 · '+sites.date].filter(Boolean).join(' · ')})
}
if(!records.length||!located||!matched||rejected>sites.rows.length*.05)throw Error('Abnormal coverage, no writes')
const store=openBusinessStore({file:db})
try{
 const written=store.upsertMany(records)
 console.log(JSON.stringify({date:sites.date,sites:records.length,located,matched,rejected,written}))
 if(written!==records.length)process.exitCode=1
}finally{store.close()}
