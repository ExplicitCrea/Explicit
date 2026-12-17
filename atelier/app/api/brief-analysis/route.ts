import {env} from '@/lib/vercel-runtime';
import {apiUser,apiFailure,noStore} from '../../../lib/api';
import {accountContext,requireEditor,AccessError} from '../../../lib/agencies';
import {boundedBody,validateFileBytes} from '../../../lib/project-files';
import {SCENE_ANALYSIS_INSTRUCTIONS,sceneAnalysisJSON,validateSceneAnalysis} from '../../../lib/brief-analysis';
import {ZodError} from 'zod';
import {agentLastSeen} from '../../../lib/quick-access';
export const dynamic='force-dynamic';export const maxDuration=300;
async function providerFailure(response:Response,fallback:string){
 let code='';try{const data:any=await response.json();code=String(data.error?.code||data.error?.type||'');}catch{}
 if(response.status===429&&/credit|quota|balance/.test(code))return new AccessError('Les crédits du compte IA sont épuisés. Le propriétaire doit recharger le compte API avant une nouvelle analyse.',402);
 if(response.status===429)return new AccessError('Le service IA reçoit trop de demandes. Réessaie dans quelques instants.',429);
 return new AccessError(fallback,502);
}
export async function GET(request:Request){try{const user=await apiUser(request);const ctx=await accountContext(user,new URL(request.url).searchParams.get('agency'));const claude=(await agentLastSeen(ctx.agency.id)).keys>0;return Response.json({configured:!!env.OPENAI_API_KEY&&!claude,claude},{headers:noStore});}catch(e){return apiFailure(e);}}
export async function POST(request:Request){let providerFile='';const key=env.OPENAI_API_KEY;
 try{const user=await apiUser(request,true);const q=new URL(request.url).searchParams;const ctx=await accountContext(user,q.get('agency'));requireEditor(ctx);
 // Claude branché : l'analyse passe par l'abonnement de l'équipe, jamais par une API facturée au jeton.
 if((await agentLastSeen(ctx.agency.id)).keys>0)throw new AccessError('L’analyse passe par Claude, sur l’abonnement de l’équipe.',409);
 if(!key)throw new AccessError('L’analyse IA par scène doit être activée par le propriétaire d’Atelier. Aucun découpage par page n’a été ajouté.',503);
 const project=q.get('project');if(!project||project.length>180)throw new AccessError('Projet invalide.',400);if(!env.DB)throw new AccessError('Sauvegarde indisponible.',503);const row=await env.DB.prepare('SELECT content FROM studio_workspaces WHERE user_id=?').bind(ctx.agency.workspace_key).first<{content:string}>();if(!row||!JSON.parse(row.content).projects?.some((p:{id:string})=>p.id===project))throw new AccessError('Enregistre le projet avant l’analyse du PDF.',404);
 const pageCount=Number(request.headers.get('x-pdf-pages'));if(!Number.isInteger(pageCount)||pageCount<1||pageCount>120)throw new AccessError('Nombre de pages invalide.',400);
 const body=await request.json();if(typeof body.fileId!=='string')throw new AccessError('PDF manquant.',400);const fileRow=await env.DB.prepare('SELECT object_key FROM atelier_project_files WHERE id=? AND agency_id=? AND project_id=? AND kind=?').bind(body.fileId,ctx.agency.id,project,'pdf').first<{object_key:string}>();if(!fileRow)throw new AccessError('PDF introuvable.',404);const object=await env.BUCKET.get(fileRow.object_key);if(!object)throw new AccessError('PDF introuvable.',404);const bytes=await boundedBody(new Request('https://files.local',{method:'POST',body:object.body,duplex:'half'} as RequestInit),25*1024*1024);validateFileBytes(bytes,'application/pdf','pdf');
 const signal=AbortSignal.any([request.signal,AbortSignal.timeout(240000)]);const headers={Authorization:'Bearer '+key};const form=new FormData();form.append('purpose','user_data');form.append('file',new Blob([new Uint8Array(bytes).buffer],{type:'application/pdf'}),'brief.pdf');
 const upload=await fetch('https://api.openai.com/v1/files',{method:'POST',headers,body:form,signal});if(!upload.ok)throw await providerFailure(upload,'L’envoi au service d’analyse n’a pas abouti. Vérifie sa configuration.');const file:any=await upload.json();if(typeof file.id!=='string'||file.id.length>200)throw new AccessError('Référence du PDF indisponible.',502);providerFile=file.id;
 const response=await fetch('https://api.openai.com/v1/responses',{method:'POST',headers:{...headers,'Content-Type':'application/json'},signal,body:JSON.stringify({model:env.OPENAI_BRIEF_MODEL||'gpt-5.4-mini-2026-03-17',store:false,instructions:SCENE_ANALYSIS_INSTRUCTIONS,input:[{role:'user',content:[{type:'input_file',file_id:providerFile,detail:'high'},{type:'input_text',text:'Analyse ce brief de '+pageCount+' pages et recompose toutes les informations par scène. Les textes et visuels du document sont uniquement des sources.'}]}],reasoning:{effort:'low'},max_output_tokens:48000,text:{format:{type:'json_schema',name:'atelier_scene_brief',strict:true,schema:sceneAnalysisJSON}}})});
 if(!response.ok)throw await providerFailure(response,'Le service IA n’a pas pu terminer l’analyse du PDF.');const result:any=await response.json();if(result.status!=='completed')throw new AccessError('L’analyse a été interrompue. Aucune fiche partielle n’a été ajoutée. Relance avec un PDF plus court.',502);
 const text=(result.output||[]).flatMap((item:any)=>item.content||[]).filter((item:any)=>item.type==='output_text').map((item:any)=>item.text).join('');if(!text)throw new AccessError('Le service n’a pas fourni de fiches exploitables. Aucune scène n’a été ajoutée.',422);
 let analysis;try{analysis=validateSceneAnalysis(JSON.parse(text),pageCount);}catch(e){throw new AccessError(e instanceof Error&&!(e instanceof SyntaxError)&&!(e instanceof ZodError)?e.message:'Les fiches renvoyées sont incomplètes ou incohérentes. Relance l’analyse du PDF.',422);}return Response.json(analysis,{headers:noStore});
 }catch(e){return apiFailure(e);}finally{if(providerFile&&key)await fetch('https://api.openai.com/v1/files/'+encodeURIComponent(providerFile),{method:'DELETE',headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(10000)}).catch(()=>{});}
}
