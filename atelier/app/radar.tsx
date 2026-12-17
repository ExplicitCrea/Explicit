'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {Radar,Network,Users,BriefcaseBusiness,ChartNoAxesCombined,FileText,Download,RefreshCw,Cloud,CloudOff,LoaderCircle,Gauge} from 'lucide-react';
import {RadarCockpit,type RadarSync} from './radar-cockpit';
import {AssistantChip,AssistantModal,useAssistant} from './assistant';
import type {Workspace} from '../lib/studio';
import type {ViewActions} from './views';

// Le cockpit (pipeline, à faire, offres) est natif. Les autres outils restent
// ceux de l'interface historique du Radar, chargés dans un cadre.
// Trois onglets pour le quotidien ; les outils d'analyse restent à droite, en icônes.
const views=[{id:'cockpit',label:'Cockpit',icon:Gauge,extra:false},{id:'list',label:'Cibles',icon:Users,extra:false},{id:'jobs',label:'Offres',icon:BriefcaseBusiness,extra:false},{id:'map',label:'Toile',icon:Network,extra:true},{id:'audit',label:'Analyse',icon:ChartNoAxesCombined,extra:true},{id:'report',label:'Rapport',icon:FileText,extra:true},{id:'scanner',label:'Scanner',icon:Radar,extra:true}] as const;
type RadarView=typeof views[number]['id'];
export function RadarHub({agencyId,theme,readOnly,onPendingChange,w,a}:{agencyId:string;theme:'light'|'dark';readOnly:boolean;onPendingChange:(value:boolean)=>void;w:Workspace;a:ViewActions}){
 const [view,setView]=useState<RadarView>('cockpit'),[version,setVersion]=useState(0),[status,setStatus]=useState<RadarSync>('loading'),[error,setError]=useState(''),[pending,setPending]=useState(false),[claude,setClaude]=useState(false);
 const frame=useRef<HTMLIFrameElement>(null);
 const assistant=useAssistant(agencyId);
 const page=view==='scanner'?'scanner.html':view==='report'?'investment-report.html':'index.html';
 const src='/atelier/api/radar/ui/'+page+'?'+new URLSearchParams({agency:agencyId,theme,view}).toString();
 const onSync=useCallback((next:RadarSync,waiting:boolean,message='')=>{setStatus(next);setPending(waiting);onPendingChange(waiting);setError(message.slice(0,400));},[onPendingChange]);
 const native=view==='cockpit';
 // Le cadre se recharge quand son adresse change (vue, thème) ; le cockpit natif, lui, garde son état d'un thème à l'autre.
 const reloadKey=native?'':src;
 useEffect(()=>{setStatus('loading');setError('');},[view,reloadKey,version]);
 useEffect(()=>{function message(event:MessageEvent){if(event.origin!==window.location.origin||event.source!==frame.current?.contentWindow||event.data?.type!=='atelier:radar')return;if(!['saved','saving','error'].includes(event.data.status))return;onSync(event.data.status,event.data.pending===true,typeof event.data.message==='string'?event.data.message:'');}window.addEventListener('message',message);return()=>window.removeEventListener('message',message);},[onSync]);
 function backup(){frame.current?.contentWindow?.postMessage({type:'atelier:radar:export'},window.location.origin);}
 return <section className="radar-hub"><div className="page-heading"><div><h1>Radar</h1></div><div className="button-row"><span className={'radar-sync '+status} role="status">{status==='saved'?<Cloud size={15}/>:status==='error'?<CloudOff size={15}/>:<LoaderCircle size={15} className="spinner"/>}{status==='saved'?'Enregistré':status==='error'?pending?'À enregistrer':'À vérifier':status==='saving'?'Enregistrement…':'Chargement…'}</span><AssistantChip state={assistant.state} onClick={()=>setClaude(true)}/>{!native&&<button className="icon-button" title="Exporter le suivi partagé" aria-label="Exporter le suivi Radar" onClick={()=>void backup()}><Download size={18}/></button>}<button className="icon-button" disabled={pending} title={pending?'Sauvegarde en cours':'Actualiser Radar'} aria-label="Actualiser Radar" onClick={()=>{setVersion(v=>v+1);void assistant.refresh();}}><RefreshCw size={17}/></button></div></div>
 <nav className="radar-nav" aria-label="Outils Radar">{views.map((item,i)=><button key={item.id} disabled={pending} title={item.label} className={(view===item.id?'selected':'')+(item.extra?' extra':'')+(item.extra&&!views[i-1].extra?' first-extra':'')} aria-current={view===item.id?'page':undefined} onClick={()=>setView(item.id)}><item.icon size={17}/><span>{item.label}</span></button>)}</nav>
 {error&&<div className="info-banner radar-error" role="alert"><CloudOff size={18}/><span>{error}</span><button className="text-action" onClick={()=>native?setVersion(v=>v+1):frame.current?.contentWindow?.postMessage({type:'atelier:radar:retry'},window.location.origin)}>{native?'Actualiser':'Réessayer'}</button></div>}
 {native?<RadarCockpit key={agencyId+':'+version} agencyId={agencyId} readOnly={readOnly} w={w} a={a} onSync={onSync} onOffers={()=>setView('jobs')}/>
  :<iframe key={agencyId+':'+version} ref={frame} className="radar-frame" title={'Radar · '+views.find(v=>v.id===view)?.label} src={src}/>}
 {claude&&<AssistantModal agencyId={agencyId} state={assistant.state} readOnly={readOnly} refresh={assistant.refresh} toast={a.toast} onClose={()=>setClaude(false)}/>}
 </section>;
}
