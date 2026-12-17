// Planning : calendrier ouvré, rétroplanning automatique, santé des projets et
// charge de l'équipe. Fonctions pures, sans accès réseau ni horloge cachée :
// la date du jour est toujours un paramètre, pour rester testable.
import { dateLabel, daysUntil, milestoneKindLabels, plusDays, profileName, taskAssignees, taskProgress, today, workRemaining, type Milestone, type Profile, type Project, type Task, type Workspace } from './studio.ts';

// --- Calendrier ouvré ------------------------------------------------------
const weekday=(date:string)=>new Date(date+'T12:00:00Z').getUTCDay(); // 0 = dimanche
export const isWeekend=(date:string)=>{const d=weekday(date);return d===0||d===6;};
export function weekStart(date:string){return plusDays(date,-((weekday(date)+6)%7));}
export function nextWorkday(date:string){let d=date;while(isWeekend(d))d=plusDays(d,1);return d;}
export function previousWorkday(date:string){let d=date;while(isWeekend(d))d=plusDays(d,-1);return d;}
// Décale une date de `count` jours ouvrés (négatif : vers le passé).
export function addWorkdays(date:string,count:number){
  let d=date,left=Math.abs(Math.trunc(count));const step=count<0?-1:1;
  while(left>0){d=plusDays(d,step);if(!isWeekend(d))left--;}
  return d;
}
// Jours compris entre deux dates incluses ; sans les week-ends par défaut.
export function workdays(from:string,to:string,weekends=false){
  const out:string[]=[];
  for(let d=from;d<=to&&out.length<2000;d=plusDays(d,1))if(weekends||!isWeekend(d))out.push(d);
  return out;
}

// --- Fenêtres --------------------------------------------------------------
export type Span={start:string;end:string};
// Un élément est planifié dès qu'il a une fin (son échéance). Sans début, il occupe un seul jour.
export function taskSpan(t:Pick<Task,'start'|'deadline'>):Span|null{
  if(!t.deadline)return null;
  return {start:t.start&&t.start<=t.deadline?t.start:t.deadline,end:t.deadline};
}
const least=(values:string[])=>values.reduce((a,b)=>a<b?a:b);
const greatest=(values:string[])=>values.reduce((a,b)=>a>b?a:b);
// Début connu du projet : celui saisi, sinon le premier élément planifié avec un début.
export function knownStart(p:Project){
  const starts=[p.start,...p.tasks.map(t=>t.start)].filter(Boolean);
  return starts.length?least(starts):'';
}
// Fenêtre affichée d'un projet. Sans début connu, on part d'aujourd'hui (ou de l'échéance si elle est passée).
export function projectSpan(p:Project,from=today()):Span{
  const spans=p.tasks.map(taskSpan).filter((s):s is Span=>!!s);
  const end=greatest([p.deadline,...spans.map(s=>s.end),...p.milestones.map(m=>m.date)]);
  const start=least([knownStart(p)||from,...spans.map(s=>s.start),...p.milestones.map(m=>m.date),p.deadline]);
  return {start,end};
}

// --- Rétroplanning automatique --------------------------------------------
export type PlanOptions={
  start:string;       // premier jour de production
  end:string;         // livraison finale (devient l'échéance du projet)
  bufferDays:number;  // jours ouvrés gardés avant la livraison pour les retours et le contrôle
  scope:'open'|'unplanned'; // tout replanifier, ou seulement les éléments sans date
  weekends:boolean;   // true : le week-end compte comme du temps de production
  milestones:boolean; // proposer les jalons client
};
export type PlanResult={project:Project;planned:number;kept:number;days:number;productionEnd:string;warnings:string[]};
const serviceOrder=['3d','motion','montage','sfx','post'];
const natural=(a:string,b:string)=>a.localeCompare(b,'fr',{numeric:true,sensitivity:'base'});
export const autoMilestone=(id:string)=>id.startsWith('auto-');

