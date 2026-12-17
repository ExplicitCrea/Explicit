// Données du cockpit Radar : le suivi, les cibles réduites à l'essentiel et
// les offres récentes notées par pertinence. Rien d'autre ne part au navigateur.
import catalogue from './catalogue.json' with {type:'json'};
import {loadRadarState,companyIds} from './store.ts';
import {pipelineLeads,pipelineTotals,signalGroups,signalScore,type Signal,type Target} from './pipeline.ts';
import type {RadarDatabase,RadarState} from './types.ts';

const parse=(v:any)=>typeof v==='string'?JSON.parse(v):v;
const fold=(s:unknown)=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
// Même indice d'adéquation que l'onglet Cibles (radar-ui/model.js, assess().fit) :
// métier, références publiées, secteur et langue. Un test vérifie qu'ils restent identiques.
export function catalogueFit(a:{kind?:string;capabilities?:string[];sectors?:string[];languages?:string[];clients?:unknown[]}){
  const text=fold([a.kind,...(a.capabilities||[])].join(' '));
  const spec=/3d|cgi|animation|motion|post.?production|montage|editing|vfx/.test(text),prod=/production|content|contenu|social|creative|creativ|design|brand/.test(text);
  const target=(a.sectors||[]).map(fold).some(s=>/gaming|tech|luxe|luxury|beaut|sport|entertain|creat|divert/.test(s));
  const language=(a.languages||[]).some(l=>/en|fr/i.test(l));
  return (spec?35:prod?25:10)+(a.clients?.length?35:0)+(target?15:5)+(language?15:0);
}
// Une cible à revérifier avant contact, ou qui dit ne pas sous-traiter, n'est jamais suggérée (fit 0).
export const targets:Target[]=(catalogue.agencies as any[]).map(a=>({id:String(a.id),name:String(a.name),place:[a.city,a.country].filter(Boolean).join(' · '),kind:String(a.kind||''),website:String(a.website||''),linkedin:String(a.linkedin||''),angle:String(a.opportunity?.offer||''),fit:a.reviewBeforeOutreach||a.outsourcingCounterSignal?0:catalogueFit(a),roles:(a.opportunity?.buyerRoles||[]).map(String).slice(0,4).join(' · '),question:String(a.opportunity?.qualificationQuestion||'')}));
export type LastRun={status:string;startedAt:string;finishedAt:string;added:number}|null;
export type Cockpit={state:RadarState;revision:number;targets:Target[];signals:Signal[];lastRun:LastRun};

// Résumé pour l'accueil : rien que quatre chiffres.
export type RadarSummary={due:number;late:number;hiring:number;open:number;value:number};
export async function radarSummary(db:RadarDatabase,agencyId:string):Promise<RadarSummary>{
  const snapshot=await cockpitSnapshot(db,agencyId);
  const totals=pipelineTotals(pipelineLeads(snapshot.state,snapshot.targets));
  return {due:totals.due,late:totals.late,hiring:signalGroups(snapshot.signals,snapshot.state).length,open:totals.open,value:totals.openValue};
}
export async function cockpitSnapshot(db:RadarDatabase,agencyId:string):Promise<Cockpit>{
  const since=new Date(Date.now()-45*86400000).toISOString();
  const [{state,revision},jobs,runs]=await Promise.all([
    loadRadarState(db,agencyId),
    db.query("SELECT id,company,title,data_json,first_seen FROM atelier_radar_jobs WHERE agency_id=$1 AND status='observed' AND first_seen>=$2 ORDER BY first_seen DESC LIMIT 300",[agencyId,since]),
    db.query('SELECT status,started_at,finished_at,report_json FROM atelier_radar_runs WHERE agency_id=$1 ORDER BY started_at DESC LIMIT 1',[agencyId]),
  ]);
  const signals:Signal[]=jobs.map(row=>{const job=parse(row.data_json);return {id:String(row.id),leadId:companyIds[job.sourceId]||'scan-'+job.sourceId,company:String(row.company),title:String(row.title),discipline:String(job.discipline||''),contract:String(job.contract||''),location:String(job.location||''),url:String(job.url||job.sourceUrl||''),firstSeen:String(row.first_seen),score:signalScore(job)};});
  const run=runs[0];
  return {state,revision,targets,signals,lastRun:run?{status:String(run.status),startedAt:String(run.started_at),finishedAt:String(run.finished_at||''),added:Number(parse(run.report_json)?.new??0)}:null};
}
