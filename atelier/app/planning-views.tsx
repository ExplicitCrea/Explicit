'use client';
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { ArrowUpRight, CalendarDays, Check, Copy, Diamond, Flag, Plus, Trash2, TriangleAlert, Undo2, WandSparkles } from 'lucide-react';
import { dateLabel, daysUntil, milestoneKindLabels, milestoneKinds, milestoneSchema, plusDays, profileName, statusLabels, taskAssignees, taskProgress, today, uid, type Milestone, type Project, type Task, type Workspace } from '../lib/studio';
import { addWorkdays, autoMilestone, autoPlan, isWeekend, moveSpan, nextWorkday, planText, projectHealth, projectSpan, taskSpan, teamLoad, weekStart, workdays, type Health, type LoadCell, type PlanOptions, type Span } from '../lib/planning';
import { updateProjectTask } from '../lib/production-actions';
import { Avatar, Empty, Field, Modal, ProfileAvatars, StatusDot, Tag, useProfiles } from './ui';
import type { ViewActions } from './views';

const projectTones:Record<string,string>={lime:'#9fbb62',violet:'#a78dd0',blue:'#7fa9c4',peach:'#d7a47f'};
const span=(s:Span)=>s.start===s.end?dateLabel(s.end):dateLabel(s.start)+' → '+dateLabel(s.end);
export const healthTone=(h:Health)=>h.state==='late'?'blocked':h.state==='risk'?'peach':h.state==='ok'||h.state==='ready'?'good':h.state==='delivered'?'done':'todo';
export function HealthTag({health}:{health:Health}){return <span className={'tag '+healthTone(health)} title={health.reasons.join(' · ')||health.label}>{health.label}</span>;}
// Pastille d'une carte projet : seulement quand le projet demande de l'attention.
export function healthBadge(project:Project){const health=projectHealth(project);return health.state==='late'||health.state==='risk'?<HealthTag health={health}/>:undefined;}

// --- Frise chronologique ---------------------------------------------------
type Marker={id:string;date:string;label:string;kind:'milestone'|'deadline';done?:boolean;movable?:boolean;onOpen?:()=>void};
type Row={id:string;kind:'group'|'item';label:ReactNode;title:string;span:Span|null;color?:string;progress?:number;muted?:boolean;movable?:boolean;barLabel?:string;dots?:{date:string;title:string;done:boolean}[];onOpen?:()=>void;onPlace?:(date:string)=>void};
type Drag={id:string;mode:'move'|'start'|'end';x:number;span:Span;moved:boolean};

