import {ZodError} from 'zod';
import {env} from '@/lib/vercel-runtime';
import {apiFailure,jsonBody,noStore} from '../../../lib/api';
import {AccessError} from '../../../lib/agencies';
import {resolveAgentKey} from '../../../lib/quick-access';
import {radarDatabase,syncLegacyRadar} from '../../../lib/radar/service';
import {cockpitSnapshot} from '../../../lib/radar/cockpit';
import {saveRadarState,runRadarScan} from '../../../lib/radar/store';
import {agentBrief,agentResultSchema,applyAgentRadar} from '../../../lib/assistant';
import {completeBriefJob,failJob,getJob,listJobs} from '../../../lib/assistant-store';
export const dynamic='force-dynamic';
export const maxDuration=120;

// Porte de l'assistant. Aucune session : une clé dédiée (atg_…) dans l'en-tête
// X-Atelier-Key, comme l'extension Chrome. Elle lit le dossier du jour et rend des résultats ; elle ne
// touche ni aux projets, ni aux factures, ni aux accès.
async function agent(request:Request){
  const access=await resolveAgentKey((request.headers.get('x-atelier-key')||'').trim());
  if(!access)throw new AccessError('Clé invalide, révoquée ou sans droit de modification. Crée une clé Claude dans Atelier.',401);
  return access;
}
export async function GET(request:Request){
  try{
    const access=await agent(request),db=await radarDatabase(),file=new URL(request.url).searchParams.get('file');
    if(file){
      // PDF d'une demande d'analyse en attente, et rien d'autre.
      const job=/^[0-9a-f-]{36}$/.test(file)?await getJob(db,access.agency_id,file):null;
      if(!job||job.status!=='pending'||!env.DB)throw new AccessError('Demande introuvable.',404);
      const row=await env.DB.prepare('SELECT object_key FROM atelier_project_files WHERE id=? AND agency_id=? AND project_id=? AND kind=?').bind(job.input.fileId,access.agency_id,job.input.projectId,'pdf').first<{object_key:string}>();
      const object=row&&await env.BUCKET.get(row.object_key);
      if(!object)throw new AccessError('PDF introuvable.',404);
      return new Response(object.body as BodyInit,{headers:{...noStore,'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="brief.pdf"'}});
    }
    const [snapshot,jobs]=await Promise.all([cockpitSnapshot(db,access.agency_id),listJobs(db,access.agency_id)]);
    return Response.json(agentBrief({agency:access.name,state:snapshot.state,targets:snapshot.targets,signals:snapshot.signals,lastScan:snapshot.lastRun?.startedAt??'',jobs}),{headers:noStore});
  }catch(e){return apiFailure(e);}
}
export async function POST(request:Request){
  try{
    const access=await agent(request);
    let result;
    try{result=agentResultSchema.parse(await jsonBody(request,3500000));}
    catch(e){if(e instanceof ZodError)throw new AccessError('Résultat refusé : '+e.issues.slice(0,4).map(i=>(i.path.join('.')||'racine')+' — '+i.message).join(' ; '),400);throw e;}
    const db=await radarDatabase();
    let radar=null;
    if(result.leads.length||result.followSignals.length||result.dismissSignals.length){
      // Sauvegarde optimiste : si un membre modifie le suivi au même moment, on relit et on réapplique.
      for(let attempt=0;attempt<4&&!radar;attempt++){
        const snapshot=await cockpitSnapshot(db,access.agency_id);
        const applied=applyAgentRadar(snapshot.state,result,snapshot.targets,snapshot.signals);
        if(applied.state===snapshot.state||await saveRadarState(db,access.agency_id,applied.state,snapshot.revision))radar=applied.report;
      }
      if(!radar)throw new AccessError('Le suivi Radar est très sollicité. Renvoie le résultat dans un instant.',409);
    }
    const jobs=[];
    for(const job of result.jobs)jobs.push(job.error&&job.analysis===undefined?await failJob(db,access.agency_id,job.id,job.error):await completeBriefJob(db,access.agency_id,job.id,job.analysis));
    let scan=null;
    if(result.scan){await syncLegacyRadar(db,{id:access.agency_id,name:access.name,workspace_key:access.workspace_key,owner_id:access.owner_id,role:'editor'});scan=await runRadarScan(db,access.agency_id,'assistant');}
    return Response.json({ok:true,radar,jobs,scan},{headers:noStore});
  }catch(e){return apiFailure(e);}
}
