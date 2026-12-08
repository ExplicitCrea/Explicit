'use client';
import { useEffect,useState } from 'react';
import { Copy, LockKeyhole, Plus, Zap } from './icons';
import { Field } from './ui';

type Key={token_hash:string;label:string;created_at:string;last_used_at:string|null};
const day=(v:string)=>new Date(v).toLocaleDateString('fr-FR',{day:'numeric',month:'short',year:'numeric'});

// Personal keys for the Atelier Chrome extension: read-only, revocable, shown once.
export function QuickAccessKeys({agencyId,toast}:{agencyId:string;toast:(message:string)=>void}){
  const [keys,setKeys]=useState<Key[]>([]);const [label,setLabel]=useState('Extension Chrome');const [fresh,setFresh]=useState('');const [busy,setBusy]=useState(false);
  const url='/atelier/api/quick?agency='+encodeURIComponent(agencyId);
  async function load(){try{const r=await fetch(url,{cache:'no-store'});const d=await r.json();if(r.ok)setKeys(d.keys);}catch{}}
  useEffect(()=>{void load();},[agencyId]);
  async function post(body:object){setBusy(true);try{const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const d=await r.json();if(!r.ok)throw new Error(d.error||'Action impossible.');await load();return d;}catch(e){toast((e as Error).message);return null;}finally{setBusy(false);}}
  return <section className="quick-access">
    <h3><Zap size={16}/>Extension Chrome</h3>
    <p className="fineprint">Suis l’avancement, tes tâches et les échéances en un clic depuis Chrome. La clé donne une lecture seule de cette agence, sans budgets, factures ni fichiers.</p>
    <div className="agency-inline-form"><Field label="Nom de l’appareil"><input maxLength={60} value={label} onChange={e=>setLabel(e.target.value)}/></Field><button className="button primary" disabled={busy} onClick={async()=>{const d=await post({action:'create',label});if(d){setFresh(d.key);}}}><Plus size={16}/>Créer une clé</button></div>
    {fresh&&<div className="invite-link-result"><Field label="Ta clé · elle ne sera plus affichée"><input readOnly value={fresh} onFocus={e=>e.target.select()}/></Field><button className="button secondary" onClick={async()=>{try{await navigator.clipboard.writeText(fresh);toast('Clé copiée. Colle-la dans l’extension.');}catch{toast('Sélectionne la clé pour la copier.');}}}><Copy size={15}/>Copier</button><small>Colle-la dans l’extension Atelier, puis ferme ce panneau.</small></div>}
    {keys.length>0&&<div className="invitation-history">{keys.map(k=><div key={k.token_hash}><span><b>{k.label}</b><small>Créée le {day(k.created_at)} · {k.last_used_at?'utilisée le '+day(k.last_used_at):'jamais utilisée'}</small></span><button className="text-action danger" disabled={busy} onClick={()=>void post({action:'revoke',hash:k.token_hash})}>Révoquer</button></div>)}</div>}
    <div className="private-agency-note"><LockKeyhole size={18}/><p>Révoque une clé si un ordinateur est perdu ou partagé. Une clé cesse de fonctionner si tu quittes l’agence.</p></div>
  </section>;
}