function Timeline({origin,days,dayWidth,rows,markers=[],corner,wide=false,onMove,onMoveMarker}:{origin:string;days:number;dayWidth:number;rows:Row[];markers?:Marker[];corner:string;wide?:boolean;onMove?:(id:string,span:Span)=>void;onMoveMarker?:(id:string,date:string)=>void}){
  const now=today();
  const scroller=useRef<HTMLDivElement>(null);
  const drag=useRef<Drag|null>(null);
  const [preview,setPreview]=useState<{id:string;span:Span}|null>(null);
  const dates=useMemo(()=>Array.from({length:days},(_,i)=>plusDays(origin,i)),[origin,days]);
  const at=(date:string)=>daysUntil(date,origin);
  const width=days*dayWidth;
  useLayoutEffect(()=>{const el=scroller.current;if(el)el.scrollLeft=Math.max(0,at(now)*dayWidth-dayWidth*3);},[origin,dayWidth]); // eslint-disable-line react-hooks/exhaustive-deps
  const months=useMemo(()=>{const out:{key:string;label:string;count:number}[]=[];for(const d of dates){const key=d.slice(0,7);const last=out[out.length-1];if(last?.key===key)last.count++;else out.push({key,label:new Date(d+'T12:00:00Z').toLocaleDateString('fr-FR',{month:'long',year:'numeric',timeZone:'UTC'}),count:1});}return out;},[dates]);
  const weeks=useMemo(()=>{const out:{start:string;count:number}[]=[];for(const d of dates){const start=weekStart(d);const last=out[out.length-1];if(last?.start===start)last.count++;else out.push({start,count:1});}return out;},[dates]);
  const daily=dayWidth>=24;
  // Les étiquettes de jalons proches se rangent sur plusieurs lignes pour rester lisibles.
  const lanes=useMemo(()=>{const ends:number[]=[];return [...markers].sort((a,b)=>a.date.localeCompare(b.date)).map(m=>{const left=(at(m.date)+.5)*dayWidth-9,right=left+34+m.label.length*6.2;let lane=ends.findIndex(end=>end<left);if(lane<0)lane=ends.length<3?ends.length:ends.indexOf(Math.min(...ends));ends[lane]=right;return {...m,lane,left};});},[markers,dayWidth,origin]); // eslint-disable-line react-hooks/exhaustive-deps
  const laneCount=Math.max(1,...lanes.map(m=>m.lane+1));

  function begin(e:ReactPointerEvent<HTMLElement>,id:string,value:Span,mode:Drag['mode'],target:HTMLElement){
    if(e.button!==0)return;
    target.setPointerCapture(e.pointerId);
    drag.current={id,mode,x:e.clientX,span:value,moved:false};
  }
  function move(e:ReactPointerEvent<HTMLElement>){
    const d=drag.current;if(!d)return;
    const delta=Math.round((e.clientX-d.x)/dayWidth);
    if(Math.abs(e.clientX-d.x)>3)d.moved=true;
    setPreview({id:d.id,span:moveSpan(d.span,d.mode,delta)});
  }
  function end(commit:(value:Span)=>void,open?:()=>void){
    const d=drag.current,p=preview;drag.current=null;setPreview(null);
    if(!d)return;
    if(!d.moved)return open?.();
    if(p&&(p.span.start!==d.span.start||p.span.end!==d.span.end))commit(p.span);
  }
  function keys(e:KeyboardEvent<HTMLElement>,row:Row){
    if(e.key==='Enter'||e.key===' '){e.preventDefault();row.onOpen?.();return;}
    if(!row.movable||!row.span||(e.key!=='ArrowLeft'&&e.key!=='ArrowRight'))return;
    e.preventDefault();
    onMove?.(row.id,moveSpan(row.span,e.shiftKey?'end':'move',e.key==='ArrowLeft'?-1:1));
  }
  const style={'--dw':dayWidth+'px'} as CSSProperties;
  return <div className={'gantt'+(wide?' wide':'')} style={style}><div className="gantt-scroll" ref={scroller}><div className="gantt-inner">
    <div className="gantt-head"><div className="gantt-corner">{corner}</div><div className="gantt-scale" style={{width}}>
      <div className="gantt-months">{months.map(m=><span key={m.key} style={{width:m.count*dayWidth}}><b>{m.count*dayWidth>=120?m.label:m.count*dayWidth>=44?m.label.slice(0,3):''}</b></span>)}</div>
      {daily?<div className="gantt-days">{dates.map(d=><span key={d} className={(isWeekend(d)?'weekend ':'')+(d===now?'today':'')}><small>{'DLMMJVS'[new Date(d+'T12:00:00Z').getUTCDay()]}</small>{Number(d.slice(8))}</span>)}</div>
       :<div className="gantt-weeks">{weeks.map(w=><span key={w.start} style={{width:w.count*dayWidth}} className={weekStart(now)===w.start?'today':''}>{w.count*dayWidth>=40?dateLabel(w.start):''}</span>)}</div>}
    </div></div>
    <div className="gantt-body">
      <div className="gantt-grid" style={{width}} aria-hidden="true">
        {daily?dates.map((d,i)=>isWeekend(d)?<i key={d} className="weekend" style={{left:i*dayWidth,width:dayWidth}}/>:null):weeks.map(w=><i key={w.start} className="week" style={{left:Math.max(0,at(w.start))*dayWidth}}/>)}
        {lanes.map(m=><i key={m.id} className={'guide '+m.kind} style={{left:(at(m.date)+.5)*dayWidth}}/>)}
        {at(now)>=0&&at(now)<days&&<i className="today" style={{left:(at(now)+.5)*dayWidth-1}}/>}
      </div>
      {markers.length>0&&<div className="gantt-row markers" style={{minHeight:laneCount*28+12}}><div className="gantt-label"><Flag size={14}/><b>Jalons &amp; livraison</b></div><div className="gantt-track" style={{width}}>
        {lanes.map(m=>{const shown=preview?.id==='marker:'+m.id?preview.span.end:m.date;const value={start:m.date,end:m.date};return <button type="button" key={m.id} className={'gantt-marker '+m.kind+(m.done?' done':'')+(m.movable?' movable':'')} style={{left:m.left+(at(shown)-at(m.date))*dayWidth,top:6+m.lane*28}} title={m.label+' · '+dateLabel(shown)}
          onPointerDown={m.movable?e=>begin(e,'marker:'+m.id,value,'move',e.currentTarget):undefined} onPointerMove={m.movable?move:undefined} onPointerCancel={()=>{drag.current=null;setPreview(null);}}
          onPointerUp={m.movable?()=>end(v=>onMoveMarker?.(m.id,v.end),m.onOpen):undefined} onClick={m.movable?undefined:m.onOpen}
          onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();m.onOpen?.();}else if(m.movable&&(e.key==='ArrowLeft'||e.key==='ArrowRight')){e.preventDefault();onMoveMarker?.(m.id,plusDays(m.date,e.key==='ArrowLeft'?-1:1));}}}>
          {m.kind==='deadline'?<Flag size={15}/>:m.done?<Check size={15}/>:<Diamond size={14}/>}<span>{m.label}<small>{dateLabel(shown)}</small></span></button>;})}
      </div></div>}
      {rows.map(row=>{
        if(row.kind==='group')return <div className="gantt-row group" key={row.id}><div className="gantt-label">{row.label}</div><div className="gantt-track" style={{width}}/></div>;
        const shown=preview?.id===row.id?preview.span:row.span;
        return <div className={'gantt-row'+(row.span?'':' unplanned')} key={row.id}>
          <button type="button" className="gantt-label" title={row.title} onClick={row.onOpen}>{row.label}</button>
          <div className="gantt-track" style={{width}} onClick={!row.span&&row.onPlace?e=>{if(e.target!==e.currentTarget)return;const index=Math.max(0,Math.min(days-1,Math.floor(e.nativeEvent.offsetX/dayWidth)));row.onPlace!(dates[index]);}:undefined}>
            {!row.span&&row.onPlace&&<span className="gantt-place" style={{left:Math.max(0,at(now))*dayWidth+6}}>Cliquer pour placer</span>}
            {shown&&row.span&&<div role="button" tabIndex={0} aria-label={row.title+' · '+span(shown)+(row.movable?'. Flèches pour déplacer, Maj + flèches pour allonger.':'')} title={row.title+' · '+span(shown)}
              className={'gantt-bar'+(row.muted?' done':'')+(row.movable?' movable':'')+(preview?.id===row.id?' dragging':'')}
              style={{left:at(shown.start)*dayWidth+2,width:Math.max(dayWidth,(at(shown.end)-at(shown.start)+1)*dayWidth)-4,'--bar':row.color||'var(--line-strong)'} as CSSProperties}
              onPointerDown={row.movable?e=>begin(e,row.id,row.span!,'move',e.currentTarget):undefined} onPointerMove={row.movable?move:undefined} onPointerCancel={()=>{drag.current=null;setPreview(null);}}
              onPointerUp={row.movable?()=>end(v=>onMove?.(row.id,v),row.onOpen):undefined} onClick={row.movable?undefined:row.onOpen} onKeyDown={e=>keys(e,row)}>
              <span className="gantt-bar-fill" style={{width:Math.max(0,Math.min(100,row.progress??0))+'%'}}/>
              {row.movable&&<i className="gantt-handle start" onPointerDown={e=>{e.stopPropagation();begin(e,row.id,row.span!,'start',e.currentTarget.parentElement!);}}/>}
              <span className="gantt-bar-label">{row.barLabel}</span>
              {row.movable&&<i className="gantt-handle end" onPointerDown={e=>{e.stopPropagation();begin(e,row.id,row.span!,'end',e.currentTarget.parentElement!);}}/>}
            </div>}
            {row.dots?.map((dot,i)=><i key={i} className={'gantt-dot'+(dot.done?' done':'')} title={dot.title} style={{left:(at(dot.date)+.5)*dayWidth}}/>)}
          </div>
        </div>;
      })}
    </div>
  </div></div></div>;
}

