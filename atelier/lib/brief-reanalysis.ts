// Applique une analyse par scène (rédigée par l'assistant) à un brief déjà
// importé : les fiches sont réécrites, les images restent rattachées, les
// scènes existantes gardent leur lien et les nouvelles rejoignent le plan.
import {attachBrief,briefPlanSummary,linkBriefScenes} from './brief-layout.ts';
import {recomposeBrief} from './brief-recompose.ts';
import {briefDocumentSchema,type BriefDocument,type BriefImage} from './brief-types.ts';
import type {SceneAnalysis} from './brief-analysis.ts';
import type {Project} from './studio.ts';

const imageKey=(im:BriefImage)=>im.fileId+'-'+im.page+'-'+im.kind;
export function reanalyzedDocument(project:Project,document:BriefDocument,analysis:SceneAnalysis):BriefDocument{
  const draft=recomposeBrief({modules:document.modules,warnings:document.warnings} as unknown as Parameters<typeof recomposeBrief>[0],analysis);
  const modules=draft.modules.map(m=>({...m,images:[...m.images]}));
  // Une image qu'aucune fiche ne reprend reste dans la première fiche qui a de la place.
  const used=new Set(modules.flatMap(m=>m.images.map(imageKey)));
  for(const image of document.modules.flatMap(m=>m.images)){
    if(used.has(imageKey(image)))continue;
    const home=modules.find(m=>m.images.length<120);if(!home)break;
    home.images.push(image);used.add(imageKey(image));
  }
  return briefDocumentSchema.parse({...document,modules:linkBriefScenes(modules,project),warnings:[...new Set(draft.warnings)].slice(0,40)});
}
export function applySceneAnalysis(project:Project,documentId:string,analysis:SceneAnalysis):{project:Project;created:number;linked:number}{
  const document=project.briefs.find(d=>d.id===documentId);
  if(!document)throw new Error('Ce brief a été retiré du projet.');
  const next=reanalyzedDocument(project,document,analysis);
  const summary=briefPlanSummary(project,next.modules);
  const rebuilt=attachBrief({...project,briefs:project.briefs.filter(d=>d.id!==documentId)},next);
  const updated=rebuilt.briefs.find(d=>d.id===documentId)!;
  // Les scènes dont la description venait telle quelle de l'ancienne fiche reçoivent le nouveau texte.
  const before=new Map(document.modules.filter(m=>m.taskId).map(m=>[m.taskId,m.text]));
  const after=new Map(updated.modules.filter(m=>m.taskId).map(m=>[m.taskId,m.text]));
  const short=(text:string)=>text.length<=6000?text:text.slice(0,5890)+'\n\nSuite du texte et références : Brief et PDF de cette scène.';
  const tasks=rebuilt.tasks.map(t=>{const old=before.get(t.id),fresh=after.get(t.id);return old!==undefined&&fresh!==undefined&&t.description===short(old)?{...t,description:short(fresh)}:t;});
  return {project:{...rebuilt,tasks,briefs:project.briefs.map(d=>d.id===documentId?updated:d)},created:summary.create,linked:summary.linked};
}
