// L'assistant : ce qu'Atelier confie à Claude, et ce qu'il accepte en retour.
// Atelier n'appelle aucune IA et ne paie aucun jeton : c'est Claude, sur
// l'abonnement de l'équipe, qui vient lire ce dossier avec une clé dédiée,
// fait le travail, puis rend ses résultats. Tout ce qui revient est validé ici.
import {z} from 'zod';
import {today} from './studio.ts';
import {dismissGroup,followGroup,followUps,pipelineLeads,signalGroups,updateLead,type Lead,type Signal,type Target} from './radar/pipeline.ts';
import type {RadarState,TrackingEntry} from './radar/types.ts';
import {SCENE_ANALYSIS_INSTRUCTIONS,sceneAnalysisJSON} from './brief-analysis.ts';

export type AssistantJob={id:string;kind:'brief';status:'pending'|'done'|'applied'|'failed';title:string;input:{projectId:string;documentId:string;fileId:string;name:string;pageCount:number};error:string;attempts:number;createdAt:string;updatedAt:string};
export const jobInputSchema=z.object({projectId:z.string().min(1).max(180),documentId:z.string().uuid(),fileId:z.string().uuid(),name:z.string().max(250),pageCount:z.number().int().min(1).max(120)});

// Bornes d'un passage : assez pour avancer, assez peu pour rester sobre.
export const limits={research:5,followUps:6,signals:8,jobs:3};
const clip=(text:string|undefined,max:number)=>{const t=(text??'').trim();return t.length>max?t.slice(0,max-1)+'…':t;};

export type AgentBrief=ReturnType<typeof agentBrief>;
export function agentBrief(input:{agency:string;state:RadarState;targets:Target[];signals:Signal[];lastScan:string;jobs:AssistantJob[];from?:string}){
  const from=input.from??today();
  const leads=pipelineLeads(input.state,input.targets);
  const groups=signalGroups(input.signals,input.state,from);
  const offers=(leadId:string)=>input.signals.filter(s=>s.leadId===leadId).slice(0,3).map(s=>({title:s.title,contract:s.contract,url:s.url}));
  const card=(l:Lead)=>({id:l.id,name:l.name,status:l.status,place:l.place,kind:l.kind,website:l.website,linkedin:l.linkedin,angle:l.angle,roles:l.roles,question:l.question,contact:l.entry.contact??'',notes:clip(l.entry.notes,600)});
  const research=leads.filter(l=>(l.status==='À contacter'||l.status==='À qualifier')&&!l.entry.researched).sort((a,b)=>Number(b.status==='À contacter')-Number(a.status==='À contacter')).slice(0,limits.research).map(l=>({...card(l),offers:offers(l.id)}));
  const due=followUps(leads,from).filter(f=>f.days!==null&&!f.lead.entry.draft&&f.lead.status!=='À qualifier').slice(0,limits.followUps).map(f=>({...card(f.lead),nextAction:f.lead.entry.nextAction??'',nextDate:f.lead.entry.nextDate??'',brief:f.lead.entry.brief??''}));
  const pending=input.jobs.filter(j=>j.status==='pending').slice(0,limits.jobs);
  const scanAge=input.lastScan?(Date.parse(from+'T12:00:00Z')-Date.parse(input.lastScan))/3600000:Infinity;
  return {
    agency:input.agency,today:from,
    studio:'Studio de création : 3D, montage, motion design, SFX et post-production, pour des agences et des marques.',
    scan:{last:input.lastScan,due:!(scanAge<20)},
    research,followUps:due,
    // Un signal par studio qui recrute : son id vaut pour toutes ses offres.
    signals:groups.slice(0,limits.signals).map(g=>({id:g.signals[0].id,company:g.company,known:leads.some(l=>l.id===g.leadId),count:g.signals.length,offers:g.signals.slice(0,4).map(s=>({title:s.title,discipline:s.discipline,contract:s.contract,location:s.location,url:s.url,firstSeen:s.firstSeen.slice(0,10)}))})),
    jobs:pending.map(j=>({id:j.id,kind:j.kind,title:j.title,pages:j.input.pageCount,attempts:j.attempts,lastError:j.error})),
    // Règles et format de l'analyse d'un brief : les mêmes que ceux qu'Atelier valide au retour.
    ...(pending.length?{briefRules:SCENE_ANALYSIS_INSTRUCTIONS,briefFormat:sceneAnalysisJSON}:{}),
    empty:!research.length&&!due.length&&!groups.length&&!pending.length&&scanAge<20,
  };
}

