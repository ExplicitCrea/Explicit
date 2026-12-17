'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Check, Copy, FolderOpen, FolderPlus, LoaderCircle, Plus, RefreshCw, Search, Sparkles, X } from 'lucide-react';
import { dateLabel, daysUntil, newWorkflow, plusDays, projectSchema, today, uid, type Workspace } from '../lib/studio';
import { dismissGroup, euro, followGroup, followUps, mergeStates, pipelineLeads, pipelineTotals, signalGroups, stages, suggestTargets, updateLead, withStatus, type Lead, type LeadStatus, type Signal, type Target } from '../lib/radar/pipeline';
import { radarStateSchema, type RadarState, type TrackingEntry } from '../lib/radar/types';
import { Avatar, Field, Modal, ProfileSelect } from './ui';
import { Kpi } from './planning-views';
import { ago } from './assistant';
import type { ViewActions } from './views';

type Snapshot={state:RadarState;revision:number;targets:Target[];signals:Signal[];lastRun:{status:string;startedAt:string;finishedAt:string;added:number}|null};
export type RadarSync='loading'|'saved'|'saving'|'error';
const allStatuses:LeadStatus[]=[...stages,'À exclure'];
const link=(url:string)=>/^https?:\/\//i.test(url)?url:'';
// « Freelance: Houdini TD » à côté du contrat « Freelance » : le préfixe est retiré du titre.
const offerTitle=(s:Signal)=>s.title.replace(/^(freelance|roster|contract|cdd|cdi|stage)\s*[:–-]\s*/i,'')||s.title;
// Une ligne par offre : le contrat n'est ajouté que s'il apporte une information.
const offerLine=(s:Signal)=>{const title=offerTitle(s);return s.contract==='Non précisé'||title.toLowerCase().startsWith(s.contract.toLowerCase())?title:s.contract+' · '+title;};
// Un scan partiel est la norme (une source injoignable suffit) : seuls les vrais incidents sont signalés.
const scanNotes:Record<string,string>={failed:' · échec',interrupted:' · interrompu',running:' · en cours'};
function DueChip({entry}:{entry:TrackingEntry}){
  if(!entry.nextDate)return null;
  const days=daysUntil(entry.nextDate);
  return <span className={'lead-due'+(days<0?' late':days===0?' today':'')}>{days<0?-days+' j de retard':days===0?'Aujourd’hui':dateLabel(entry.nextDate)}</span>;
}

