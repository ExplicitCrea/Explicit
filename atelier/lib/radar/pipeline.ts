// Pipeline commercial du Radar : quelles pistes suivre, quoi faire aujourd'hui,
// quelles offres méritent un coup d'œil. Fonctions pures, partagées par le
// cockpit, l'accueil et l'assistant.
import { daysUntil, today } from '../studio.ts';
import { addWorkdays } from '../planning.ts';
import type { RadarState, TrackingEntry } from './types.ts';

export const stages=['À qualifier','À contacter','Contacté','En discussion','Gagné'] as const;
export type LeadStatus=NonNullable<TrackingEntry['status']>;
export const openStages:LeadStatus[]=['À contacter','Contacté','En discussion'];
// Cible connue du Radar (catalogue) réduite à ce que le cockpit affiche.
// fit : indice d'adéquation du catalogue (0 à 100). roles et question : qui viser, et par quelle question ouvrir.
export type Target={id:string;name:string;place:string;kind:string;website:string;linkedin:string;angle:string;fit:number;roles:string;question:string};
export type Lead=Target&{custom:boolean;entry:TrackingEntry;status:LeadStatus};
export type Signal={id:string;leadId:string;company:string;title:string;discipline:string;contract:string;location:string;url:string;firstSeen:string;score:number};

// Les pistes engagées : celles qui ont un statut dans le suivi, plus les pistes ajoutées à la main.
export function pipelineLeads(state:RadarState,targets:Target[]):Lead[]{
  const known=new Map(targets.map(t=>[t.id,t]));
  const out:Lead[]=[];
  for(const id of new Set([...Object.keys(state.tracking),...Object.keys(state.leads)])){
    const entry=state.tracking[id]??{},custom=state.leads[id],target=known.get(id);
    if(!entry.status&&!custom)continue;
    if(!custom&&!target)continue;
    out.push({id,name:custom?.name??target!.name,place:custom?.place||target?.place||'',kind:custom?.kind||target?.kind||'',website:custom?.website||target?.website||'',linkedin:target?.linkedin??'',angle:target?.angle??'',fit:target?.fit??0,roles:target?.roles??'',question:target?.question??'',custom:!target,entry,status:entry.status??'À qualifier'});
  }
  return out.sort((a,b)=>(a.entry.nextDate||'9999').localeCompare(b.entry.nextDate||'9999')||(b.entry.fit??-1)-(a.entry.fit??-1)||a.name.localeCompare(b.name,'fr'));
}

export type FollowUp={lead:Lead;days:number|null;late:boolean};
// À faire : actions arrivées à échéance, puis pistes ouvertes sans prochaine action.
export function followUps(leads:Lead[],from=today()):FollowUp[]{
  const active=leads.filter(l=>openStages.includes(l.status)||l.status==='À qualifier');
  const due=active.filter(l=>l.entry.nextDate&&daysUntil(l.entry.nextDate,from)<=0).map(lead=>({lead,days:daysUntil(lead.entry.nextDate!,from),late:daysUntil(lead.entry.nextDate!,from)<0}));
  const idle=active.filter(l=>!l.entry.nextDate&&openStages.includes(l.status)).map(lead=>({lead,days:null,late:false}));
  return [...due.sort((a,b)=>a.days!-b.days!),...idle];
}

export function pipelineTotals(leads:Lead[],from=today()){
  const sum=(list:Lead[])=>list.reduce((n,l)=>n+(l.entry.value??0),0);
  const open=leads.filter(l=>openStages.includes(l.status)),won=leads.filter(l=>l.status==='Gagné');
  const todo=followUps(leads,from);
  return {due:todo.filter(f=>f.days!==null).length,late:todo.filter(f=>f.late).length,idle:todo.filter(f=>f.days===null).length,talking:leads.filter(l=>l.status==='En discussion').length,open:open.length,openValue:sum(open),won:won.length,wonValue:sum(won)};
}

// Prochaine action proposée quand une piste change d'étape et n'en a pas encore.
const defaults:Partial<Record<LeadStatus,{action:string;days:number}>>={'À qualifier':{action:'Qualifier la piste',days:2},'À contacter':{action:'Premier contact',days:1},'Contacté':{action:'Relancer',days:5},'En discussion':{action:'Envoyer la proposition',days:3}};
export function withStatus(entry:TrackingEntry,status:LeadStatus,from=today()):TrackingEntry{
  const next:TrackingEntry={...entry,status,updated:new Date().toISOString()};
  const rule=defaults[status];
  if(!rule){next.nextAction='';next.nextDate='';return next;}
  // Avancer d'une étape, c'est avoir fait l'action en cours : celle de la nouvelle étape la remplace.
  // Dans les autres cas (retour en arrière, première mise en suivi), une action saisie à la main est gardée.
  const order:readonly string[]=stages;
  const before=order.indexOf(entry.status??''),after=order.indexOf(status);
  const forward=before>=0&&after>before;
  const automatic=!entry.nextAction||Object.values(defaults).some(d=>d!.action===entry.nextAction);
  if(forward||automatic){next.nextAction=rule.action;next.nextDate=addWorkdays(from,rule.days);}
  else if(!entry.nextDate)next.nextDate=addWorkdays(from,rule.days);
  return next;
}
export function updateLead(state:RadarState,id:string,fn:(entry:TrackingEntry)=>TrackingEntry):RadarState{
  return {...state,tracking:{...state.tracking,[id]:{...fn(state.tracking[id]??{}),updated:new Date().toISOString()}}};
}

