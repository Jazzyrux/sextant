// One immutable revision per successful save, in the same transaction as the
// mission read. No runner, network call or supplier action is reachable here.
import {DatabaseSync} from 'node:sqlite';
import {existsSync} from 'node:fs';
import {homedir} from 'node:os';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {check, validatePlanRequest, validatePlanSteps} from './atlas-compute.mjs';

export function plans(body,actor){
  const {action,missionId,version,steps}=validatePlanRequest(body);
  const file=resolve(process.env.ATLAS_DB_FILE||resolve(homedir(),'.atlas','ledger.sqlite'));
  const denied='Plan réservé au propriétaire de la mission.';
  check(actor?.role==='owner'&&typeof actor.id==='string'&&actor.id.trim()&&existsSync(file),denied,403);
  const db=new DatabaseSync(file);
  try{
    db.exec('PRAGMA busy_timeout=5000; BEGIN IMMEDIATE');
    check(db.prepare("SELECT 1 FROM sqlite_master WHERE name='atlas_docs' AND type='table'").get(),denied,403);
    const row=db.prepare("SELECT body FROM atlas_docs WHERE kind='mission' AND id=?").get(missionId);
    const mission=row&&JSON.parse(row.body);
    check(mission?.owner===actor.id,denied,403);
    db.exec('CREATE TABLE IF NOT EXISTS atlas_plans(mission TEXT NOT NULL,revision INTEGER NOT NULL,body TEXT NOT NULL,PRIMARY KEY(mission,revision))');
    const latest=db.prepare('SELECT body FROM atlas_plans WHERE mission=? ORDER BY revision DESC LIMIT 1').get(missionId);
    let plan=latest?JSON.parse(latest.body):{missionId,version:0,steps:[],updatedAt:null};
    if(action==='save'){
      check(!mission.proof,'Mission clôturée. Le plan est en lecture seule.',409);
      check(version===plan.version,'Conflit de versions. Consulte la version '+plan.version+' avant de publier.',409);
      plan={missionId,version:version+1,steps:validatePlanSteps(mission,steps),updatedAt:Date.now()};
      const encoded=JSON.stringify(plan);
      db.prepare('INSERT INTO atlas_plans VALUES (?,?,?)').run(missionId,plan.version,encoded);
      db.prepare('INSERT INTO atlas_events VALUES (?,?,?,?,?,?)').run('plan',missionId,actor.id,'save',plan.updatedAt,createHash('sha256').update(encoded).digest('hex'));
    }
    db.exec('COMMIT');
    return {plan};
  }finally{db.close()}
}