export function RadarCockpit({agencyId,readOnly,w,a,onSync,onOffers}:{agencyId:string;readOnly:boolean;w:Workspace;a:ViewActions;onSync:(status:RadarSync,pending:boolean,message?:string)=>void;onOffers:()=>void}){
  const [snap,setSnap]=useState<Snapshot|null>(null),[state,setState]=useState<RadarState|null>(null);
  const [scanning,setScanning]=useState(false),[modal,setModal]=useState<null|{type:'lead';id:string}|{type:'add'}>(null),[drag,setDrag]=useState(''),[over,setOver]=useState('');
  const base=useRef<{state:RadarState;revision:number}|null>(null),desired=useRef<RadarState|null>(null),saving=useRef(false),dirty=useRef(false),timer=useRef(0),autoScan=useRef(false),sync=useRef(onSync);
  sync.current=onSync;
  const api=useCallback((action:string)=>'/atelier/api/radar/'+action+'?agency='+encodeURIComponent(agencyId),[agencyId]);

  const load=useCallback(async()=>{
    try{
      const response=await fetch(api('cockpit'),{cache:'no-store'});const data=await response.json();
      if(!response.ok)throw new Error(data.error||'Radar indisponible.');
      setSnap(data);
      // Le suivi local n'est remplacé que s'il n'attend aucune sauvegarde.
      if(!dirty.current&&!saving.current){base.current={state:data.state,revision:data.revision};desired.current=data.state;setState(data.state);sync.current('saved',false);}
    }catch(e){sync.current('error',dirty.current,e instanceof Error?e.message:'Radar indisponible.');}
  },[api]);

  const flush=useCallback(async()=>{
    if(saving.current||!base.current)return;
    saving.current=true;sync.current('saving',true);
    try{
      while(dirty.current){
        dirty.current=false;const sent=desired.current!;let target=sent;
        for(let attempt=0;;attempt++){
          const response:Response=await fetch(api('state'),{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({state:target,revision:base.current!.revision})});
          const data:{state?:RadarState;revision?:number;error?:string}=await response.json().catch(()=>({}));
          if(response.ok&&data.state){desired.current=mergeStates(sent,desired.current!,data.state).state;base.current={state:data.state,revision:data.revision??0};break;}
          if(response.status!==409||attempt>=2)throw new Error(data.error||'Sauvegarde impossible.');
          // Un collaborateur a enregistré entre-temps : on fusionne piste par piste, puis on réessaie.
          const remote:{state:RadarState;revision:number}=await(await fetch(api('state'),{cache:'no-store'})).json();
          const merged=mergeStates(base.current!.state,target,remote.state);
          if(merged.conflicts.length)throw new Error('Un collaborateur a modifié la même piste. Actualise le Radar.');
          base.current={state:remote.state,revision:remote.revision};target=merged.state;
        }
      }
      setState(desired.current);sync.current('saved',false);
    }catch(e){dirty.current=true;sync.current('error',true,e instanceof Error?e.message:'Sauvegarde impossible.');}
    finally{saving.current=false;}
  },[api]);

  const commit=useCallback((fn:(s:RadarState)=>RadarState)=>{
    if(readOnly||!desired.current)return false;
    const next=radarStateSchema.safeParse(fn(desired.current));
    if(!next.success){a.toast('Modification refusée : vérifie les champs.');return false;}
    desired.current=next.data;setState(next.data);dirty.current=true;sync.current('saving',true);
    window.clearTimeout(timer.current);timer.current=window.setTimeout(()=>void flush(),400);
    return true;
  },[readOnly,a,flush]);

  const scan=useCallback(async(quiet:boolean)=>{
    setScanning(true);
    try{
      const response=await fetch(api('scans'),{method:'POST'});const data=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(data.error||'Scan indisponible.');
      if(!quiet)a.toast(data.running?'Un scan est déjà en cours.':(data.new||0)+' nouvelle'+(data.new>1?'s':'')+' offre'+(data.new>1?'s':'')+'.');
      await load();
    }catch(e){if(!quiet)a.toast(e instanceof Error?e.message:'Scan indisponible.');}
    finally{setScanning(false);}
  },[api,a,load]);

  useEffect(()=>{void load();},[load]);
  // À la fermeture du cockpit, la dernière modification part tout de suite.
  useEffect(()=>()=>{window.clearTimeout(timer.current);if(dirty.current)void flush();},[flush]);
  // Scan automatique : au plus une fois par ouverture, si le dernier a plus de 20 heures.
  useEffect(()=>{
    if(!snap||readOnly||autoScan.current)return;
    autoScan.current=true;
    const last=snap.lastRun?Date.parse(snap.lastRun.startedAt):0;
    if(snap.lastRun?.status!=='running'&&Date.now()-last>20*3600000)void scan(true);
  },[snap,readOnly,scan]);

  const leads=useMemo(()=>state&&snap?pipelineLeads(state,snap.targets):[],[state,snap]);
  const groups=useMemo(()=>state&&snap?signalGroups(snap.signals,state):[],[state,snap]);
  const suggested=useMemo(()=>state&&snap?suggestTargets(snap.targets,state,groups):[],[state,snap,groups]);
  if(!snap||!state)return <div className="quiet-state"><LoaderCircle size={22} className="spinner"/><p>Chargement du Radar…</p></div>;
  const todo=followUps(leads),totals=pipelineTotals(leads);
  // Une cible suggérée s'ouvre comme une piste pas encore enregistrée.
  const preview=modal?.type==='lead'&&!leads.some(l=>l.id===modal.id)?snap.targets.find(t=>t.id===modal.id):undefined;
  const lead:Lead|undefined=modal?.type==='lead'?leads.find(l=>l.id===modal.id)??(preview&&{...preview,custom:false,entry:{},status:'À qualifier'}):undefined;
  const active=leads.filter(l=>l.status!=='Gagné'&&l.status!=='À exclure').length;
  // Place une cible ou une piste à une étape ; false si la sauvegarde est refusée.
  const setStage=(id:string,status:LeadStatus)=>commit(s=>updateLead(s,id,e=>withStatus(e,status)));
  // Déplacer une carte programme l'action de la nouvelle étape et le dit, pour que rien ne change en silence.
  const move=(id:string,status:LeadStatus)=>{
    const lead=leads.find(l=>l.id===id);
    if(!lead||lead.status===status)return;
    const next=withStatus(lead.entry,status);
    if(setStage(id,status))a.toast(lead.name+' → '+status+(next.nextAction?' · '+next.nextAction+(next.nextDate?' le '+dateLabel(next.nextDate):''):''));
  };

  return <>
    <div className="cockpit-kpis">
      <Kpi label="À faire" value={totals.due} tone={totals.late?'late':totals.due?'risk':'good'} hint={totals.late?totals.late+' en retard':totals.idle?totals.idle+' sans prochaine action':undefined}/>
      <Kpi label="Qui recrute" value={groups.length} onClick={onOffers} hint={snap.lastRun?'scan '+ago(snap.lastRun.startedAt)+(scanNotes[snap.lastRun.status]??''):'jamais scanné'}/>
      <Kpi label="En discussion" value={totals.talking} hint={totals.open+' piste'+(totals.open>1?'s':'')+' ouverte'+(totals.open>1?'s':'')}/>
      <Kpi label="Pipeline" value={euro(totals.openValue)} hint={totals.won?'gagné : '+euro(totals.wonValue):undefined}/>
    </div>
    <div className="radar-cockpit">
      <section className="radar-board" aria-label="Pipeline">
        <header className="radar-board-head"><h2>Pipeline</h2><div className="button-row"><button type="button" className="button secondary small" disabled={scanning||readOnly} onClick={()=>void scan(false)}>{scanning?<LoaderCircle size={14} className="spinner"/>:<RefreshCw size={14}/>}{scanning?'Scan…':'Scanner'}</button><button type="button" className="button primary small" disabled={readOnly} onClick={()=>setModal({type:'add'})}><Plus size={14}/>Piste</button></div></header>
        <div className="radar-columns">{stages.map(stage=>{const items=leads.filter(l=>l.status===stage);return <div key={stage} className={'radar-column'+(over===stage?' over':'')} onDragOver={e=>{if(drag){e.preventDefault();setOver(stage);}}} onDragLeave={()=>setOver(v=>v===stage?'':v)} onDrop={e=>{e.preventDefault();if(drag)move(drag,stage);setDrag('');setOver('');}}>
          <h3>{stage}<small>{items.length}</small></h3>
          {items.map(l=><button type="button" key={l.id} className="lead-card" draggable={!readOnly} onDragStart={e=>{setDrag(l.id);e.dataTransfer.effectAllowed='move';}} onDragEnd={()=>{setDrag('');setOver('');}} onClick={()=>setModal({type:'lead',id:l.id})}>
            <span className="lead-title"><b>{l.name}</b>{l.entry.fit!==undefined&&<i title="Adéquation estimée par Claude">{l.entry.fit}</i>}</span>
            {stage!=='Gagné'&&<small>{l.entry.nextAction||'Sans prochaine action'}</small>}
            <span className="lead-meta"><DueChip entry={l.entry}/>{!!l.entry.value&&<em>{euro(l.entry.value)}</em>}{l.entry.draft&&<Sparkles size={12} aria-label="Message préparé par Claude"/>}{l.entry.owner&&<Avatar person={l.entry.owner} size="tiny"/>}</span>
          </button>)}
        </div>;})}</div>
        {active<5&&suggested.length>0&&<div className="radar-suggest"><h3>Cibles suggérées</h3>{suggested.map(t=><div key={t.id}><button type="button" onClick={()=>setModal({type:'lead',id:t.id})}><b>{t.name}</b><small>{t.kind}</small></button><button type="button" className="icon-button" disabled={readOnly} title="Ajouter au pipeline" aria-label={'Ajouter '+t.name+' au pipeline'} onClick={()=>setStage(t.id,'À contacter')}><Plus size={15}/></button></div>)}</div>}
      </section>
      <aside className="radar-side">
        <section className="panel"><div className="section-head"><h2>À faire</h2></div>
          {todo.length?<div className="radar-list">{todo.slice(0,6).map(f=><button type="button" key={f.lead.id} onClick={()=>setModal({type:'lead',id:f.lead.id})}><div><b>{f.lead.entry.nextAction||'Fixer la prochaine action'}</b><small>{f.lead.name}</small></div><DueChip entry={f.lead.entry}/></button>)}{todo.length>6&&<small className="radar-more">+{todo.length-6}</small>}</div>:<p className="radar-empty">Rien à relancer.</p>}
        </section>
        <section className="panel"><div className="section-head"><h2>Qui recrute</h2><button type="button" className="text-action" onClick={onOffers}>Offres<ArrowUpRight size={14}/></button></div>
          {groups.length?<div className="radar-list signals">{groups.slice(0,5).map(g=>{const top:Signal=g.signals[0];return <div key={g.leadId}><div><b>{g.company}{g.signals.length>1&&<i>{g.signals.length}</i>}</b><small>{offerLine(top)}{link(top.url)&&<a href={link(top.url)} target="_blank" rel="noopener noreferrer" aria-label={'Ouvrir l’offre '+top.title}><ArrowUpRight size={12}/></a>}</small></div><button type="button" className="icon-button" disabled={readOnly} title="Suivre ce studio" aria-label={'Suivre '+g.company} onClick={()=>{if(commit(v=>followGroup(v,g)))a.toast(g.company+' rejoint « À contacter ».');}}><Check size={15}/></button><button type="button" className="icon-button" disabled={readOnly} title="Ignorer" aria-label={'Ignorer '+g.company} onClick={()=>commit(v=>dismissGroup(v,g))}><X size={15}/></button></div>;})}{groups.length>5&&<small className="radar-more">+{groups.length-5}</small>}</div>:<p className="radar-empty">Aucun signal à trier.</p>}
        </section>
      </aside>
    </div>
    {lead&&<LeadModal key={lead.id} lead={lead} preview={!!preview} w={w} readOnly={readOnly} toast={a.toast} onClose={()=>setModal(null)}
      onSave={entry=>{if(commit(s=>updateLead(s,lead.id,()=>entry)))setModal(null);}}
      onRemove={()=>{if(commit(s=>{const tracking={...s.tracking},custom={...s.leads};if(lead.custom){delete tracking[lead.id];delete custom[lead.id];}else{const {status,nextAction,nextDate,...rest}=tracking[lead.id]??{};tracking[lead.id]=rest;}return {...s,tracking,leads:custom};}))setModal(null);}}
      onProject={()=>{
        const existing=w.projects.find(p=>p.id===lead.entry.projectId);
        if(existing){setModal(null);a.openProject(existing.id);return;}
        const project=projectSchema.parse({id:uid(),title:lead.name,client:lead.name,kind:'3D',color:'lime',budget:lead.entry.value??0,externalCosts:0,received:0,deadline:plusDays(today(),30),status:'active',notes:lead.entry.brief??'',link:link(lead.website),demo:false,tasks:[],workflows:[newWorkflow('3d')],leadIds:lead.entry.owner&&w.profiles.some(p=>p.id===lead.entry.owner)?[lead.entry.owner]:[]});
        if(commit(s=>updateLead(s,lead.id,e=>({...e,projectId:project.id})))){setModal(null);(a.draftProject??a.editProject)(project);}
      }}/>}
    {modal?.type==='add'&&<AddLead targets={snap.targets.filter(t=>!leads.some(l=>l.id===t.id))} onClose={()=>setModal(null)}
      onTarget={id=>{if(setStage(id,'À contacter'))setModal({type:'lead',id});}}
      onCustom={name=>{const id='piste-'+uid().slice(0,8);if(commit(s=>updateLead({...s,leads:{...s.leads,[id]:{name,website:'',place:'',kind:'',created:today()}}},id,e=>withStatus(e,'À qualifier'))))setModal({type:'lead',id});}}/>}
  </>;
}

