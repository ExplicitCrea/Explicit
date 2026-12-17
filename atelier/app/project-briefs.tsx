'use client';
import {stageAnalysisPDF} from '../lib/brief-upload';
import {useEffect,useMemo,useRef,useState,type DragEvent} from 'react';
import {ArrowRight,Check,ChevronDown,FileText,Image as ImageIcon,LoaderCircle,Plus,Scissors,Trash2,Upload,X,Sparkles,Layers3} from './icons';
import {uid,type Project} from '../lib/studio';
import {attachBrief,linkBriefScenes,briefPlanSummary,sceneBriefModules,updateBriefModule} from '../lib/brief-layout';
import {briefDocumentSchema,projectFileURL,type BriefDocument,type BriefImage,type BriefModule} from '../lib/brief-types';
import {extractBriefPdf,type ExtractedBrief} from '../lib/brief-pdf';
import {validateSceneAnalysis} from '../lib/brief-analysis';
import {recomposeBrief,prepareDetectedBrief} from '../lib/brief-recompose';
import {cleanupBriefFiles,uploadBrief} from '../lib/brief-upload';
import {Empty,Field,IconButton,Modal,Tag} from './ui';
import type {ViewActions} from './views';
import {assistantAction,useAssistant} from './assistant';
import {applySceneAnalysis} from '../lib/brief-reanalysis';
const sameImage=(a:BriefImage,b:BriefImage)=>a.fileId===b.fileId&&a.page===b.page&&a.kind===b.kind;
function linkedByDefault(draft:ExtractedBrief,project:Project):ExtractedBrief{return {...draft,modules:linkBriefScenes(draft.modules,project)};}
export function ProjectBriefs({project,a,onImported}:{project:Project;a:ViewActions;onImported?:()=>void}){
 const [file,setFile]=useState<File|null>(null);const [drag,setDrag]=useState(false);const [query,setQuery]=useState('');const [removing,setRemoving]=useState('');
 const agency=a.agencyId||'';const changeDoc=(id:string,fn:(d:BriefDocument)=>BriefDocument)=>a.change(w=>({...w,projects:w.projects.map(p=>p.id===project.id?{...p,briefs:p.briefs.map(d=>d.id===id?fn(d):d)}:p)}));
 async function clearFiles(ids:string[]){if(!a.ensureSaved)return;try{await a.ensureSaved();await cleanupBriefFiles([...new Set(ids)],agency);}catch{a.toast('Le retrait des fichiers attend l’enregistrement du projet.');}}
 async function removeDoc(doc:BriefDocument){if(a.change(w=>({...w,projects:w.projects.map(p=>p.id===project.id?{...p,briefs:p.briefs.filter(d=>d.id!==doc.id)}:p)}))===false)return;setRemoving('');await clearFiles([doc.fileId,...doc.modules.flatMap(m=>m.images.map(im=>im.fileId))]);}
 const drop=(e:DragEvent)=>{e.preventDefault();setDrag(false);if(project.briefs.length>=20)return a.toast('20 PDF maximum par projet.');if(!a.readOnly&&e.dataTransfer.files[0])setFile(e.dataTransfer.files[0]);};
 // Claude (abonnement de l'équipe) rédige les fiches de scène : on lui confie le brief, puis on applique son analyse d'un clic.
 const assistant=useAssistant(agency||undefined);const [working,setWorking]=useState('');
 async function askClaude(doc:BriefDocument){setWorking(doc.id);try{await a.ensureSaved?.();await assistantAction(agency,{action:'request',projectId:project.id,documentId:doc.id});await assistant.refresh();a.toast('Confié à Claude : fiches prêtes à son prochain passage.');}catch(e){a.toast(e instanceof Error?e.message:'Demande impossible.');}finally{setWorking('');}}
 async function applyClaude(doc:BriefDocument,jobId:string){setWorking(doc.id);
  try{
   const {analysis}=await assistantAction(agency,{action:'output',id:jobId});const checked=validateSceneAnalysis(analysis,doc.pageCount);let counts={created:0,linked:0};
   const done=a.change(w=>({...w,projects:w.projects.map(p=>{if(p.id!==project.id||!p.briefs.some(d=>d.id===doc.id))return p;const applied=applySceneAnalysis(p,doc.id,checked);counts=applied;return applied.project;})}));
   if(done===false)throw new Error('Analyse non appliquée. Vérifie la capacité du projet.');
   await a.ensureSaved?.();await assistantAction(agency,{action:'applied',id:jobId});await assistant.refresh();
   a.toast('Fiches rédigées par Claude'+(counts.created?' · '+counts.created+' scène(s) ajoutée(s)':'')+'.');
  }catch(e){a.toast(e instanceof Error?e.message:'Analyse indisponible.');}finally{setWorking('');}
 }
 function claude(doc:BriefDocument){
  if(a.readOnly||!assistant.state?.connected)return null;
  const job=assistant.state.jobs.find(j=>j.input.documentId===doc.id&&j.status!=='applied'),busy=working===doc.id;
  if(job?.status==='done')return <button type="button" className="button primary small" disabled={busy} onClick={()=>void applyClaude(doc,job.id)}><Sparkles size={14}/>Appliquer l’analyse</button>;
  if(job?.status==='pending')return <span className="tag violet" title="Claude traitera ce brief à son prochain passage">Claude · en attente</span>;
  return <button type="button" className="button secondary small" disabled={busy} title={job?.status==='failed'?'Dernier essai refusé : '+job.error:'Faire rédiger les fiches de scène par Claude'} onClick={()=>void askClaude(doc)}><Sparkles size={14}/>{job?.status==='failed'?'Relancer Claude':'Claude'}</button>;
 }
 return <section className="project-briefs"><div className="brief-toolbar"><h2>Brief et PDF <span>{project.briefs.length}</span></h2><label className="input-search"><FileText size={15}/><input aria-label="Rechercher dans les briefs" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Trouver une scène…"/></label></div>
 <label className={'brief-drop '+(drag?'dragging':'')+(a.readOnly?' read-only':'')} onDragOver={e=>{e.preventDefault();if(!a.readOnly)setDrag(true);}} onDragLeave={()=>setDrag(false)} onDrop={drop}><Upload size={23}/><span><b>{a.readOnly?'Briefs du projet':'Glisse un PDF'}</b><small>PDF → scènes → plan de production</small></span><span className="brief-drop-limit">25 Mo · 120 pages</span><input type="file" accept="application/pdf,.pdf" disabled={a.readOnly||project.briefs.length>=20} onChange={e=>{const next=e.target.files?.[0];if(next)setFile(next);e.target.value='';}}/></label>
 {project.briefs.map(doc=>{const modules=doc.modules.filter(m=>(m.sceneRef+' '+m.title+' '+m.text).toLowerCase().includes(query.toLowerCase()));return <section className="brief-document" key={doc.id}><header><FileText size={20}/><div><h3>{doc.name}</h3><small>{doc.pageCount} pages · {briefPlanSummary(project,doc.modules).scenes} scènes</small></div>{claude(doc)}<a className="button secondary small" href={projectFileURL(doc.fileId,agency,true)}><FileText size={14}/>PDF</a><IconButton disabled={a.readOnly} label="Retirer le PDF et ses modules, en conservant les scènes" className="danger" onClick={()=>setRemoving(removing===doc.id?'':doc.id)}><Trash2 size={16}/></IconButton></header>{removing===doc.id&&<div className="profile-remove-confirm"><span>Retirer ce brief ? Les scènes et leurs validations sont conservées.</span><button className="button secondary small" onClick={()=>setRemoving('')}>Annuler</button><button className="button primary small" onClick={()=>void removeDoc(doc)}>Retirer</button></div>}
 <div className="brief-saved-warnings">{doc.warnings.length>0&&<details className="import-warnings"><summary>{doc.warnings.length} points à vérifier</summary>{doc.warnings.map((warning,i)=><p key={i}>{warning}</p>)}</details>}</div><div className="brief-modules">{modules.map(m=><ModuleCard key={m.id} module={m} modules={doc.modules} project={project} allowNew readOnly={a.readOnly} urlFor={id=>projectFileURL(id,agency)} onChange={next=>a.change(w=>({...w,projects:w.projects.map(p=>p.id===project.id?updateBriefModule(p,doc.id,next):p)}))} onRemove={doc.modules.length>1?()=>{if(changeDoc(doc.id,d=>({...d,modules:d.modules.filter(v=>v.id!==m.id)}))!==false)void clearFiles(m.images.map(im=>im.fileId));}:undefined} onMove={(im,to)=>changeDoc(doc.id,d=>({...d,modules:d.modules.map(v=>v.id===m.id?{...v,images:v.images.filter(x=>!sameImage(x,im))}:v.id===to?{...v,images:[...v.images,im]}:v)}))} onRemoveImage={im=>{if(changeDoc(doc.id,d=>({...d,modules:d.modules.map(v=>v.id===m.id?{...v,images:v.images.filter(x=>!sameImage(x,im))}:v)}))!==false)void clearFiles([im.fileId]);}}/>)}</div>{!modules.length&&<p className="fineprint">Aucun module pour cette recherche.</p>}</section>;})}
 {file&&<BriefImportModal file={file} project={project} a={a} onClose={()=>setFile(null)} onImported={()=>{setFile(null);onImported?.();}} onFile={setFile}/>}</section>;
}
export function BriefImportModal({file,project,a,onClose,onFile,onImported}:{file:File;project:Project;a:ViewActions;onClose:()=>void;onFile:(f:File)=>void;onImported?:()=>void}){
 const [draft,setDraft]=useState<ExtractedBrief|null>(null),[busy,setBusy]=useState('Lecture du PDF…'),[error,setError]=useState(''),[notice,setNotice]=useState(''),[sending,setSending]=useState(false),[canAnalyze,setCanAnalyze]=useState(false),[method,setMethod]=useState<'local'|'ai'>('local');
 const controller=useRef<AbortController|null>(null),mounted=useRef(true),original=useRef<ExtractedBrief|null>(null),claude=useRef(false);
 const params=new URLSearchParams({agency:a.agencyId||'',project:project.id});
 async function analyze(source:ExtractedBrief,signal:AbortSignal){
  setBusy('Analyse du document entier et rédaction des scènes…');
  const stagedId=await stageAnalysisPDF(file,project.id,a.agencyId||'',signal);let data:any;try{const response=await fetch('/atelier/api/brief-analysis?'+params,{method:'POST',headers:{'Content-Type':'application/json','x-pdf-pages':String(source.pageCount)},body:JSON.stringify({fileId:stagedId}),signal});data=await response.json();if(!response.ok)throw new Error(data.error||'L’analyse IA n’a pas abouti.');}finally{void fetch('/atelier/api/project-files?'+new URLSearchParams({id:stagedId,agency:a.agencyId||''}),{method:'DELETE'}).catch(()=>{});}
  const analysis=validateSceneAnalysis(data,source.pageCount);if(signal.aborted)return;
  setDraft(linkedByDefault(recomposeBrief(source,analysis),project));setMethod('ai');setNotice('');
 }
 useEffect(()=>{
  const c=new AbortController();controller.current=c;mounted.current=true;original.current=null;setDraft(null);setError('');setNotice('');setMethod('local');setCanAnalyze(false);setBusy('Lecture du PDF…');
  void (async()=>{
   await a.ensureSaved?.();
   const readiness=fetch('/atelier/api/brief-analysis?'+new URLSearchParams({agency:a.agencyId||'',project:project.id}),{signal:c.signal,cache:'no-store'}).then(async r=>r.ok?await r.json():null).catch(()=>null);
   const source=await extractBriefPdf(file,s=>{if(mounted.current)setBusy(s);},c.signal);if(c.signal.aborted)return;
   if(project.briefs.some(d=>d.fingerprint===source.fingerprint))throw new Error('Ce PDF est déjà dans ce projet.');
   original.current=source;setDraft(prepareDetectedBrief(source,project));const ready:any=await readiness;if(c.signal.aborted)return;
   setCanAnalyze(!!ready?.configured);claude.current=!!ready?.claude;
   if(ready?.configured){try{await analyze(source,c.signal);}catch(e){if(!c.signal.aborted)setNotice((e instanceof Error?e.message:'Analyse IA indisponible.')+' Le découpage repéré dans le PDF reste disponible.');}}
   else setNotice(ready?.claude?'Scènes repérées. Claude rédigera les fiches à son prochain passage.':'Scènes repérées dans le PDF : titres, texte source et images.');
  })().catch(e=>{if(!c.signal.aborted&&mounted.current)setError(e.name==='PasswordException'?'Déverrouille ce PDF avant de l’importer.':e.name==='InvalidPDFException'?'Ce PDF est invalide ou endommagé.':e.message||'Lecture du PDF impossible.');}).finally(()=>{if(mounted.current&&!c.signal.aborted)setBusy('');});
  return()=>{mounted.current=false;controller.current?.abort();c.abort();};
 },[file]);
 const urls=useMemo(()=>new Map([...(draft?.visuals.values()||[])].map(v=>[v.id,URL.createObjectURL(v.blob)])),[draft?.visuals]);useEffect(()=>()=>{for(const url of urls.values())URL.revokeObjectURL(url);},[urls]);
 const summary=briefPlanSummary(project,draft?.modules||[]);
 function close(){controller.current?.abort();onClose();}
 async function retryAnalysis(){if(!original.current||busy||sending)return;const c=new AbortController();controller.current=c;setError('');try{await analyze(original.current,c.signal);}catch(e){if(!c.signal.aborted)setNotice(e instanceof Error?e.message:'Analyse IA indisponible.');}finally{if(mounted.current&&!c.signal.aborted)setBusy('');}}
 async function save(){if(!draft||sending||busy||!a.agencyId||a.readOnly)return;const uploaded:string[]=[];let accepted=false;setSending(true);setError('');const c=new AbortController();controller.current=c;
  try{
   if(summary.conflicts.length)throw new Error('Choisis la scène à relier pour : '+summary.conflicts.join(', '));
   await a.ensureSaved?.();
   const document=briefDocumentSchema.parse(await uploadBrief(draft,project.id,a.agencyId,setBusy,c.signal,uploaded));if(c.signal.aborted)throw new DOMException('Annulé','AbortError');
   const applied=a.change(w=>({...w,projects:w.projects.map(p=>p.id===project.id?attachBrief(p,document):p)}));if(applied===false)throw new Error('Le brief n’a pas été ajouté. Vérifie la capacité du projet et réessaie.');accepted=true;
   try{await a.ensureSaved?.();a.toast(summary.create||summary.linked?summary.create+' scène(s) créée(s) · '+summary.linked+' reliée(s) au plan.':'Brief enregistré.');
    // Repérage local seulement : la rédaction des fiches part chez Claude, sans rien bloquer si la demande échoue.
    if(claude.current&&method==='local')void assistantAction(a.agencyId,{action:'request',projectId:project.id,documentId:document.id}).catch(()=>{});}
   catch{a.toast('Ajout conservé localement. La sauvegarde est en attente ; garde Atelier ouvert.');}
   if(summary.create||summary.linked)onImported?onImported():onClose();else onClose();
  }catch(e){if(!accepted)await cleanupBriefFiles(uploaded,a.agencyId);if(mounted.current&&!c.signal.aborted)setError(e instanceof Error?e.message:'Import impossible.');}
  finally{if(mounted.current){setSending(false);setBusy('');}}
 }
 return <Modal title="Du PDF au plan" subtitle={file.name} onClose={close} wide>
  <div className="brief-import-path"><span><FileText size={16}/>PDF</span><ArrowRight size={14}/><span><Layers3 size={16}/>Scènes</span><ArrowRight size={14}/><span><Check size={16}/>Plan de production</span></div>
  {busy&&<div className="brief-progress" role="status"><LoaderCircle className="spinner" size={22}/><span>{busy}</span></div>}
  {error&&<div className="save-error" role="alert"><p>{error}</p></div>}
  {notice&&!busy&&<div className="brief-analysis-notice" role="status"><span>{notice}</span>{canAnalyze&&<button type="button" className="text-action" onClick={()=>void retryAnalysis()}><Sparkles size={14}/>Relancer l’IA</button>}</div>}
  {draft&&!sending&&!busy&&<><Tag tone={method==='ai'?'violet':'neutral'}>{method==='ai'?'Analyse IA · fiches rédigées':'Repérage dans le PDF · texte source'}</Tag><BriefReview draft={draft} project={project} onChange={setDraft} urlFor={id=>urls.get(id)||''} toast={a.toast}/></>}
  {!draft&&!busy&&<label className="button secondary brief-retry"><Upload size={15}/>Autre PDF<input type="file" accept="application/pdf,.pdf" onChange={e=>{if(e.target.files?.[0])onFile(e.target.files[0]);}}/></label>}
  <footer className="modal-footer"><button type="button" className="button secondary" onClick={close}>{sending?'Fermer':'Annuler'}</button><button type="button" className="button primary" disabled={!draft||sending||!!busy||!draft.modules.length||a.readOnly||!!summary.conflicts.length} onClick={()=>void save()}>{sending?'Transfert…':summary.create||summary.linked?'Ajouter au plan · '+(summary.create+summary.linked):'Enregistrer le brief'}<ArrowRight size={15}/></button></footer>
 </Modal>;
}
export function BriefReview({draft,project,onChange,urlFor,toast}:{draft:ExtractedBrief;project:Project;onChange:(d:ExtractedBrief)=>void;urlFor:(id:string)=>string;toast:(s:string)=>void}){
 const [cursor,setCursor]=useState<{id:string;at:number}|null>(null);const update=(id:string,next:BriefModule)=>onChange({...draft,modules:draft.modules.map(m=>m.id===id?next:m)});
 function split(m:BriefModule){const at=cursor?.id===m.id?cursor.at:0;if(at<=0||at>=m.text.length)return toast('Place le curseur dans le texte à l’endroit de la séparation.');const next={...m,id:uid(),title:'Nouvelle scène',sceneRef:'',taskId:'new',text:m.text.slice(at).trim(),images:m.images.filter(im=>im.kind==='page')};onChange({...draft,modules:draft.modules.flatMap(v=>v.id===m.id?[{...m,text:m.text.slice(0,at).trim()},next]:[v])});}
 const summary=briefPlanSummary(project,draft.modules);
 return <><div className="brief-plan-summary"><div><strong>{summary.scenes}</strong><span>scène{summary.scenes>1?'s':''} identifiée{summary.scenes>1?'s':''}</span></div><p><b>{summary.create}</b> à créer <span>·</span> <b>{summary.linked}</b> déjà dans le plan{summary.independent>0&&<small>{summary.independent} fiche(s) indépendante(s) · contexte et références</small>}</p></div>
 {summary.conflicts.length>0&&<p className="wizard-error" role="alert">Choisis la scène à relier : {summary.conflicts.join(', ')}.</p>}
 <div className="brief-review-summary"><Tag>{draft.modules.reduce((n,m)=>n+m.images.filter(im=>im.kind==='image').length,0)} images</Tag><span>{draft.pageCount} pages source</span><button type="button" className="text-action" disabled={draft.modules.length>=200} onClick={()=>onChange({...draft,modules:[...draft.modules,{id:uid(),title:'Nouvelle scène',sceneRef:'',text:'',pages:[1],taskId:'new',images:[]}]})}><Plus size={14}/>Scène</button></div>{draft.warnings.length>0&&<details className="import-warnings brief-import-warnings"><summary>{draft.warnings.length} points à vérifier</summary>{draft.warnings.map((w,i)=><p key={i}>{w}</p>)}</details>}

 <div className="brief-modules review-modules">{draft.modules.map((m,i)=><ModuleCard key={m.id} module={m} modules={draft.modules} project={project} initialOpen={i===Math.max(0,draft.modules.findIndex(v=>!!v.sceneRef||!!v.taskId))} allowNew urlFor={urlFor} onChange={v=>update(m.id,v)} onCursor={at=>setCursor({id:m.id,at})} onSplit={draft.modules.length<200?()=>split(m):undefined} onRemove={draft.modules.length>1?()=>onChange({...draft,modules:draft.modules.filter(v=>v.id!==m.id)}):undefined} onMove={(im,to)=>onChange({...draft,modules:draft.modules.map(v=>v.id===m.id?{...v,images:v.images.filter(x=>!sameImage(x,im))}:v.id===to?{...v,images:[...v.images,im]}:v)})} onRemoveImage={im=>update(m.id,{...m,images:m.images.filter(x=>!sameImage(x,im))})}/>)}</div></>;
}
type ModuleProps={module:BriefModule;modules:BriefModule[];project:Project;urlFor:(id:string)=>string;readOnly?:boolean;initialOpen?:boolean;allowNew?:boolean;onChange:(m:BriefModule)=>void;onRemove?:()=>void;onSplit?:()=>void;onCursor?:(at:number)=>void;onMove:(im:BriefImage,to:string)=>void;onRemoveImage:(im:BriefImage)=>void};
function ModuleCard({module:m,modules,project,urlFor,readOnly=false,initialOpen=false,allowNew=false,onChange,onRemove,onSplit,onCursor,onMove,onRemoveImage}:ModuleProps){
 const [open,setOpen]=useState(initialOpen);const count=m.images.filter(im=>im.kind==='image').length;
 return <article className="brief-module"><button className="brief-module-heading" aria-expanded={open} onClick={()=>setOpen(!open)}><FileText size={17}/><span><small>{m.sceneRef||'Brief'} · p. {m.pages.join(', ')}</small><b>{m.title}</b>{!open&&<span>{m.text.replace(/\s+/g,' ').slice(0,170)||'Texte à compléter'}</span>}</span>{count>0&&<Tag><ImageIcon size={12}/>{count}</Tag>}<ChevronDown className={open?'rotated':''} size={16}/></button>
 {open&&<div className="brief-module-content"><div className="form-grid"><Field label="Titre"><input disabled={readOnly} defaultValue={m.title} maxLength={180} onBlur={e=>{const title=e.target.value.trim();if(title)onChange({...m,title});else e.target.value=m.title;}}/></Field><Field label="Référence"><input disabled={readOnly} value={m.sceneRef} maxLength={80} placeholder="SC.01" onChange={e=>onChange({...m,sceneRef:e.target.value})}/></Field><Field label="Scène du plan de production" className="span-two"><select disabled={readOnly} value={m.taskId} onChange={e=>onChange({...m,taskId:e.target.value})}><option value="">Contexte / fiche indépendante</option>{allowNew&&<option value="new">+ Nouvelle scène dans le plan</option>}{project.tasks.map(t=><option key={t.id} value={t.id}>{t.scene?t.scene+' · ':''}{t.title}</option>)}</select></Field><Field label="Texte du brief" className="span-two"><textarea disabled={readOnly} value={m.text} rows={6} maxLength={60000} placeholder="Texte du brief à compléter…" onSelect={e=>onCursor?.(e.currentTarget.selectionStart)} onChange={e=>onChange({...m,text:e.target.value})}/></Field></div>
 <BriefImages images={m.images} urlFor={urlFor} modules={modules} moduleId={m.id} readOnly={readOnly} onMove={onMove} onRemove={onRemoveImage}/><div className="brief-module-footer"><span>Pages {m.pages.join(', ')}</span>{onSplit&&<button disabled={readOnly} className="text-action" title="Scinder le texte à l’endroit du curseur" onClick={onSplit}><Scissors size={14}/>Scinder</button>}{onRemove&&<IconButton disabled={readOnly} label="Retirer ce module, en conservant sa scène" className="danger" onClick={onRemove}><Trash2 size={15}/></IconButton>}</div></div>}</article>;
}
export function BriefImages({images,urlFor,modules=[],moduleId='',readOnly=true,onMove,onRemove}:{images:BriefImage[];urlFor:(id:string)=>string;modules?:BriefModule[];moduleId?:string;readOnly?:boolean;onMove?:(im:BriefImage,to:string)=>void;onRemove?:(im:BriefImage)=>void}){
 const [zoom,setZoom]=useState<BriefImage|null>(null);const photos=images.filter(im=>im.kind==='image'),pages=images.filter(im=>im.kind==='page');
 const gallery=(items:BriefImage[])=> <div className="brief-image-grid">{items.map((im,i)=><figure key={im.fileId+'-'+im.page+'-'+i}><button className="brief-image" title="Agrandir" onClick={()=>setZoom(im)}><img loading="lazy" src={urlFor(im.fileId)} alt={im.caption}/></button><figcaption>{im.caption}</figcaption>{!readOnly&&<div className="brief-image-actions">{modules.length>1&&<select aria-label={'Déplacer '+im.caption+' vers un autre module'} value={moduleId} onChange={e=>onMove?.(im,e.target.value)}>{modules.map(m=><option key={m.id} value={m.id}>{m.sceneRef||m.title}</option>)}</select>}<IconButton label="Retirer ce visuel du module" className="danger" onClick={()=>onRemove?.(im)}><X size={14}/></IconButton></div>}</figure>)}</div>;
 return <>{photos.length>0&&gallery(photos)}{pages.length>0&&<details className="brief-page-excerpts"><summary><FileText size={14}/>Pages source · {pages.length}</summary>{gallery(pages)}</details>}{zoom&&<Modal title={zoom.caption} onClose={()=>setZoom(null)} wide><img className="brief-lightbox" src={urlFor(zoom.fileId)} alt={zoom.caption}/><a className="text-action" href={urlFor(zoom.fileId)} download>Enregistrer l’image</a></Modal>}</>;
}
export function SceneBriefs({project,taskId,agency,onOpen}:{project:Project;taskId:string;agency:string;onOpen?:()=>void}){const entries=sceneBriefModules(project,taskId);if(!entries.length)return null;return <div className="scene-pdf-briefs">{entries.map(({document:d,module:m})=><section key={m.id}><header><FileText size={15}/><b>{d.name}</b><small>p. {m.pages.join(', ')}</small>{onOpen&&<button className="text-action" onClick={onOpen}>Modifier le brief<ArrowRight size={13}/></button>}</header>{m.text&&<p className="pre-wrap scene-brief-text">{m.text}</p>}<BriefImages images={m.images} urlFor={id=>projectFileURL(id,agency)}/></section>)}</div>;}
