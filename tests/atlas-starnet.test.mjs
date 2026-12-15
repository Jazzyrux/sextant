import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,copyFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

test('Mandats : concurrence, rejeu, preuve, refus et intégrité hors ligne',async t=>{
  const root=mkdtempSync(join(tmpdir(),'atlas-mandate-'));
  const dir=join(root,'services/starnet/api/services');
  const out=join(root,'.gev/starnet/city-runs');
  const env={ATLAS_STARNET_EXECUTION:process.env.ATLAS_STARNET_EXECUTION,ATLAS_DB_FILE:process.env.ATLAS_DB_FILE};
  t.after(()=>{
    rmSync(root,{recursive:true,force:true});
    for(const [k,v] of Object.entries(env))if(v==null)delete process.env[k];else process.env[k]=v;
  });
  mkdirSync(dir,{recursive:true});mkdirSync(out,{recursive:true});
  copyFileSync(new URL('../services/starnet/api/services/mandates.mjs',import.meta.url),join(dir,'mandates.mjs'));
  const {readReceipt,executeMandate}=await import(pathToFileURL(join(dir,'mandates.mjs')).href);
  process.env.ATLAS_DB_FILE=join(root,'atlas.sqlite');
  process.env.ATLAS_STARNET_EXECUTION='0';
  const body={missionId:'m',taskId:'t',agentId:'a',confirm:true};
  const task={id:'t',goal:'Fiche',stop:'Données absentes',date:'2099-03-22',state:'À faire'};
  const mission={owner:'o',tasks:[task],budget:120,items:[{cost:120}],due:task.date};
  let calls=0;
  const deps={readMission:()=>mission,produceCell:async({agentId},job)=>{
    calls++;
    writeFileSync(join(out,'result.md'),'exemple');
    return {deliverable:{...job,agentId,runId:'run1',file:'.gev/starnet/city-runs/result.md',sha256:createHash('sha256').update('exemple').digest('hex')}};
  }};
  const run=(b=body)=>executeMandate('o',b,deps);
  await assert.rejects(run(),{status:503});
  process.env.ATLAS_STARNET_EXECUTION='1';
  await assert.rejects(executeMandate('autre',body,deps),{status:403});
  await assert.rejects(run({...body,confirm:false}),{status:409});
  mission.budget=119;await assert.rejects(run(),{status:409});mission.budget=120;
  task.date='2000-01-01';await assert.rejects(run(),{status:409});task.date=mission.due;
  const both=await Promise.allSettled([run(),run()]);
  assert.deepEqual(both.map(r=>r.status),['fulfilled','rejected']);
  assert.equal((await run()).runId,'run1');
  await assert.rejects(run({...body,agentId:'a2'}),{status:409});
  writeFileSync(join(out,'result.md'),'modifié');
  assert.equal(readReceipt('o','m','t'),null);
  await assert.rejects(run(),{status:409});
  assert.equal(calls,1);
});

test('Même agent, deux tickets : chaque fiche reste liée à sa propre exécution',async t=>{
  const root=mkdtempSync(join(tmpdir(),'atlas-ticket-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const repo=join(root,'services/starnet/api/repositories');
  const dir=join(root,'.gev/starnet/city-runs');
  mkdirSync(repo,{recursive:true});mkdirSync(dir,{recursive:true});
  writeFileSync(join(repo,'../config.mjs'),'export const ROOT='+JSON.stringify(root)+',PRODUCE_TIMEOUT_MS=1;');
  copyFileSync(new URL('../services/starnet/api/repositories/production.mjs',import.meta.url),join(repo,'production.mjs'));
  const {receiptForRun}=await import(pathToFileURL(join(repo,'production.mjs')).href);
  const job={taskId:'t',missionId:'m'};
  const ticket='00000000-0000-4000-8000-00000000000';
  for(const id of [1,2]){
    const data='fiche-'+id;
    const entry={...job,ticket:ticket+id,runId:'run'+id,agentId:'agent',file:'.gev/starnet/city-runs/'+id+'.md',sha256:createHash('sha256').update(data).digest('hex')};
    writeFileSync(join(root,entry.file),data);
    writeFileSync(join(dir,entry.ticket+'.receipt.json'),JSON.stringify(entry));
  }
  assert.equal(receiptForRun(ticket+1,'agent',job).runId,'run1');
  assert.equal(receiptForRun(ticket+2,'agent',job).runId,'run2');
  assert.equal(receiptForRun(ticket+2,'agent',{...job,taskId:'unrelated'}),null);
  assert.equal(receiptForRun(ticket+1,'other',job),null);
  assert.equal(receiptForRun(ticket+3,'agent',job),null);
});