function LeadModal({lead,preview,w,readOnly,toast,onSave,onRemove,onProject,onClose}:{lead:Lead;preview:boolean;w:Workspace;readOnly:boolean;toast:(m:string)=>void;onSave:(entry:TrackingEntry)=>void;onRemove:()=>void;onProject:()=>void;onClose:()=>void}){
  const [e,setE]=useState<TrackingEntry>(()=>({...lead.entry,status:preview?'À contacter':lead.status}));
  const set=<K extends keyof TrackingEntry>(key:K,value:TrackingEntry[K])=>setE(x=>({...x,[key]:value}));
  const project=w.projects.find(p=>p.id===lead.entry.projectId);
  const site=link(lead.website),linkedin=link(lead.linkedin);
  const hasIntel=!!(site||linkedin||lead.entry.fit!==undefined||lead.entry.brief||lead.angle||lead.roles||lead.question||lead.entry.draft);
  // Changer d'étape propose la prochaine action de cette étape, sauf si elle vient d'être saisie ici.
  function submit(){
    if(e.status===lead.status)return onSave(e);
    const proposed=withStatus(lead.entry,e.status!);
    const typed=e.nextAction!==lead.entry.nextAction||e.nextDate!==lead.entry.nextDate;
    onSave({...e,nextAction:typed?e.nextAction:proposed.nextAction,nextDate:typed?e.nextDate:proposed.nextDate});
  }
  return <Modal title={lead.name} subtitle={[lead.kind,lead.place].filter(Boolean).join(' · ')||undefined} onClose={onClose} wide>
    <form onSubmit={ev=>{ev.preventDefault();submit();}}>
      <div className={'lead-layout'+(hasIntel?'':' plain')}>
        {hasIntel&&<div className="lead-intel">
        {(site||linkedin||lead.entry.fit!==undefined)&&<p className="lead-links">{site&&<a href={site} target="_blank" rel="noopener noreferrer">Site<ArrowUpRight size={13}/></a>}{linkedin&&<a href={linkedin} target="_blank" rel="noopener noreferrer">LinkedIn<ArrowUpRight size={13}/></a>}{lead.entry.fit!==undefined&&<span className="tag violet">Adéquation {lead.entry.fit}/100</span>}</p>}
        {(lead.entry.brief||lead.angle)&&<p className="lead-brief">{lead.entry.brief&&<Sparkles size={14}/>}{lead.entry.brief||lead.angle}</p>}
        {!lead.entry.draft&&(lead.roles||lead.question)&&<dl className="lead-hook">{lead.roles&&<><dt>Viser</dt><dd>{lead.roles}</dd></>}{lead.question&&<><dt>Accroche</dt><dd>{lead.question}</dd></>}</dl>}
        {lead.entry.draft&&<div className="lead-draft"><header><span><Sparkles size={14}/>Message proposé</span><button type="button" className="button secondary small" onClick={()=>void navigator.clipboard.writeText(lead.entry.draft!).then(()=>toast('Message copié.'),()=>toast('Copie impossible.'))}><Copy size={13}/>Copier</button></header><p>{lead.entry.draft}</p></div>}
        </div>}
        <div className="form-grid">
        <Field label="Étape"><select disabled={readOnly} value={e.status} onChange={ev=>set('status',ev.target.value as LeadStatus)}>{allStatuses.map(s=><option key={s} value={s}>{s}</option>)}</select></Field>
        <Field label="Valeur estimée (€)"><input type="number" min={0} step={100} disabled={readOnly} value={e.value??''} onChange={ev=>set('value',ev.target.value===''?undefined:Math.max(0,Number(ev.target.value)))}/></Field>
        <Field label="Prochaine action" className="span-two"><input maxLength={280} disabled={readOnly} value={e.nextAction??''} onChange={ev=>set('nextAction',ev.target.value)} placeholder="Relancer, envoyer le devis…"/></Field>
        <Field label="Date"><input type="date" disabled={readOnly} value={e.nextDate??''} onChange={ev=>set('nextDate',ev.target.value)}/></Field>
        <div className="field"><span>Responsable</span><ProfileSelect disabled={readOnly} value={e.owner??''} onChange={id=>set('owner',id)}/></div>
        <Field label="Contact" className="span-two"><input maxLength={400} disabled={readOnly} value={e.contact??''} onChange={ev=>set('contact',ev.target.value)} placeholder="Nom, rôle, e-mail"/></Field>
        <Field label="Notes" className="span-two"><textarea rows={4} maxLength={20000} disabled={readOnly} value={e.notes??''} onChange={ev=>set('notes',ev.target.value)}/></Field>
        </div>
      </div>
      <footer className="modal-footer"><div className="button-row">{!readOnly&&!preview&&<button type="button" className="text-action danger" onClick={onRemove}>Retirer</button>}{!preview&&(project||e.status==='Gagné')&&<button type="button" className="button secondary" disabled={readOnly&&!project} onClick={onProject}>{project?<FolderOpen size={15}/>:<FolderPlus size={15}/>}{project?'Ouvrir le projet':'Créer le projet'}</button>}</div><div className="button-row"><button type="button" className="button secondary" onClick={onClose}>Annuler</button><button type="submit" className="button primary" disabled={readOnly}>{preview?'Ajouter au pipeline':'Enregistrer'}<Check size={16}/></button></div></footer>
    </form>
  </Modal>;
}

