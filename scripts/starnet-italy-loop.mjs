// Node >=24. Run from sextant root: node scripts/starnet-italy-loop.mjs
// Mount ATLAS_DATA on durable storage. One process owns both roles.
// No third-party resource URLs from the catalogue are executed.
import {DatabaseSync} from 'node:sqlite'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {existsSync,mkdirSync,writeFileSync,renameSync} from 'node:fs'
import {resolve} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import {collect} from './it-catalogues.mjs'
import {createServer} from 'node:http'
const dir=resolve(process.env.ATLAS_DATA||'.gev/it-discovery')
mkdirSync(dir,{recursive:true})
const db=new DatabaseSync(resolve(dir,'queue.sqlite'))
db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS cursor(id INTEGER PRIMARY KEY,pass INTEGER,pos INTEGER);
INSERT OR IGNORE INTO cursor VALUES(1,1,0);
CREATE TABLE IF NOT EXISTS sources(id TEXT PRIMARY KEY,publisher TEXT,region TEXT,body TEXT,pass INTEGER);
CREATE TABLE IF NOT EXISTS resources(url TEXT,source TEXT,format TEXT,PRIMARY KEY(url,source));
CREATE TABLE IF NOT EXISTS receipts(pass INTEGER,pos INTEGER,at TEXT,body TEXT,PRIMARY KEY(pass,pos));`)
const state=()=>db.prepare('SELECT pass,pos FROM cursor').get()
const put=db.prepare('INSERT OR REPLACE INTO sources VALUES(?,?,?,?,?)')
const clear=db.prepare('DELETE FROM resources WHERE source=?')
const resource=db.prepare('INSERT OR IGNORE INTO resources VALUES(?,?,?)')
const count=()=>db.prepare('SELECT count(*) AS datasets,(SELECT count(*) FROM resources) AS links FROM sources').get()
let last=db.prepare('SELECT at FROM receipts ORDER BY pass DESC,pos DESC LIMIT 1').get()?.at
let failures=0,halt=false
if(process.env.PORT)createServer((req,res)=>{
 if(req.url!='/health'){res.writeHead(404);return res.end()}
 const healthy=!!last&&Date.now()-Date.parse(last)<7200000&&failures<5
 res.writeHead(healthy?200:503,{'Content-Type':'application/json'})
 res.end(JSON.stringify({healthy,last,failures,...state(),...count()}))
}).listen(Number(process.env.PORT),'0.0.0.0')
async function ultron(pos){
 const page=await collect({start:pos,pages:1})
 if(!page.datasets.length&&pos<page.national)throw Error('empty batch')
 if(page.next!==null&&page.next<=pos)throw Error('no progress')
 return page
}
function jarvis(job,page){
 const mapping=new Map(page.areas.flatMap(a=>a.publishers.map(p=>[p.name,a.code])))
 const end=page.next===null,pass=job.pass+Number(end),pos=page.next??0
 const at=new Date().toISOString()
 db.exec('BEGIN IMMEDIATE')
 try{
 const cur=state()
 if(cur.pos!==job.pos||cur.pass!==job.pass)throw Error('cursor advanced elsewhere')
 let added=0
 const exists=db.prepare('SELECT 1 FROM sources WHERE id=?')
 for(const d of page.datasets){
 if(!exists.get(d.id))added++
 put.run(d.id,d.organization??null,mapping.get(d.organization)??null,JSON.stringify(d),job.pass)
 clear.run(d.id)
 for(const r of d.resources)resource.run(r.url,d.id,r.format||'')
 }
 const receipt={at,role:'JARVIS',collector:'ULTRON',...job,added,processed:page.datasets.length,next:{pass,pos},...count(),evidence:page.evidence}
 db.prepare('INSERT INTO receipts VALUES(?,?,?,?)').run(job.pass,job.pos,at,JSON.stringify(receipt))
 db.prepare('UPDATE cursor SET pass=?,pos=? WHERE id=1').run(pass,pos)
 db.exec('COMMIT');last=at;console.log(JSON.stringify(receipt))
 }catch(e){db.exec('ROLLBACK');throw e}
 const summary={at,areas:page.areas,evidence:page.evidence,national:page.national,observedByPublisher:db.prepare('SELECT region,count(*) AS records FROM sources GROUP BY region').all(),...count()}
 const path=resolve(dir,'catalogues.json'),tmp=path+'.'+process.pid
 writeFileSync(tmp,JSON.stringify(summary));renameSync(tmp,path)
 if((end||job.pos%5000===0||process.env.ATLAS_AGGREGATE==='1')&&existsSync(resolve(dir,'istat/overview/manifest.json'))){
  try{execFileSync(process.execPath,[fileURLToPath(new URL('./aggregate-italy.mjs',import.meta.url)),dir,'overview'],{timeout:180000,stdio:'inherit'})}
  catch{console.error('ISTAT aggregation incomplete; retained source records')}
 }
 return end
}
const limit=Number(process.env.ATLAS_BATCH_LIMIT||0)
const wait=new AbortController()
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{halt=true;wait.abort()})
let done=0
while(!halt){
 const job=state()
 let delay=30000
 try{
 console.log(JSON.stringify({role:'ULTRON',action:'start',...job}))
 const end=jarvis(job,await ultron(job.pos))
 failures=0;done++
 if(limit&&done>=limit)break
 if(end)delay=3600000
 }catch(e){
 failures++;console.error(JSON.stringify({action:'retry',...job,failures,error:e.message}))
 delay=Math.min(900000,15000*2**Math.min(6,failures))
 if(limit&&failures>=3){process.exitCode=1;break}
 }
 await sleep(delay,undefined,{signal:wait.signal}).catch(()=>{})
}
db.close()
if(process.env.PORT)process.exit(process.exitCode||0)