// Répartit les éléments ouverts entre le début et la fin de production. Chaque
// responsable enchaîne ses éléments dans l'ordre des métiers puis des
// références ; la durée de chacun suit son poids relatif (étapes restantes,
// quantité, difficulté du brief). Les éléments terminés ne bougent pas.
export function autoPlan(p:Project,o:PlanOptions):PlanResult{
  const warnings:string[]=[];
  const start=o.weekends?o.start:nextWorkday(o.start);
  const end=o.end<start?start:o.end;
  let all=workdays(start,end,o.weekends);
  if(!all.length)all=[start];
  const buffer=Math.max(0,Math.min(Math.trunc(o.bufferDays),all.length-1));
  const days=all.slice(0,all.length-buffer);
  const productionEnd=days[days.length-1];
  if(buffer<Math.trunc(o.bufferDays))warnings.push('La période est trop courte pour garder '+o.bufferDays+' jour(s) de marge : '+buffer+' conservé(s).');

  const open=p.tasks.filter(t=>t.status!=='done');
  const targets=o.scope==='unplanned'?open.filter(t=>!t.deadline):open;
  const difficulty=new Map((p.mcskyz?.scenes??[]).map(s=>[s.id,s.difficulty]));
  const weight=(t:Task)=>Math.max(1,workRemaining(t))*(difficulty.get(t.id)??3);
  const order=new Map(p.tasks.map((t,i)=>[t.id,i]));
  const rank=(t:Task)=>{const i=serviceOrder.indexOf(t.service);return i<0?serviceOrder.length:i;};
  const lanes=new Map<string,Task[]>();
  for(const t of targets){const lane=lanes.get(t.assignee)??[];lane.push(t);lanes.set(t.assignee,lane);}
  const dates=new Map<string,Span>();
  for(const [, lane] of lanes){
    lane.sort((a,b)=>rank(a)-rank(b)||natural(a.scene||a.title,b.scene||b.title)||order.get(a.id)!-order.get(b.id)!);
    const total=lane.reduce((n,t)=>n+weight(t),0),n=days.length;let done=0;
    for(const t of lane){
      const a=Math.min(n-1,Math.floor(done*n/total));done+=weight(t);
      const b=Math.min(n-1,Math.max(a,Math.ceil(done*n/total)-1));
      dates.set(t.id,{start:days[a],end:days[b]});
    }
  }
  const crowded=[...lanes.values()].filter(lane=>lane.length>days.length).length;
  if(crowded)warnings.push('Plus d’éléments que de jours disponibles pour '+crowded+' responsable(s) : certains éléments se chevauchent.');
  if(lanes.has('')&&lanes.get('')!.length)warnings.push(lanes.get('')!.length+' élément(s) sans responsable sont planifiés sur une ligne « À attribuer ».');

  let milestones:Milestone[]=p.milestones;
  if(o.milestones){
    const previous=new Map(p.milestones.map(m=>[m.id,m]));
    const proposed:Milestone[]=[];
    if(days.length>=6)proposed.push({id:'auto-mid',title:'Point d’étape avec le client',date:days[Math.floor((days.length-1)/2)],kind:'validation',done:false});
    if(buffer>0)proposed.push({id:'auto-v1',title:'Livraison V1 · retours client',date:productionEnd,kind:'livraison',done:false});
    milestones=[...p.milestones.filter(m=>!autoMilestone(m.id)),...proposed.map(m=>({...m,done:previous.get(m.id)?.done??false}))].sort((a,b)=>a.date.localeCompare(b.date));
  }
  const project:Project={...p,start,deadline:end,milestones,tasks:p.tasks.map(t=>{const span=dates.get(t.id);return span?{...t,start:span.start,deadline:span.end}:t;})};
  return {project,planned:dates.size,kept:open.length-dates.size,days:days.length,productionEnd,warnings};
}

// Déplace ou redimensionne un élément sur le planning ; le début ne dépasse jamais la fin.
export function moveSpan(span:Span,mode:'move'|'start'|'end',delta:number):Span{
  if(mode==='move')return {start:plusDays(span.start,delta),end:plusDays(span.end,delta)};
  if(mode==='start'){const start=plusDays(span.start,delta);return {start:start>span.end?span.end:start,end:span.end};}
  const end=plusDays(span.end,delta);return {start:span.start,end:end<span.start?span.start:end};
}

// --- Santé d'un projet -----------------------------------------------------
export type HealthState='delivered'|'paused'|'empty'|'ready'|'late'|'risk'|'ok';
export type Health={state:HealthState;label:string;progress:number;expected:number|null;daysLeft:number;late:number;blocked:number;review:number;unplanned:number;reasons:string[]};
const healthLabels:Record<HealthState,string>={delivered:'Livré',paused:'En pause',empty:'À préparer',ready:'Prêt à livrer',late:'En retard',risk:'À surveiller',ok:'Dans les temps'};
// Compare l'avancement réel au temps écoulé. L'écart n'est calculé que si le
// début du projet est connu ; sinon seuls les retards et blocages comptent.
export function projectHealth(p:Project,from=today()):Health{
  const total=p.tasks.length;
  const progress=total?Math.round(p.tasks.reduce((n,t)=>n+taskProgress(t),0)/total):0;
  const open=p.tasks.filter(t=>t.status!=='done');
  const late=open.filter(t=>t.deadline&&t.deadline<from).length;
  const blocked=open.filter(t=>t.status==='blocked').length;
  const review=open.filter(t=>t.status==='review').length;
  const unplanned=open.filter(t=>!t.deadline).length;
  const daysLeft=daysUntil(p.deadline,from);
  const begin=knownStart(p);
  let expected:number|null=null;
  if(begin&&begin<p.deadline)expected=Math.round(Math.max(0,Math.min(1,daysUntil(from,begin)/daysUntil(p.deadline,begin)))*100);
  const reasons:string[]=[];
  if(daysLeft<0)reasons.push(-daysLeft+' j après l’échéance');
  if(late)reasons.push(late+' élément'+(late>1?'s':'')+' en retard');
  if(blocked)reasons.push(blocked+' bloqué'+(blocked>1?'s':''));
  const behind=expected!==null&&progress<expected-20;
  if(behind)reasons.push('avancement '+progress+' % pour '+expected+' % du temps écoulé');
  const state:HealthState=p.status==='delivered'?'delivered':p.status==='paused'?'paused':!total?'empty':!open.length?'ready':daysLeft<0?'late':late||blocked||behind?'risk':'ok';
  return {state,label:healthLabels[state],progress,expected,daysLeft,late,blocked,review,unplanned,reasons:state==='late'||state==='risk'?reasons:[]};
}

