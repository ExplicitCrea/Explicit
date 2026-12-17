import {apiUser,jsonBody,apiFailure,noStore} from '../../../lib/api';
import {accountContext,requireEditor,AccessError} from '../../../lib/agencies';
import {loadWorkspace} from '../../../lib/storage';
import {createQuickKey,listQuickKeys,revokeQuickKey,agentLastSeen} from '../../../lib/quick-access';
import {radarDatabase} from '../../../lib/radar/service';
import {closeJob,jobOutput,listJobs,requestBriefJob} from '../../../lib/assistant-store';
export const dynamic='force-dynamic';

// État de l'assistant pour l'interface : est-il branché, quand est-il passé,
// quelles demandes attendent. Réservé aux membres connectés.
export async function GET(request:Request){
  try{
    const ctx=await accountContext(await apiUser(request),new URL(request.url).searchParams.get('agency'));
    const [seen,keys,jobs]=await Promise.all([agentLastSeen(ctx.agency.id),listQuickKeys(ctx,'agent'),listJobs(await radarDatabase(),ctx.agency.id)]);
    return Response.json({connected:seen.keys>0,lastSeen:seen.lastSeen,keys,jobs},{headers:noStore});
  }catch(e){return apiFailure(e);}
}
export async function POST(request:Request){
  try{
    const ctx=await accountContext(await apiUser(request,true),new URL(request.url).searchParams.get('agency'));
    requireEditor(ctx);
    const body=await jsonBody(request,4000),id=typeof body?.id==='string'&&/^[0-9a-f-]{36}$/.test(body.id)?body.id:'';
    if(body?.action==='key')return Response.json(await createQuickKey(ctx,String(body.label??''),'agent'),{headers:noStore});
    if(body?.action==='revoke'&&typeof body.hash==='string'&&/^[0-9a-f]{64}$/.test(body.hash)){await revokeQuickKey(ctx,body.hash);return Response.json({ok:true},{headers:noStore});}
    const db=await radarDatabase();
    if(body?.action==='request'){
      // Le brief doit exister dans l'espace enregistré : c'est lui qui donne le fichier et le nombre de pages.
      const {workspace}=await loadWorkspace(ctx.agency.workspace_key);
      const project=workspace.projects.find(p=>p.id===body.projectId),document=project?.briefs.find(d=>d.id===body.documentId);
      if(!project||!document)throw new AccessError('Enregistre le brief avant de le confier à Claude.',404);
      try{return Response.json({job:await requestBriefJob(db,ctx.agency.id,ctx.userId,project.title+' · '+document.name,{projectId:project.id,documentId:document.id,fileId:document.fileId,name:document.name,pageCount:document.pageCount})},{headers:noStore});}
      catch(e){if(e instanceof Error&&e.message==='Trop de demandes en attente')throw new AccessError('20 demandes attendent déjà Claude. Laisse-le passer avant d’en ajouter.',409);throw e;}
    }
    if(body?.action==='output'&&id){const analysis=await jobOutput(db,ctx.agency.id,id);if(!analysis)throw new AccessError('Analyse indisponible.',404);return Response.json({analysis},{headers:noStore});}
    if((body?.action==='applied'||body?.action==='cancelled')&&id)return Response.json({ok:await closeJob(db,ctx.agency.id,id,body.action)},{headers:noStore});
    throw new AccessError('Action inconnue.',400);
  }catch(e){return apiFailure(e);}
}
