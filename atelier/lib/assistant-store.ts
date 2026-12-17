// File des demandes confiées à l'assistant (aujourd'hui : l'analyse d'un brief
// PDF par scène). Une demande attend qu'un passage de Claude rende un résultat
// valide ; après trois résultats refusés elle est marquée en échec.
import {ZodError} from 'zod';
import {validateSceneAnalysis,type SceneAnalysis} from './brief-analysis.ts';
import {jobInputSchema,type AssistantJob} from './assistant.ts';
import type {RadarDatabase} from './radar/types.ts';

const parse=(v:any)=>typeof v==='string'?JSON.parse(v):v;
const shape=(row:Record<string,any>):AssistantJob=>({id:row.id,kind:row.kind,status:row.status,title:row.title,input:parse(row.input),error:row.error||'',attempts:Number(row.attempts),createdAt:row.created_at,updatedAt:row.updated_at});
const columns='id,kind,status,title,input,error,attempts,created_at,updated_at';

export async function listJobs(db:RadarDatabase,agencyId:string,limit=40){
  return (await db.query('SELECT '+columns+' FROM atelier_ai_jobs WHERE agency_id=$1 ORDER BY created_at DESC LIMIT $2',[agencyId,limit])).map(shape);
}
export async function getJob(db:RadarDatabase,agencyId:string,id:string){
  const [row]=await db.query('SELECT '+columns+' FROM atelier_ai_jobs WHERE agency_id=$1 AND id=$2',[agencyId,id]);
  return row?shape(row):null;
}
// Une seule demande en attente par brief : la redemander renvoie celle qui existe.
export async function requestBriefJob(db:RadarDatabase,agencyId:string,userId:string,title:string,rawInput:unknown){
  const input=jobInputSchema.parse(rawInput);
  const [existing]=await db.query("SELECT "+columns+" FROM atelier_ai_jobs WHERE agency_id=$1 AND kind='brief' AND status='pending' AND input->>'documentId'=$2",[agencyId,input.documentId]);
  if(existing)return shape(existing);
  const pending=await db.query("SELECT count(*)::int AS n FROM atelier_ai_jobs WHERE agency_id=$1 AND status='pending'",[agencyId]);
  if(Number(pending[0].n)>=20)throw new Error('Trop de demandes en attente');
  const now=new Date().toISOString(),id=crypto.randomUUID();
  await db.query("INSERT INTO atelier_ai_jobs(agency_id,id,kind,status,title,input,created_by,created_at,updated_at) VALUES($1,$2,'brief','pending',$3,$4::jsonb,$5,$6,$6)",[agencyId,id,title.slice(0,250),JSON.stringify(input),userId,now]);
  return (await getJob(db,agencyId,id))!;
}
// Résultat rendu par l'assistant. Refusé s'il ne couvre pas tout le PDF ou s'il est mal formé.
export async function completeBriefJob(db:RadarDatabase,agencyId:string,id:string,raw:unknown){
  const job=await getJob(db,agencyId,id);
  if(!job)return {id,ok:false,error:'Demande inconnue.'};
  if(job.status!=='pending')return {id,ok:false,error:'Demande déjà traitée.'};
  const now=new Date().toISOString();
  try{
    const analysis=validateSceneAnalysis(raw,job.input.pageCount);
    await db.query("UPDATE atelier_ai_jobs SET status='done',output=$1::jsonb,error='',updated_at=$2 WHERE agency_id=$3 AND id=$4 AND status='pending'",[JSON.stringify(analysis),now,agencyId,id]);
    return {id,ok:true,error:''};
  }catch(e){
    const error=(e instanceof ZodError?'Analyse mal formée : '+e.issues.slice(0,3).map(i=>(i.path.join('.')||'racine')+' — '+i.message).join(' ; '):e instanceof Error?e.message:'Analyse refusée.').slice(0,600);
    await db.query("UPDATE atelier_ai_jobs SET attempts=attempts+1,error=$1,status=CASE WHEN attempts+1>=3 THEN 'failed' ELSE status END,updated_at=$2 WHERE agency_id=$3 AND id=$4",[error,now,agencyId,id]);
    return {id,ok:false,error};
  }
}
export async function failJob(db:RadarDatabase,agencyId:string,id:string,error:string){
  const rows=await db.query("UPDATE atelier_ai_jobs SET status='failed',error=$1,updated_at=$2 WHERE agency_id=$3 AND id=$4 AND status='pending' RETURNING id",[error.slice(0,600),new Date().toISOString(),agencyId,id]);
  return {id,ok:rows.length>0,error:rows.length?'':'Demande inconnue ou déjà traitée.'};
}
export async function jobOutput(db:RadarDatabase,agencyId:string,id:string):Promise<SceneAnalysis|null>{
  const [row]=await db.query("SELECT output FROM atelier_ai_jobs WHERE agency_id=$1 AND id=$2 AND status='done'",[agencyId,id]);
  return row?parse(row.output) as SceneAnalysis:null;
}
// 'applied' : le résultat a rejoint le projet. 'cancelled' : la demande est retirée de la file.
export async function closeJob(db:RadarDatabase,agencyId:string,id:string,status:'applied'|'cancelled'){
  if(status==='cancelled')return (await db.query("DELETE FROM atelier_ai_jobs WHERE agency_id=$1 AND id=$2 AND status<>'applied' RETURNING id",[agencyId,id])).length>0;
  return (await db.query("UPDATE atelier_ai_jobs SET status='applied',output=NULL,updated_at=$1 WHERE agency_id=$2 AND id=$3 AND status='done' RETURNING id",[new Date().toISOString(),agencyId,id])).length>0;
}