const zooms=[{id:'day',label:'Jour',width:34},{id:'week',label:'Semaine',width:16},{id:'month',label:'Mois',width:7}] as const;
type Zoom=typeof zooms[number]['id'];
function frame(start:string,end:string,pad:number,min:number){
  const origin=weekStart(plusDays(start,-pad));
  return {origin,days:Math.min(1100,Math.max(min,daysUntil(end,origin)+pad+1))};
}

// --- Planning d'un projet --------------------------------------------------
type PlanBackup={start:string;deadline:string;milestones:Milestone[];tasks:Record<string,Span>};
export function ProjectPlanning({project:p,w,a}:{project:Project;w:Workspace;a:ViewActions}){
  const profiles=useProfiles();
  const now=today();
  const window_=projectSpan(p,now);
  const total=daysUntil(window_.end,window_.start);
  const [zoom,setZoom]=useState<Zoom>(total>150?'month':total>50?'week':'day');
  const [group,setGroup]=useState<'person'|'order'>('person');
  const [modal,setModal]=useState<null|{type:'auto'}|{type:'milestone';milestone?:Milestone}>(null);
  const [backup,setBackup]=useState<PlanBackup|null>(null);
  const dayWidth=zooms.find(z=>z.id===zoom)!.width;
  const view=frame(window_.start<now?window_.start:now,window_.end>now?window_.end:now,zoom==='day'?3:10,zoom==='day'?28:zoom==='week'?70:180);
  const health=projectHealth(p,now);
  const planned=p.tasks.filter(t=>taskSpan(t));
  const pending=p.tasks.filter(t=>!t.deadline&&t.status!=='done');
  const patch=(fn:(project:Project)=>Project)=>a.change(x=>({...x,projects:x.projects.map(v=>v.id===p.id?fn(v):v)}));
  const reschedule=(id:string,next:Span)=>patch(v=>updateProjectTask(v,id,t=>({...t,start:next.start,deadline:next.end})));

  const taskRow=(t:Task):Row=>{
    const people=taskAssignees(t),color=profiles.find(x=>x.id===people[0])?.color,s=taskSpan(t);
    return {id:t.id,kind:'item',title:(t.scene?t.scene+' · ':'')+t.title+' · '+statusLabels[t.status],span:s,color,progress:taskProgress(t),muted:t.status==='done',movable:!a.readOnly,barLabel:t.scene||t.title,
      label:<><StatusDot status={t.status} assignees={people}/><span className="gantt-copy"><b>{t.title}</b><small>{t.scene?t.scene+' · ':''}{s?span(s):'À planifier'}</small></span>{group==='order'&&<ProfileAvatars ids={people}/>}</>,
      onOpen:()=>a.editTask(p.id,t),onPlace:a.readOnly?undefined:date=>reschedule(t.id,{start:date,end:addWorkdays(date,1)})};
  };
  const byStart=(x:Task,y:Task)=>taskSpan(x)!.start.localeCompare(taskSpan(y)!.start)||taskSpan(x)!.end.localeCompare(taskSpan(y)!.end);
  const rows:Row[]=[];
  if(group==='person'){
    const lanes=[...profiles.map(x=>x.id),''].filter(id=>planned.some(t=>t.assignee===id));
    for(const id of [...lanes,...[...new Set(planned.map(t=>t.assignee))].filter(x=>!lanes.includes(x))]){
      const items=planned.filter(t=>t.assignee===id).sort(byStart);
      rows.push({id:'lane:'+id,kind:'group',title:'',span:null,label:<><Avatar person={id} size="tiny"/><b>{profileName(profiles,id)}</b><small>{items.length} élément{items.length>1?'s':''}</small></>});
      rows.push(...items.map(taskRow));
    }
  }else rows.push(...planned.map(taskRow));
  if(pending.length){
    rows.push({id:'pending',kind:'group',title:'',span:null,label:<><TriangleAlert size={14}/><b>À planifier</b><small>{pending.length} élément{pending.length>1?'s':''}</small></>});
    rows.push(...pending.map(taskRow));
  }
  const markers:Marker[]=[
    ...p.milestones.map(m=>({id:m.id,date:m.date,label:m.title,kind:'milestone' as const,done:m.done,movable:!a.readOnly,onOpen:()=>setModal({type:'milestone',milestone:m})})),
    {id:'deadline',date:p.deadline,label:'Livraison finale',kind:'deadline',onOpen:a.readOnly?undefined:()=>a.deadline(p.id,'',p.deadline)},
  ];
  async function copy(){const text=planText(p,profiles);try{await navigator.clipboard.writeText(text);a.toast('Planning copié, prêt à coller dans un message.');}catch{a.download(p.title.replace(/[^a-z0-9]/gi,'_')+'_planning.txt',text,'text/plain;charset=utf-8');}}
  function restore(){
    if(!backup)return;
    if(patch(v=>({...v,start:backup.start,deadline:backup.deadline,milestones:backup.milestones,tasks:v.tasks.map(t=>t.id in backup.tasks?{...t,start:backup.tasks[t.id].start,deadline:backup.tasks[t.id].end}:t)}))!==false){setBackup(null);a.toast('Le planning précédent est rétabli.');}
  }
  return <section className="planning">
    <div className="planning-summary">
      <div><span className="eyebrow">ÉTAT</span><HealthTag health={health}/>{health.reasons.length>0&&<small>{health.reasons.join(' · ')}</small>}</div>
      <div><span className="eyebrow">PÉRIODE</span><b>{span(window_)}</b><small>{workdays(window_.start,window_.end).length} jours ouvrés</small></div>
      <div><span className="eyebrow">AVANCEMENT</span><b>{health.progress} %</b><small>{health.expected===null?'début non fixé':health.expected+' % du temps écoulé'}</small></div>
      <div><span className="eyebrow">PLANIFIÉ</span><b>{planned.length}/{p.tasks.length}</b><small>{pending.length?pending.length+' à planifier':'tout est placé'}</small></div>
    </div>
    <div className="toolbar planning-toolbar">
      <div className="button-row"><div className="segmented" role="group" aria-label="Échelle du planning">{zooms.map(z=><button key={z.id} className={zoom===z.id?'selected':''} aria-pressed={zoom===z.id} onClick={()=>setZoom(z.id)}>{z.label}</button>)}</div>
        <select aria-label="Regrouper le planning" value={group} onChange={e=>setGroup(e.target.value as 'person'|'order')}><option value="person">Par responsable</option><option value="order">Ordre du projet</option></select></div>
      <div className="button-row">{backup&&<button className="text-action" onClick={restore}><Undo2 size={14}/>Annuler le rétroplanning</button>}
        <button className="button secondary small" disabled={!planned.length&&!p.milestones.length} onClick={()=>void copy()}><Copy size={14}/>Copier</button>
        <button className="button secondary small" disabled={a.readOnly||p.milestones.length>=40} onClick={()=>setModal({type:'milestone'})}><Plus size={14}/>Jalon</button>
        <button className="button primary small" disabled={a.readOnly||!p.tasks.some(t=>t.status!=='done')} onClick={()=>setModal({type:'auto'})}><WandSparkles size={14}/>Rétroplanning auto</button></div>
    </div>
    {p.tasks.length?<Timeline origin={view.origin} days={view.days} dayWidth={dayWidth} rows={rows} markers={markers} corner="ÉLÉMENT" onMove={reschedule} onMoveMarker={(id,date)=>patch(v=>({...v,milestones:v.milestones.map(m=>m.id===id?{...m,date}:m)}))}/>
      :<Empty title="Rien à planifier" description="Ajoute d’abord des éléments dans Production."/>}
    {modal?.type==='auto'&&<AutoPlanModal project={p} onClose={()=>setModal(null)} onApply={options=>{
      const before:PlanBackup={start:p.start,deadline:p.deadline,milestones:p.milestones,tasks:Object.fromEntries(p.tasks.map(t=>[t.id,{start:t.start,end:t.deadline}]))};
      if(patch(v=>autoPlan(v,options).project)===false)return;
      setBackup(before);setModal(null);a.toast('Le rétroplanning est appliqué.');
    }}/>}
    {modal?.type==='milestone'&&<MilestoneModal project={p} milestone={modal.milestone} readOnly={!!a.readOnly} onClose={()=>setModal(null)}
      onSave={m=>{if(patch(v=>({...v,milestones:(v.milestones.some(x=>x.id===m.id)?v.milestones.map(x=>x.id===m.id?m:x):[...v.milestones,m]).sort((x,y)=>x.date.localeCompare(y.date))}))!==false)setModal(null);}}
      onDelete={id=>{patch(v=>({...v,milestones:v.milestones.filter(x=>x.id!==id)}));setModal(null);}}/>}
  </section>;
}

