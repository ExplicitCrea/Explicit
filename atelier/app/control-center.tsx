'use client';
import {useState} from 'react';
import {BookOpen,Plus,Search,ArrowUpRight,Check,FileText,FolderOpen,Presentation,Trash2,Link2} from 'lucide-react';
import {allTasks,taskAssignees,dateLabel,statusLabels,toggleStep,uid,bibleEntrySchema,bibleCategories,type Task,type Workspace,type BibleEntry} from '../lib/studio';
import {updateProjectTask} from '../lib/production-actions';
import {Due,Empty,Tag,Modal,Field,StatusDot} from './ui';
import type {ViewActions} from './views';
// Mon travail : mes éléments triés par échéance. Mes étapes se valident d'un clic.
export function MyWork({w,a,profileId}:{w:Workspace;a:ViewActions;profileId:string}){
 const [filter,setFilter]=useState('open');
 const assigned=allTasks(w).filter(({task})=>taskAssignees(task).includes(profileId)||task.steps.some(s=>s.assignee===profileId));
 // « À faire » : ce dont je suis responsable, ou une étape qu'il me reste. Mes étapes déjà validées n'y traînent pas.
 const pending=(task:Task)=>task.status!=='done'&&(taskAssignees(task).includes(profileId)||task.steps.some(s=>s.assignee===profileId&&!s.done));
 const tasks=assigned.filter(({task})=>filter==='all'||(filter==='done'?!pending(task):pending(task))).sort((a,b)=>(a.task.deadline||a.project.deadline).localeCompare(b.task.deadline||b.project.deadline));
 // Dernière étape validée : gardée telle quelle pour pouvoir annuler un clic de trop.
 const [undo,setUndo]=useState<{projectId:string;task:Task;label:string}|null>(null);
 const replace=(projectId:string,taskId:string,fn:(t:Task)=>Task)=>a.change(x=>({...x,projects:x.projects.map(p=>p.id===projectId?updateProjectTask(p,taskId,fn):p)}));
 const validate=(projectId:string,task:Task,stepId:string,label:string)=>{if(replace(projectId,task.id,t=>toggleStep(t,stepId))!==false)setUndo({projectId,task,label});};
 const restore=()=>{if(undo&&replace(undo.projectId,undo.task.id,()=>undo.task)!==false)setUndo(null);};
 return <><div className="page-heading"><h1>Mon travail</h1><div className="segmented">{[['open','À faire'],['done','Terminées'],['all','Toutes']].map(([v,l])=><button key={v} className={v===filter?'selected':''} onClick={()=>setFilter(v)}>{l}{v===filter&&<span>{tasks.length}</span>}</button>)}</div></div>
 {undo&&<div className="undo-bar" role="status"><Check size={14}/><span>{undo.label} validé · {undo.task.title}</span><button className="text-action" onClick={restore}>Annuler</button></div>}
 {tasks.length?<div className="my-work-list">{tasks.map(({task:t,project:p})=>{
  const due=t.deadline||p.deadline,steps=t.steps.filter(s=>s.assignee===profileId&&!s.done);
  return <article key={t.id}><StatusDot status={t.status} assignees={taskAssignees(t)}/>
   <button className="my-work-title" onClick={()=>a.openProject(p.id)}><b>{t.title}</b><small>{p.title}{t.scene?' · '+t.scene:''}</small></button>
   {steps.length>0&&<div className="my-steps">{steps.slice(0,3).map(s=><button key={s.id} disabled={a.readOnly} title={'Valider l’étape '+s.label} onClick={()=>validate(p.id,t,s.id,s.label)}><Check size={12}/>{s.label}</button>)}{steps.length>3&&<small>+{steps.length-3}</small>}</div>}
   {t.status!=='done'&&<Due date={due}/>}<Tag tone={t.status}>{statusLabels[t.status]}</Tag>
   <button className="icon-button" aria-label={'Modifier '+t.title} onClick={()=>a.editTask(p.id,t)}><ArrowUpRight size={17}/></button></article>;})}</div>
  :<p className="radar-empty">{filter==='done'?'Rien de terminé.':'Rien à faire.'}</p>}</>;
}
const categories=bibleCategories;
export function GraphicBible({w,a}:{w:Workspace;a:ViewActions}){
 const [q,setQ]=useState(''),[category,setCategory]=useState<BibleEntry['category']|'Toutes'>('Toutes'),[entry,setEntry]=useState<BibleEntry|null>(null),[editing,setEditing]=useState(false);
 const entries=w.bible.filter(e=>(category==='Toutes'||e.category===category)&&(e.title+' '+e.content+' '+e.category).toLowerCase().includes(q.toLowerCase()));
 function add(){setEntry({id:uid(),title:'',category:category==='Toutes'?'Direction artistique':category,projectId:'',content:'',links:[],updatedAt:new Date().toISOString()});setEditing(true);}
 return <>
  <div className="page-heading"><h1>Bible graphique</h1><button className="button primary" disabled={a.readOnly||w.bible.length>=200} onClick={add}><Plus size={16}/>Fiche</button></div>
  <div className="toolbar"><select aria-label="Catégorie de la bible" value={category} onChange={e=>setCategory(e.target.value as BibleEntry['category']|'Toutes')}><option>Toutes</option>{categories.map(c=><option key={c}>{c}</option>)}</select><label className="input-search"><Search size={16}/><input aria-label="Rechercher dans la bible" placeholder="Une règle, un style…" value={q} onChange={e=>setQ(e.target.value)}/></label></div>
  {category==='Toutes'&&!q.trim()&&<nav className="bible-folders" aria-label="Rubriques de la bible">{categories.map(c=>{const count=w.bible.filter(e=>e.category===c).length;return <button key={c} className="bible-folder" onClick={()=>setCategory(c)}><FolderOpen size={21}/><span><b>{c}</b><small>{count} fiche{count>1?'s':''}</small></span><ArrowUpRight size={16}/></button>;})}</nav>}
  {category!=='Toutes'&&<div className="bible-breadcrumb"><button className="text-action" onClick={()=>setCategory('Toutes')}><BookOpen size={15}/>Bible</button><span aria-hidden="true">/</span><h2>{category}</h2></div>}
  {entries.length?<div className="bible-grid">{entries.map(e=><button key={e.id} className="bible-card" onClick={()=>{setEntry(e);setEditing(false);}}><BookOpen size={23}/><Tag>{e.category}</Tag><h2>{e.title}</h2><p>{e.content.slice(0,220)}</p><small>{w.projects.find(p=>p.id===e.projectId)?.title||'Commun à l’agence'} · {dateLabel(e.updatedAt.slice(0,10))}</small></button>)}</div>:<Empty title={q.trim()?'Aucune fiche trouvée':'Aucune fiche'}>{!a.readOnly&&!q.trim()&&<button className="button primary" disabled={w.bible.length>=200} onClick={add}><Plus size={16}/>Ajouter une fiche</button>}</Empty>}
  {entry&&<BibleSheet key={entry.id+(editing?'edit':'read')} entry={entry} editing={editing} w={w} a={a} onEdit={()=>setEditing(true)} onClose={()=>setEntry(null)}/>}
 </>;
}
function BibleSheet({entry,editing,w,a,onEdit,onClose}:{entry:BibleEntry;editing:boolean;w:Workspace;a:ViewActions;onEdit:()=>void;onClose:()=>void}){
 const [value,setValue]=useState(entry),[error,setError]=useState('');
 const patch=(p:Partial<BibleEntry>)=>setValue(v=>({...v,...p}));
 async function save(){const parsed=bibleEntrySchema.safeParse({...value,updatedAt:new Date().toISOString()});if(!parsed.success){setError('Renseigne un titre, un contenu et des liens http(s) valides.');return;}if(a.change(x=>({...x,bible:x.bible.some(e=>e.id===value.id)?x.bible.map(e=>e.id===value.id?parsed.data:e):[...x.bible,parsed.data]}))===false)return;try{await a.ensureSaved?.();onClose();a.toast('Fiche enregistrée.');}catch(e){setError((e as Error).message);}}
 return <Modal title={editing?'Fiche de la bible':entry.title} subtitle={entry.category} onClose={onClose} wide>{error&&<p className="wizard-error" role="alert">{error}</p>}{editing?<form onSubmit={e=>{e.preventDefault();void save();}}><Field label="Titre"><input required maxLength={180} value={value.title} onChange={e=>patch({title:e.target.value})}/></Field><div className="form-grid"><Field label="Catégorie"><select value={value.category} onChange={e=>patch({category:e.target.value as BibleEntry['category']})}>{categories.map(c=><option key={c}>{c}</option>)}</select></Field><Field label="Périmètre"><select value={value.projectId} onChange={e=>patch({projectId:e.target.value})}><option value="">Toute l’agence</option>{w.projects.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}</select></Field></div><Field label="Règles, références et méthode"><textarea required rows={12} maxLength={20000} value={value.content} onChange={e=>patch({content:e.target.value})}/></Field>{value.links.map((l,i)=><div className="bible-link-edit" key={i}><input aria-label={'Nom du lien '+(i+1)} required placeholder="Nom du lien" maxLength={120} value={l.label} onChange={e=>patch({links:value.links.map((v,j)=>j===i?{...v,label:e.target.value}:v)})}/><input aria-label={'Adresse du lien '+(i+1)} required type="url" placeholder="https://…" value={l.url} onChange={e=>patch({links:value.links.map((v,j)=>j===i?{...v,url:e.target.value}:v)})}/><button className="icon-button" type="button" aria-label={'Retirer le lien '+(i+1)} onClick={()=>patch({links:value.links.filter((_,j)=>j!==i)})}><Trash2 size={16}/></button></div>)}<button className="text-action" type="button" disabled={value.links.length>=20} onClick={()=>patch({links:[...value.links,{label:'',url:''}]})}><Link2 size={15}/>Ajouter une référence</button><footer className="modal-footer"><button type="button" className="button secondary" onClick={onClose}>Fermer</button><button className="button primary" disabled={a.readOnly} type="submit"><Check size={15}/>Enregistrer</button></footer></form>:<><div className="bible-content">{entry.content}</div><div className="bible-reference-list">{entry.links.map((l,i)=><a key={i} href={l.url} target="_blank" rel="noopener noreferrer"><Link2 size={15}/>{l.label}<ArrowUpRight size={15}/></a>)}</div>{!a.readOnly&&<footer className="modal-footer"><button className="button primary" onClick={onEdit}>Modifier</button></footer>}</>}</Modal>;
}