function AddLead({targets,onTarget,onCustom,onClose}:{targets:Target[];onTarget:(id:string)=>void;onCustom:(name:string)=>void;onClose:()=>void}){
  const [q,setQ]=useState('');
  const query=q.trim().toLowerCase();
  const found=targets.filter(t=>!query||(t.name+' '+t.kind+' '+t.place).toLowerCase().includes(query)).slice(0,7);
  return <Modal title="Nouvelle piste" onClose={onClose}>
    <label className="input-search"><Search size={16}/><input autoFocus aria-label="Chercher un studio ou saisir un nom" placeholder="Studio, agence, client…" value={q} maxLength={180} onChange={e=>setQ(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&q.trim()&&!found.length){e.preventDefault();onCustom(q.trim());}}}/></label>
    <div className="radar-list picker">{found.map(t=><button type="button" key={t.id} onClick={()=>onTarget(t.id)}><div><b>{t.name}</b><small>{[t.kind,t.place].filter(Boolean).join(' · ')}</small></div><Plus size={15}/></button>)}
      {q.trim()&&!targets.some(t=>t.name.toLowerCase()===query)&&<button type="button" onClick={()=>onCustom(q.trim())}><div><b>Créer « {q.trim()} »</b><small>Piste hors catalogue</small></div><Plus size={15}/></button>}</div>
  </Modal>;
}