function AutoPlanModal({project:p,onApply,onClose}:{project:Project;onApply:(options:PlanOptions)=>void;onClose:()=>void}){
  const profiles=useProfiles();
  const now=today();
  const open=p.tasks.filter(t=>t.status!=='done');
  const undated=open.filter(t=>!t.deadline).length;
  const [o,setO]=useState<PlanOptions>(()=>{
    const start=p.start&&p.start>=now?p.start:nextWorkday(now);
    const end=p.deadline>start?p.deadline:addWorkdays(start,10);
    return {start,end,bufferDays:workdays(start,end).length>=8?2:0,scope:'open',weekends:false,milestones:true};
  });
  const set=<K extends keyof PlanOptions>(key:K,value:PlanOptions[K])=>setO(x=>({...x,[key]:value}));
  const valid=/^\d{4}-\d{2}-\d{2}$/.test(o.start)&&/^\d{4}-\d{2}-\d{2}$/.test(o.end)&&o.end>=o.start;
  const result=useMemo(()=>valid?autoPlan(p,o):null,[p,o,valid]);
  const lanes=result?[...new Set(result.project.tasks.filter(t=>t.status!=='done'&&taskSpan(t)).map(t=>t.assignee))].map(id=>{const items=result.project.tasks.filter(t=>t.assignee===id&&t.status!=='done'&&taskSpan(t));return {id,count:items.length,start:items.map(t=>taskSpan(t)!.start).sort()[0],end:items.map(t=>t.deadline).sort().pop()!};}):[];
  return <Modal title="Rétroplanning automatique" onClose={onClose} wide>
    <form onSubmit={e=>{e.preventDefault();if(result&&result.planned)onApply(o);}}>
      <div className="form-grid">
        <Field label="Début de production"><input autoFocus type="date" required value={o.start} onChange={e=>set('start',e.target.value)}/></Field>
        <Field label="Livraison finale"><input type="date" required min={o.start} value={o.end} onChange={e=>set('end',e.target.value)}/></Field>
        <Field label="Marge pour les retours client"><select value={o.bufferDays} onChange={e=>set('bufferDays',Number(e.target.value))}>{[0,1,2,3,5,10].map(n=><option key={n} value={n}>{n?n+' jour'+(n>1?'s':'')+(o.weekends?'':' ouvré'+(n>1?'s':'')):'Aucune marge'}</option>)}</select></Field>
        <Field label="Éléments à planifier"><select value={o.scope} onChange={e=>set('scope',e.target.value as PlanOptions['scope'])}><option value="open">Tous les éléments ouverts ({open.length})</option><option value="unplanned">Seulement ceux sans date ({undated})</option></select></Field>
      </div>
      <label className="checkbox-field"><input type="checkbox" checked={o.milestones} onChange={e=>set('milestones',e.target.checked)}/>Ajouter les jalons client</label>
      <label className="checkbox-field"><input type="checkbox" checked={o.weekends} onChange={e=>set('weekends',e.target.checked)}/>Travailler le week-end</label>
      {result?<div className="plan-preview">
        <div className="plan-preview-head"><b>{result.planned} élément{result.planned>1?'s':''} sur {result.days} jour{result.days>1?'s':''}{o.weekends?'':' ouvré'+(result.days>1?'s':'')}</b><span>Fin de production le {dateLabel(result.productionEnd)} · livraison le {dateLabel(result.project.deadline)}</span></div>
        {lanes.map(lane=><div className="plan-lane" key={lane.id}><Avatar person={lane.id} size="small"/><b>{profileName(profiles,lane.id)}</b><span>{lane.count} élément{lane.count>1?'s':''}</span><small>{dateLabel(lane.start)} → {dateLabel(lane.end)}</small></div>)}
        {result.kept>0&&<p className="fineprint">{result.kept} élément{result.kept>1?'s gardent leurs':' garde ses'} dates actuelles.</p>}
        {o.milestones&&result.project.milestones.filter(m=>autoMilestone(m.id)).map(m=><p className="plan-milestone" key={m.id}><Diamond size={13}/>{m.title}<small>{dateLabel(m.date)}</small></p>)}
        {result.warnings.map((text,i)=><p className="inline-warning" key={i}>{text}</p>)}
        {!result.planned&&<p className="inline-warning">Aucun élément à planifier avec ce choix.</p>}
      </div>:<p className="inline-warning">La livraison doit être le jour du début ou après.</p>}
      <footer className="modal-footer"><button type="button" className="button secondary" onClick={onClose}>Annuler</button><button type="submit" className="button primary" disabled={!result?.planned}>Appliquer le planning<Check size={16}/></button></footer>
    </form>
  </Modal>;
}