// --- Charge de l'équipe ----------------------------------------------------
export type LoadItem={projectId:string;taskId:string;title:string;projectTitle:string;days:number};
export type LoadCell={week:string;days:number;items:LoadItem[]};
export type LoadRow={profileId:string;cells:LoadCell[];open:number;unplanned:number};
// Pour chaque personne et chaque semaine : les éléments planifiés qui tombent
// dans la semaine, et le nombre de jours ouvrés qu'ils y occupent. Un élément
// partagé est divisé entre ses responsables. Cinq jours = une personne occupée
// à plein temps sur un seul élément à la fois.
export function teamLoad(w:Workspace,from:string,weeks:number):{weeks:string[];rows:LoadRow[]}{
  const first=weekStart(from);
  const starts=Array.from({length:weeks},(_,i)=>plusDays(first,i*7));
  const rows=new Map<string,LoadRow>();
  const row=(id:string)=>{let r=rows.get(id);if(!r){r={profileId:id,cells:starts.map(week=>({week,days:0,items:[]})),open:0,unplanned:0};rows.set(id,r);}return r;};
  for(const profile of w.profiles)if(profile.active&&profile.scope==='internal')row(profile.id);
  for(const p of w.projects){
    if(p.status!=='active')continue;
    for(const t of p.tasks){
      if(t.status==='done')continue;
      const people=taskAssignees(t),ids=people.length?people:[''];
      const span=taskSpan(t);
      for(const id of ids){
        const r=row(id);r.open++;
        if(!span){r.unplanned++;continue;}
        const weekendOnly=!workdays(span.start,span.end).length;
        starts.forEach((week,i)=>{
          const a=span.start>week?span.start:week,last=plusDays(week,6),b=span.end<last?span.end:last;
          if(a>b)return;
          const days=(weekendOnly?1:workdays(a,b).length)/ids.length;
          if(!days)return;
          r.cells[i].days+=days;r.cells[i].items.push({projectId:p.id,taskId:t.id,title:(t.scene?t.scene+' · ':'')+t.title,projectTitle:p.title,days});
        });
      }
    }
  }
  const known=new Set(w.profiles.map(p=>p.id));
  const ordered=[...w.profiles.map(p=>p.id).filter(id=>rows.has(id)),...[...rows.keys()].filter(id=>id&&!known.has(id)),...(rows.has('')?['']:[])];
  return {weeks:starts,rows:ordered.map(id=>rows.get(id)!)};
}

// --- Planning à partager ---------------------------------------------------
const range=(span:Span)=>span.start===span.end?dateLabel(span.end):dateLabel(span.start)+' → '+dateLabel(span.end);
// Texte lisible à coller dans un message au client ou à l'équipe.
export function planText(p:Project,profiles:Profile[],options:{team?:boolean}={}){
  const span=projectSpan(p,p.start||p.deadline);
  const lines=['Planning — '+p.title,p.client,''];
  if(knownStart(p))lines.push('Démarrage : '+dateLabel(span.start));
  for(const m of [...p.milestones].sort((a,b)=>a.date.localeCompare(b.date)))lines.push('• '+dateLabel(m.date)+' — '+m.title+(m.kind==='jalon'?'':' ('+milestoneKindLabels[m.kind].toLowerCase()+')')+(m.done?' ✓':''));
  lines.push('Livraison finale : '+dateLabel(p.deadline));
  if(options.team!==false){
    const planned=p.tasks.filter(t=>taskSpan(t)).sort((a,b)=>taskSpan(a)!.start.localeCompare(taskSpan(b)!.start)||taskSpan(a)!.end.localeCompare(taskSpan(b)!.end));
    if(planned.length){
      lines.push('','Production');
      for(const t of planned)lines.push('• '+(t.scene?t.scene+' — ':'')+t.title+' : '+range(taskSpan(t)!)+(taskAssignees(t).length?' ('+taskAssignees(t).map(id=>profileName(profiles,id)).join(', ')+')':'')+(t.status==='done'?' ✓':''));
    }
    const pending=p.tasks.filter(t=>!t.deadline&&t.status!=='done').length;
    if(pending)lines.push('',pending+' élément(s) restent à planifier.');
  }
  return lines.join('\n');
}
