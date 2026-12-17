import {upload} from '@vercel/blob/client';
import {projectFileURL,type BriefDocument,type ProjectFile} from './brief-types.ts';
import type {ExtractedBrief} from './brief-pdf';
// Démo locale (npm run demo) : pas de Vercel Blob. Le fichier part directement
// au serveur local, par la route d'envoi direct de /api/project-files.
const demo=process.env.NEXT_PUBLIC_ATELIER_LOCAL_DEMO==='1';
async function sendDirect(blob:Blob,q:URLSearchParams,name:string,width:number,height:number,page:number,signal:AbortSignal){
 const response=await fetch('/atelier/api/project-files?'+q,{method:'POST',headers:{'Content-Type':blob.type||'application/pdf','x-file-name':encodeURIComponent(name),'x-image-width':String(width),'x-image-height':String(height),'x-page-number':String(page)},body:blob,signal});
 const data=await response.json() as ProjectFile&{error?:string};if(!response.ok)throw new Error(data.error||'Envoi du fichier impossible.');return data.id;
}
export async function cleanupBriefFiles(ids:string[],agency:string){for(let at=0;at<ids.length;at+=4)await Promise.allSettled(ids.slice(at,at+4).map(id=>fetch(projectFileURL(id,agency),{method:'DELETE'})));}
export async function uploadBrief(draft:ExtractedBrief,projectId:string,agency:string,onProgress:(text:string)=>void,signal:AbortSignal,uploaded:string[]):Promise<BriefDocument>{
 const check=()=>{if(signal.aborted)throw new DOMException('Import annulé','AbortError');};
 const send=async(blob:Blob,kind:'pdf'|'image'|'page',name:string,width=0,height=0,page=0)=>{check();const q=new URLSearchParams({agency,project:projectId,kind});if(demo){const sent=await sendDirect(blob,q,name,width,height,page,signal);uploaded.push(sent);check();return sent;}const id=crypto.randomUUID();await upload('briefs/'+agency+'/'+projectId+'/'+id,blob,{access:'private',handleUploadUrl:'/atelier/api/blob-upload?'+q,clientPayload:JSON.stringify({kind}),contentType:kind==='pdf'?'application/pdf':blob.type,abortSignal:signal});const response=await fetch('/atelier/api/project-files?'+q,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,kind,name,width,height,page}),signal});const data=await response.json() as ProjectFile&{error?:string};if(!response.ok)throw new Error(data.error||'Envoi du fichier impossible.');uploaded.push(data.id);check();return data.id;};
 onProgress('Envoi du PDF original…');const fileId=await send(draft.source,'pdf',draft.name);const used=[...new Set(draft.modules.flatMap(m=>m.images.map(im=>im.fileId)))],map=new Map<string,string>();
 for(let i=0;i<used.length;i++){const visual=draft.visuals.get(used[i]);if(!visual)throw new Error('Un visuel manque. Réimporte le PDF.');onProgress('Envoi des visuels · '+(i+1)+' / '+used.length);map.set(visual.id,await send(visual.blob,visual.kind,visual.caption+(visual.blob.type==='image/png'?'.png':visual.blob.type==='image/jpeg'?'.jpg':'.webp'),visual.width,visual.height,visual.page));}
 const {source,visuals,...document}=draft;return {...document,fileId,modules:draft.modules.map(m=>({...m,images:m.images.map(im=>({...im,fileId:map.get(im.fileId)!}))}))};
}
export async function stageAnalysisPDF(blob:File,project:string,agency:string,signal:AbortSignal){const id=crypto.randomUUID(),q=new URLSearchParams({agency,project,kind:'pdf'});await upload('briefs/'+agency+'/'+project+'/'+id,blob,{access:'private',contentType:'application/pdf',handleUploadUrl:'/atelier/api/blob-upload?'+q,clientPayload:JSON.stringify({kind:'pdf'}),abortSignal:signal});const r=await fetch('/atelier/api/project-files?'+q,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,kind:'pdf',name:blob.name}),signal});const d=await r.json();if(!r.ok)throw new Error(d.error||'Envoi incomplet.');return id;}