function MilestoneModal({project:p,milestone,readOnly,onSave,onDelete,onClose}:{project:Project;milestone?:Milestone;readOnly:boolean;onSave:(m:Milestone)=>void;onDelete:(id:string)=>void;onClose:()=>void}){
  const [m,setM]=useState<Milestone>(()=>milestone??{id:uid(),title:'',date:today()<p.deadline?today():p.deadline,kind:'validation',done:false});
  const [error,setError]=useState('');
  return <Modal title={milestone?'Jalon':'Nouveau jalon'} subtitle={p.title} onClose={onClose}>
    <form onSubmit={e=>{e.preventDefault();const parsed=milestoneSchema.safeParse({...m,title:m.title.trim()});if(!parsed.success)return setError('Indique un titre et une date valides.');onSave(parsed.data);}}>
      {error&&<p className="wizard-error" role="alert">{error}</p>}
      <Field label="Titre"><input autoFocus required disabled={readOnly} maxLength={180} value={m.title} onChange={e=>setM(x=>({...x,title:e.target.value}))} placeholder="Ex. Validation de l’animatique"/></Field>
      <div className="form-grid">
        <Field label="Date"><input type="date" required disabled={readOnly} value={m.date} onChange={e=>setM(x=>({...x,date:e.target.value}))}/></Field>
        <Field label="Type"><select disabled={readOnly} value={m.kind} onChange={e=>setM(x=>({...x,kind:e.target.value as Milestone['kind']}))}>{milestoneKinds.map(kind=><option key={kind} value={kind}>{milestoneKindLabels[kind]}</option>)}</select></Field>
      </div>
      <label className="checkbox-field"><input type="checkbox" disabled={readOnly} checked={m.done} onChange={e=>setM(x=>({...x,done:e.target.checked}))}/>Validé</label>
      <footer className="modal-footer"><div>{milestone&&!readOnly&&<button type="button" className="text-action danger" onClick={()=>onDelete(milestone.id)}><Trash2 size={14}/>Supprimer</button>}</div><div className="button-row"><button type="button" className="button secondary" onClick={onClose}>Annuler</button><button type="submit" className="button primary" disabled={readOnly}>Enregistrer<Check size={16}/></button></div></footer>
    </form>
  </Modal>;
}