// Offres utiles : récentes, pas encore traitées, d'un studio non exclu. Le
// freelance et les viviers de talents passent devant les postes salariés.
const services=new Set(['3D','Motion','Montage','Animation']);
export function signalScore(job:{contract?:string;discipline?:string}){
  const contract=job.contract==='Freelance'||job.contract==='Roster'?3:job.contract==='Contract à qualifier'?2:job.contract==='CDD'?1:0;
  return contract*2+(services.has(job.discipline??'')?1:0);
}
// Seuil d'utilité : mission freelance ou vivier de talents, ou contrat à
// qualifier dans un métier du studio. Les postes salariés restent dans l'onglet Offres.
export const usefulScore=5;
export function usefulSignals(signals:Signal[],state:RadarState,from=today(),days=30,minScore=usefulScore){
  return signals.filter(s=>s.score>=minScore&&!state.dismissed[s.id]&&state.tracking[s.leadId]?.status!=='À exclure'&&daysUntil(from,s.firstSeen.slice(0,10))<=days).sort((a,b)=>b.score-a.score||b.firstSeen.localeCompare(a.firstSeen));
}
// La décision se prend par studio, pas par annonce : un studio qui publie six
// missions est un seul signal. La meilleure offre vient en premier.
export type SignalGroup={leadId:string;company:string;signals:Signal[]};
export function signalGroups(signals:Signal[],state:RadarState,from=today()):SignalGroup[]{
  const groups=new Map<string,SignalGroup>();
  for(const s of usefulSignals(signals,state,from)){
    const group=groups.get(s.leadId);
    if(group)group.signals.push(s);else groups.set(s.leadId,{leadId:s.leadId,company:s.company,signals:[s]});
  }
  return [...groups.values()].sort((a,b)=>b.signals[0].score-a.signals[0].score||b.signals.length-a.signals.length||a.company.localeCompare(b.company,'fr'));
}
// Suivre un studio qui recrute : ses offres servent de motif. L'équipe le fait
// entrer dans « À contacter » ; l'assistant ne peut que le proposer dans « À qualifier »,
// et ne touche pas à une piste déjà engagée.
export function followGroup(state:RadarState,group:SignalGroup,from=today(),stage:'À contacter'|'À qualifier'='À contacter',why=''):RadarState{
  const [top]=group.signals;
  const known=state.tracking[group.leadId]??{};
  const engaged=!!known.status&&(stage==='À qualifier'||known.status!=='À qualifier');
  const entry:TrackingEntry=engaged?known:stage==='À qualifier'?withStatus(known,stage,from):{...withStatus(known,stage,from),nextAction:('Proposer un renfort : '+top.title).slice(0,280)};
  const note=[...group.signals.slice(0,5).map(s=>'Offre du '+s.firstSeen.slice(0,10)+' : '+s.title+' ('+s.contract+') '+s.url),why].filter(Boolean).join('\n');
  const next=updateLead(state,group.leadId,()=>({...entry,notes:[entry.notes,note].filter(Boolean).join('\n').slice(0,20000)}));
  const leads=group.leadId.startsWith('scan-')&&!next.leads[group.leadId]?{...next.leads,[group.leadId]:{name:group.company,website:'',place:top.location,kind:'Studio repéré par le scanner',created:from}}:next.leads;
  return dismissGroup({...next,leads},group);
}
export function dismissGroup(state:RadarState,group:SignalGroup):RadarState{
  const dismissed={...state.dismissed};
  for(const s of group.signals)dismissed[s.id]=1;
  return {...state,dismissed};
}
export const followSignal=(state:RadarState,signal:Signal,from=today())=>followGroup(state,{leadId:signal.leadId,company:signal.company,signals:[signal]},from);
export const dismissSignal=(state:RadarState,id:string):RadarState=>({...state,dismissed:{...state.dismissed,[id]:1 as const}});
// Cibles à proposer quand le pipeline se vide : meilleure adéquation d'abord,
// marché français en premier. Les studios déjà affichés comme recruteurs sont laissés à leur liste.
export function suggestTargets(targets:Target[],state:RadarState,groups:SignalGroup[],limit=3):Target[]{
  const hiring=new Set(groups.map(g=>g.leadId));
  const home=(t:Target)=>Number(/France/.test(t.place));
  return targets.filter(t=>t.fit>0&&!state.tracking[t.id]?.status&&!hiring.has(t.id)).sort((a,b)=>b.fit-a.fit||home(b)-home(a)||a.name.localeCompare(b.name,'fr')).slice(0,limit);
}

// Fusion à trois voies, comme dans l'interface historique du Radar : deux
// personnes peuvent modifier des pistes différentes sans s'écraser.
const isObject=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
export function mergeStates<T>(base:T,local:T,remote:T):{state:T;conflicts:string[]}{
  const conflicts:string[]=[];
  function merge(b:unknown,l:unknown,r:unknown,path:string):unknown{
    if(same(l,b))return r;
    if(same(r,b)||same(l,r))return l;
    if(isObject(l)&&isObject(r)&&(isObject(b)||b===undefined)){
      const out:Record<string,unknown>={};
      for(const key of new Set([...Object.keys(b??{}),...Object.keys(l),...Object.keys(r)])){
        if(key==='__proto__'||key==='constructor'||key==='prototype')throw new Error('Clé de sauvegarde invalide.');
        const value=merge((b as Record<string,unknown>|undefined)?.[key],l[key],r[key],path?path+'.'+key:key);
        if(value!==undefined)out[key]=value;
      }
      return out;
    }
    conflicts.push(path);return l;
  }
  return {state:merge(base,local,remote,'') as T,conflicts};
}
export const euro=(value:number)=>Math.round(value).toLocaleString('fr-FR')+' €';