const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const key=z.string().min(1).max(180).regex(/^[\w.-]+$/);
export const agentResultSchema=z.object({
  // Recherche ou message préparé pour une piste déjà dans le pipeline.
  leads:z.array(z.object({id:key,brief:z.string().trim().max(1200).optional(),fit:z.number().int().min(0).max(100).optional(),contact:z.string().trim().max(400).optional(),draft:z.string().trim().max(3000).optional(),nextAction:z.string().trim().max(280).optional(),nextDate:day.optional()})).max(40).default([]),
  // Tri des offres : à regarder (entre dans « À qualifier ») ou sans intérêt.
  followSignals:z.array(z.object({id:key,why:z.string().trim().max(600).default('')})).max(40).default([]),
  dismissSignals:z.array(key).max(200).default([]),
  jobs:z.array(z.object({id:z.string().uuid(),analysis:z.unknown().optional(),error:z.string().trim().max(600).optional()})).max(10).default([]),
  scan:z.boolean().default(false),
}).strict();
export type AgentResult=z.infer<typeof agentResultSchema>;

// Applique la partie Radar d'un résultat. L'assistant complète, il ne décide
// pas : il ne change jamais l'étape d'une piste engagée, n'écrase ni le contact
// ni la prochaine action déjà saisis, et n'ajoute que des pistes « À qualifier ».
export function applyAgentRadar(state:RadarState,result:Pick<AgentResult,'leads'|'followSignals'|'dismissSignals'>,targets:Target[],signals:Signal[],now=new Date().toISOString()){
  const report={researched:0,drafts:0,followed:0,dismissed:0,skipped:[] as string[]};
  let next=state;
  const known=new Set(pipelineLeads(state,targets).map(l=>l.id));
  for(const item of result.leads){
    if(!known.has(item.id)){report.skipped.push(item.id);continue;}
    next=updateLead(next,item.id,entry=>{
      const out:TrackingEntry={...entry};
      if(item.brief){out.brief=item.brief;out.researched=now;report.researched++;}
      if(item.fit!==undefined)out.fit=item.fit;
      if(item.draft){out.draft=item.draft;report.drafts++;}
      if(item.contact&&!entry.contact)out.contact=item.contact;
      if(item.nextAction&&!entry.nextAction&&!entry.nextDate){out.nextAction=item.nextAction;out.nextDate=item.nextDate??'';}
      return out;
    });
  }
  // Tri des signaux : la décision vaut pour le studio entier, comme dans le cockpit.
  const from=now.slice(0,10);
  const groupOf=(id:string)=>signalGroups(signals,next,from).find(g=>g.signals.some(s=>s.id===id));
  for(const item of result.followSignals){
    const group=groupOf(item.id);
    if(!group){report.skipped.push(item.id);continue;}
    next=followGroup(next,group,from,'À qualifier',item.why);report.followed++;
  }
  for(const id of result.dismissSignals){
    const group=groupOf(id);
    if(group){next=dismissGroup(next,group);report.dismissed++;}
    else if(signals.some(s=>s.id===id)&&!next.dismissed[id]){next={...next,dismissed:{...next.dismissed,[id]:1 as const}};report.dismissed++;}
  }
  return {state:next,report};
}