// --- Planning du studio ----------------------------------------------------
const horizons=[{weeks:6,label:'6 semaines',width:22},{weeks:13,label:'3 mois',width:11},{weeks:26,label:'6 mois',width:6}] as const;
export function StudioPlanning({w,a}:{w:Workspace;a:ViewActions}){
  const profiles=useProfiles();
  const now=today();
  const [weeks,setWeeks]=useState<number>(13);
  const [cell,setCell]=useState<{profileId:string;cell:LoadCell}|null>(null);
  const horizon=horizons.find(h=>h.weeks===weeks)!;
  const origin=plusDays(weekStart(now),-7);
  const projects=w.projects.filter(p=>p.status!=='delivered').sort((x,y)=>Number(y.status==='active')-Number(x.status==='active')||x.deadline.localeCompare(y.deadline));
  const active=projects.filter(p=>p.status==='active');
  const healths=new Map(projects.map(p=>[p.id,projectHealth(p,now)]));
  const rows:Row[]=projects.map(p=>{const h=healths.get(p.id)!;return {id:p.id,kind:'item',title:p.title+' · '+h.label,span:projectSpan(p,now),color:projectTones[p.color],progress:h.progress,muted:p.status==='paused',barLabel:p.title,
    dots:p.milestones.map(m=>({date:m.date,title:m.title+' · '+dateLabel(m.date),done:m.done})),
    label:<><span className={'project-dot '+p.color}/><span className="gantt-copy"><b>{p.title}</b><small>{p.client}</small></span><HealthTag health={h}/></>,onOpen:()=>a.openProject(p.id,'planning')};});
  const load=useMemo(()=>teamLoad(w,now,Math.min(weeks,13)),[w,now,weeks]);
  const upcoming=active.flatMap(p=>p.milestones.filter(m=>!m.done&&daysUntil(m.date,now)<=14).map(m=>({m,p}))).sort((x,y)=>x.m.date.localeCompare(y.m.date));
  const unplanned=active.reduce((n,p)=>n+p.tasks.filter(t=>t.status!=='done'&&!t.deadline).length,0);
  const watch=active.filter(p=>['late','risk'].includes(healths.get(p.id)!.state));
  // Chaque tuile mène droit au premier projet concerné.
  const toPlan=active.find(p=>p.tasks.some(t=>t.status!=='done'&&!t.deadline));
  const open=(id?:string)=>id?()=>a.openProject(id,'planning'):undefined;
  return <>
    <div className="page-heading"><div><h1>Planning</h1></div>
      <div className="segmented" role="group" aria-label="Horizon du planning">{horizons.map(h=><button key={h.weeks} className={weeks===h.weeks?'selected':''} aria-pressed={weeks===h.weeks} onClick={()=>setWeeks(h.weeks)}>{h.label}</button>)}</div></div>
    <div className="cockpit-kpis">
      <Kpi label="En cours" value={active.length} hint={projects.length-active.length?projects.length-active.length+' en pause':undefined}/>
      <Kpi label="À surveiller" value={watch.length} tone={watch.length?'risk':'good'} hint={watch.length?watch.map(p=>p.title).slice(0,2).join(', ')+(watch.length>2?'…':''):undefined} onClick={open(watch[0]?.id)}/>
      <Kpi label="Jalons · 14 j" value={upcoming.length} hint={upcoming[0]?upcoming[0].m.title+' · '+dateLabel(upcoming[0].m.date):undefined} onClick={open(upcoming[0]?.p.id)}/>
      <Kpi label="À planifier" value={unplanned} tone={unplanned?'':'good'} hint={toPlan?.title} onClick={open(toPlan?.id)}/>
    </div>
    {projects.length?<Timeline wide origin={origin} days={weeks*7+7} dayWidth={horizon.width} rows={rows} corner="PROJET"/>
      :<Empty title="Aucun projet en cours"><button className="button primary" disabled={a.readOnly} onClick={()=>a.editProject()}><Plus size={16}/>Nouveau projet</button></Empty>}
    <div className="section-head load-head"><div><h2>Charge de l’équipe</h2></div><span className="load-legend"><i className="level-1"/>1 à la fois<i className="level-2"/>en parallèle<i className="level-3"/>surchargé</span><button className="text-action" disabled={a.readOnly} onClick={a.balance}>Rééquilibrer<ArrowUpRight size={14}/></button></div>
    {load.rows.some(r=>r.open)?<div className="load-wrap"><table className="load-table"><thead><tr><th>Profil</th>{load.weeks.map(week=><th key={week} className={week===weekStart(now)?'current':''}><small>SEM.</small>{dateLabel(week)}</th>)}<th>À planifier</th></tr></thead><tbody>
      {load.rows.map(r=><tr key={r.profileId||'none'}><th><span><Avatar person={r.profileId} size="tiny"/>{profileName(profiles,r.profileId)}</span><small>{r.open} élément{r.open>1?'s':''} ouvert{r.open>1?'s':''}</small></th>
        {r.cells.map(c=>{const level=c.days<=0?0:c.days<=5?1:c.days<=10?2:3;return <td key={c.week}>{c.items.length>0?<button className={'load-cell level-'+level} title={c.items.map(i=>i.title+' — '+i.projectTitle).join('\n')} onClick={()=>setCell({profileId:r.profileId,cell:c})}><b>{c.items.length}</b><small>{Number(c.days.toFixed(1)).toLocaleString('fr-FR')} j</small></button>:<span className="load-cell level-0">·</span>}</td>;})}
        <td>{r.unplanned?<Tag tone="blocked">{r.unplanned}</Tag>:<span className="load-cell level-0">·</span>}</td></tr>)}
    </tbody></table></div>:<Empty title="Aucun élément attribué"/>}
    {cell&&<Modal title={profileName(profiles,cell.profileId)} subtitle={'Semaine du '+dateLabel(cell.cell.week)+' · '+Number(cell.cell.days.toFixed(1)).toLocaleString('fr-FR')+' jour(s) planifié(s)'} onClose={()=>setCell(null)}>
      {cell.cell.items.map(item=><button className="alert-event" key={item.taskId} onClick={()=>{setCell(null);a.openProject(item.projectId,'planning');}}><CalendarDays size={18}/><div><b>{item.title}</b><small>{item.projectTitle} · {Number(item.days.toFixed(1)).toLocaleString('fr-FR')} j cette semaine</small></div><ArrowUpRight size={16}/></button>)}
    </Modal>}
  </>;
}

export function Kpi({label,value,hint,tone='',onClick}:{label:string;value:ReactNode;hint?:string;tone?:string;onClick?:()=>void}){
  const body=<><span className="eyebrow">{label.toUpperCase()}</span><strong>{value}</strong>{hint&&<small>{hint}</small>}</>;
  return onClick?<button type="button" className={'kpi '+tone} onClick={onClick}>{body}</button>:<div className={'kpi '+tone}>{body}</div>;
}
