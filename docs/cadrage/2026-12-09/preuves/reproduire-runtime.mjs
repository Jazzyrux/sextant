#!/usr/bin/env node
/** Diagnostic local ATLAS, sans appel payant ni modification des données métier.
 * Usage: node runtime_audit_repro.mjs /chemin/vers/sextant
 * Code 1 = défauts encore reproduits ; code 0 = ces symptômes ne sont plus présents.
 */
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawn} from 'node:child_process';
import net from 'node:net';
const root=path.resolve(process.argv[2]||process.cwd());
const moduleAt=async p=>import(pathToFileURL(path.join(root,p)).href);
const {openRuntimeDb}=await moduleAt('services/starnet/runtime/db.mjs');
const {Runtime}=await moduleAt('services/starnet/runtime/scheduler.mjs');
const {runCommand}=await moduleAt('services/starnet/runtime/harness.mjs');
const results=[];
const store=()=>{
 const s=openRuntimeDb({file:':memory:'});
 s.upsertHarness({id:'audit',config:{command:process.execPath,args:['-e','process.exit(7)']}});
 s.upsertTeam({id:'audit',harnessId:'audit'});
 return s;
};
{
 const s=store();
 try {
  const job=s.enqueue({teamId:'audit',runAt:0});
  await new Runtime({store:s,root,logger:{log(){},error(){}}}).start({once:true});
  const r=s.runs(1)[0];
  results.push({id:'RT-01',case:'nonzero-exit',jobStatus:s.job(job).status,runStatus:r.status,exitCode:r.exit_code,defect:s.job(job).status==='done'});
 }finally{s.close();}
}
{
 try {
  const r=await runCommand({harness:{config:{command:process.execPath,args:['-e','setInterval(()=>{},1000)'],timeoutMs:1000}},job:{},run:{},root});
  results.push({id:'RT-02',case:'timeout',resolved:true,exitCode:r.exitCode,elapsedMs:r.ms,defect:true});
 }catch(e){results.push({id:'RT-02',case:'timeout',resolved:false,timedOut:e.timedOut??null,defect:false});}
}
{
 const s=store();
 try {
  const job=s.enqueue({teamId:'audit',runAt:0,maxAttempts:2});
  const now=Date.now();
  const first=s.claim({owner:'first',now,leaseMs:120000})[0];
  s.recoverExpired(now+120001);
  const second=s.claim({owner:'second',now:now+120002,leaseMs:120000})[0];
  let refused=false;
  try{s.finish({jobId:job,runId:first.runId,ok:true});}catch{refused=true;}
  const secondRun=s.runs(10).find(r=>r.id===second?.runId);
  results.push({id:'RT-03',case:'stale-worker-finish',secondClaimedSameJob:second?.id===first.id,jobAfterStaleFinish:s.job(job).status,secondRunStatus:secondRun?.status,refused,defect:!refused&&s.job(job).status==='done'&&secondRun?.status==='running'});
 }finally{s.close();}
}
{
 const reserve=net.createServer();
 await new Promise(r=>reserve.listen(0,'127.0.0.1',r));
 const port=reserve.address().port;
 await new Promise(r=>reserve.close(r));
 const child=spawn(process.execPath,['services/starnet/server.mjs'],{cwd:root,env:{PATH:process.env.PATH,GEV_STARNET_HOST:'127.0.0.1',GEV_STARNET_PORT:String(port),STARNET_BOOT_PROVIDERS:'0'},stdio:['ignore','pipe','pipe']});
 try {
  await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(new Error('Local API startup timeout')),5000);
   child.stdout.on('data',b=>{if(String(b).includes('écoute')){clearTimeout(timer);resolve();}});
   child.on('error',reject);
  });
  const r=await fetch(`http://127.0.0.1:${port}/api/starnet/city/rate`,{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
  const body=await r.json();
  results.push({id:'RT-04',case:'owner-rating-route',status:r.status,error:body.error,defect:r.status===405});
 }finally{
  child.kill();
  await new Promise(resolve=>child.exitCode!==null?resolve():child.once('exit',resolve));
 }
}
console.log(JSON.stringify({auditedSha:'a2e47abd984a15f0dc46bf48549992433dce1eb5',node:process.version,results},null,2));
process.exitCode=results.some(r=>r.defect)?1:0;
