import {createHash} from 'node:crypto';
import {readJsonBody} from '../http/body.mjs';
import {sendJson} from '../http/respond.mjs';
import {executeMandate} from '../services/mandates.mjs';
import {produceCell} from '../services/produce.mjs';

export async function mandateController(req,res,next){
  if(req.url.split('?')[0]!=='/api/starnet/mandate')return next();
  if(req.method!=='POST')return sendJson(res,405,{error:'POST attendu.'});
  const token=/^Bearer (\S+)$/i.exec(req.headers.authorization||'')?.[1];
  let identity;
  try{
    if(token)identity=JSON.parse(process.env.ATLAS_IDENTITIES||'{}')[createHash('sha256').update(token).digest('hex')];
  }catch{return sendJson(res,503,{error:'Identités indisponibles.'});}
  if(!identity?.id||identity.role!=='owner')return sendJson(res,403,{error:'Mandant authentifié requis.'});
  let body;
  try{body=await readJsonBody(req,{maxBytes:16384});}
  catch{return sendJson(res,400,{error:'Corps illisible.'});}
  try{
    const {readMission}=await import('../../../../scripts/atlas-store.mjs');
    const receipt=await executeMandate(identity.id,body,{readMission,produceCell});
    return sendJson(res,200,receipt);
  }catch(error){
    if([400,403,404,409,502,503].includes(error.status))return sendJson(res,error.status,{error:error.message});
    return sendJson(res,503,{error:'Exécution non confirmée. Vérifier le journal avant toute nouvelle demande.'});
  }
}
