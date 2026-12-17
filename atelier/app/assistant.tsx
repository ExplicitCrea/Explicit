'use client';
import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Sparkles, Trash2 } from 'lucide-react';
import type { AssistantJob } from '../lib/assistant';
import { Modal } from './ui';

// Claude travaille pour Atelier avec l'abonnement de l'équipe : Atelier ne
// contacte aucune IA. Ce panneau sert à le brancher et à voir son passage.
export type AssistantState={connected:boolean;lastSeen:string;keys:{token_hash:string;label:string;created_at:string;last_used_at:string|null}[];jobs:AssistantJob[]};
const api=(agencyId:string)=>'/atelier/api/assistant?agency='+encodeURIComponent(agencyId);
export function ago(iso:string){
  const minutes=Math.round((Date.now()-Date.parse(iso))/60000);
  if(!Number.isFinite(minutes))return '';
  if(minutes<2)return 'à l’instant';
  if(minutes<60)return 'il y a '+minutes+' min';
  if(minutes<48*60)return 'il y a '+Math.round(minutes/60)+' h';
  return 'il y a '+Math.round(minutes/1440)+' j';
}
export async function assistantAction(agencyId:string,body:Record<string,unknown>){
  const response=await fetch(api(agencyId),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.error||'Action indisponible.');
  return data;
}
export function useAssistant(agencyId:string|undefined){
  const [state,setState]=useState<AssistantState|null>(null);
  const refresh=useCallback(async()=>{
    if(!agencyId)return;
    try{const response=await fetch(api(agencyId),{cache:'no-store'});if(response.ok)setState(await response.json());}catch{}
  },[agencyId]);
  useEffect(()=>{void refresh();},[refresh]);
  return {state,refresh};
}
// Passé il y a plus d'un jour et demi : la routine quotidienne ne tourne sans doute plus.
export const stale=(state:AssistantState|null)=>!!state?.connected&&!!state.lastSeen&&Date.now()-Date.parse(state.lastSeen)>36*3600*1000;
export function AssistantChip({state,onClick}:{state:AssistantState|null;onClick:()=>void}){
  const waiting=state?.jobs.filter(j=>j.status==='pending').length??0;
  return <button type="button" className={'assistant-chip'+(state?.connected?' on':'')+(stale(state)?' stale':'')} onClick={onClick} title={stale(state)?'Claude n’est pas passé depuis plus d’un jour':'Claude, sur l’abonnement de l’équipe'}><Sparkles size={14}/>{!state?'Claude':state.connected?'Claude · '+(state.lastSeen?ago(state.lastSeen):'jamais passé'):'Brancher Claude'}{waiting>0&&<small>{waiting}</small>}</button>;
}
function CopyLine({text,toast,secret=false}:{text:string;toast:(m:string)=>void;secret?:boolean}){
  return <div className="copy-line"><code>{secret?text.slice(0,8)+'…'+text.slice(-4):text}</code><button type="button" className="button secondary small" onClick={()=>void navigator.clipboard.writeText(text).then(()=>toast('Copié.'),()=>toast('Copie impossible.'))}><Copy size={13}/>Copier</button></div>;
}
const jobLabels:Record<AssistantJob['status'],string>={pending:'En attente',done:'Prêt',applied:'Appliqué',failed:'Échec'};
const jobTones:Record<AssistantJob['status'],string>={pending:'todo',done:'good',applied:'done',failed:'blocked'};
export function AssistantModal({agencyId,state,readOnly,refresh,toast,onClose}:{agencyId:string;state:AssistantState|null;readOnly:boolean;refresh:()=>Promise<void>;toast:(m:string)=>void;onClose:()=>void}){
  const [key,setKey]=useState(''),[busy,setBusy]=useState(false),[setup,setSetup]=useState(false);
  const address=typeof window==='undefined'?'':window.location.origin+'/atelier';
  async function run(body:Record<string,unknown>){
    setBusy(true);
    try{const data=await assistantAction(agencyId,body);if(typeof data.key==='string')setKey(data.key);await refresh();}
    catch(e){toast(e instanceof Error?e.message:'Action indisponible.');}
    finally{setBusy(false);}
  }
  const jobs=state?.jobs.filter(j=>j.status!=='applied').slice(0,6)??[];
  // Une fois branché, les étapes d'installation se replient : on voit d'abord l'état.
  const showSetup=!state?.connected||!!key||setup;
  return <Modal title="Claude" subtitle={state?.connected?'Branché · '+(state.lastSeen?'dernier passage '+ago(state.lastSeen):'pas encore passé'):'Sur ton abonnement, sans facturation au jeton.'} onClose={onClose}>
    {stale(state)&&<p className="inline-warning">Pas de passage depuis plus d’un jour : relance la routine ou programme-la chaque matin.</p>}
    {showSetup&&<ol className="assistant-steps">
      <li><b>Clé</b>{key?<><CopyLine text={key} toast={toast} secret/><small>Visible une seule fois.</small></>:<button type="button" className="button primary small" disabled={busy||readOnly} onClick={()=>void run({action:'key',label:'Claude'})}><Check size={14}/>Créer une clé</button>}</li>
      <li><b>Connexion</b><CopyLine text="node scripts/agent.mjs login" toast={toast}/><small>Dans le dossier atelier. Adresse : {address}</small></li>
      <li><b>Routine</b><CopyLine text="Lis agent/ROUTINE.md et fais la routine Atelier." toast={toast}/><small>À donner à Claude, ou à programmer chaque matin.</small></li>
    </ol>}
    {(state?.keys.length??0)>0&&<div className="assistant-list">{state!.keys.map(k=><div key={k.token_hash}><span><b>{k.label}</b><small>{k.last_used_at?'utilisée '+ago(k.last_used_at):'jamais utilisée'}</small></span><button type="button" className="text-action danger" disabled={busy||readOnly} onClick={()=>void run({action:'revoke',hash:k.token_hash})}><Trash2 size={13}/>Révoquer</button></div>)}</div>}
    {jobs.length>0&&<div className="assistant-list">{jobs.map(j=><div key={j.id}><span><b>{j.title}</b><small>{j.status==='failed'||j.error?j.error||'Analyse refusée':'Analyse du brief'}</small></span><span className={'tag '+jobTones[j.status]}>{jobLabels[j.status]}</span></div>)}</div>}
    <footer className="modal-footer">{showSetup?<span/>:<button type="button" className="text-action" onClick={()=>setSetup(true)}>Brancher un autre poste</button>}<button type="button" className="button secondary" onClick={onClose}>Fermer</button></footer>
  </Modal>;
}
