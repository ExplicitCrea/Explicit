import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMcSkyz,allocateScenes,projectFromMcSkyz} from '../lib/mcskyz.ts';
import {structureBrief,attachBrief} from '../lib/brief-layout.ts';
import {findSceneHeadings,sceneHeading} from '../lib/scene-headings.ts';

const block=(n,title='Entrée dans le hall')=>`${n}. ${title}\nPhrase du script : « Une personne arrive. »\nDécor : Hall principal\nScène : Le personnage ouvre la porte.\nIl traverse le hall.\nCaméra : Travelling avant.\nPersonnages : Personnage principal\nProps : Sac`;
const layout=pages=>pages.map(p=>({number:p.number,width:600,height:900,lines:p.text.split('\n').map((text,i,all)=>({text,x:.08,y:(i+1)/(all.length+2),width:.84,height:.01}))}));

test('un brief de 25 scènes numérotées devient 25 tâches, avec ses champs et une répartition 13/12',()=>{
 const pages=[{number:1,text:'Document SCÈNES 3D, 25 scènes.\nConsignes générales à conserver.'},...Array.from({length:25},(_,i)=>({number:i+2,text:block(i+1)}))];
 const plan=parseMcSkyz(pages,'brief-client.pdf');
 assert.equal(plan.declaredScenes,25);
 assert.deepEqual(plan.scenes.map(s=>s.label),Array.from({length:25},(_,i)=>'SC.'+String(i+1).padStart(2,'0')));
 assert.match(plan.planNotes,/Consignes générales/);
 for(const scene of plan.scenes){
  assert.equal(scene.environment,'Hall principal');
  assert.equal(scene.action,'Le personnage ouvre la porte.\nIl traverse le hall.');
  assert.equal(scene.cameras,'Travelling avant.');
  assert.equal(scene.characters,'Personnage principal');
  assert.equal(scene.props,'Sac');
 }
 const allocated={...plan,scenes:allocateScenes(plan.scenes,'louis','vincent')};
 const project=projectFromMcSkyz(allocated,'Production test','2026-12-01');
 assert.equal(project.tasks.length,25);
 assert.equal(project.tasks.filter(t=>t.assignee==='louis').length,13);
 assert.equal(project.tasks.filter(t=>t.assignee==='vincent').length,12);
 assert.equal(new Set(project.tasks.map(t=>t.scene)).size,25);
 assert.ok(project.tasks.every(t=>t.description.startsWith('Le personnage ouvre')));
 assert.equal(plan.warnings.length,0);
});

test('les sommaires, listes de prix et références dans le récit ne créent pas de scènes',()=>{
 for(const text of [
  'Document 3D, 2 scènes\n1. Arrivée\n2. Départ',
  'Devis pour 2 scènes\n1. Modélisation : 250 €\n2. Animation : 500 €',
  'Dans le script : la scène 12 reprend la 3D 3.\nLa photo de la scène de crime est une référence.',
 ])assert.equal(parseMcSkyz([{number:1,text}]).scenes.length,0);
 const headings=findSceneHeadings(('SOMMAIRE\n1. Arrivée\n2. Départ\nBRIEF DÉTAILLÉ\n'+block(1)+'\n'+block(2)).split('\n'));
 assert.equal(headings.size,2);
 assert.deepEqual([...headings.values()].map(h=>h.ref),['SC.01','SC.02']);
});

test('les anciens préfixes, les séquences et les variantes A/B conservent leurs références',()=>{
 const headings=['Scène 01A — Hall','SC.01 B : Couloir','Séquence 2 — Extérieur','3D 03 — Porte','Scène A — Insert'];
 assert.deepEqual(headings.map(h=>sceneHeading(h)?.ref),['SC.01A','SC.01B','SEQ.02','SC.03','SC.A']);
 assert.equal(parseMcSkyz([{number:1,text:'Scène 01 | Hôtel | Marche lente\nScène 02 | Rue | Arrivée'}]).scenes.length,2);
 const variants=parseMcSkyz([{number:1,text:'2 scènes\n'+block('1A')+'\n'+block('1B')+'\n'+block(2)}]);
 assert.equal(variants.scenes.length,3);
 assert.ok(variants.warnings.some(w=>w.includes('3 références distinctes')));
});

test('un titre en fin de page et une action sur plusieurs pages restent dans la même scène',()=>{
 const plan=parseMcSkyz([
  {number:1,text:'Consignes générales\n1. Le hall'},
  {number:2,text:'Décor : Hall\nScène : La porte s’ouvre.'},
  {number:3,text:'Le personnage entre.\nCaméra : Vue fixe.\n'+block(2)},
 ]);
 assert.equal(plan.scenes.length,2);
 assert.deepEqual(plan.scenes[0].pages,[1,2,3]);
 assert.equal(plan.scenes[0].action,'La porte s’ouvre.\nLe personnage entre.');
 assert.equal(plan.scenes[0].cameras,'Vue fixe.');
});

test('un en-tête répété sur la page suivante ne fait pas disparaître la première partie',()=>{
 const plan=parseMcSkyz([
  {number:1,text:'Scène 01 — Le hall\nDécor : Hall\nAction : Première action.'},
  {number:2,text:'Scène 01 — Le hall\nAction : Deuxième action.\nCaméra : Plan large.'},
 ]);
 assert.equal(plan.scenes.length,1);
 assert.deepEqual(plan.scenes[0].pages,[1,2]);
 assert.match(plan.scenes[0].action,/Première action/);
 assert.match(plan.scenes[0].action,/Deuxième action/);
 assert.match(plan.scenes[0].source,/Première action/);
});

test('les pieds de page et le contexte de la scène suivante ne deviennent pas des consignes caméra',()=>{
 const plan=parseMcSkyz([{number:1,text:block(1)+'\nSTUDIO | 3D | Projet | page 1\nCONTEXTE DU CHAPITRE SUIVANT\nDans le script : « Un autre récit. »\n'+block(2)}]);
 assert.equal(plan.scenes[0].cameras,'Travelling avant.');
 assert.doesNotMatch(plan.scenes[0].action,/Phrase du script|Caméra|CONTEXTE/);
});

test('Brief et PDF reconnaît les mêmes scènes et les relie au plan sans doubler les tâches',()=>{
 const pages=[{number:1,text:'Consignes générales\n'+block(1)+'\n'+block(2)},{number:2,text:block(3)}];
 const plan=parseMcSkyz(pages),structured=structureBrief(layout(pages));
 const scenes=structured.modules.filter(m=>m.sceneRef);
 assert.deepEqual(scenes.map(m=>m.sceneRef),plan.scenes.map(s=>s.label));
 assert.equal(structured.modules.filter(m=>!m.sceneRef).length,1);
 assert.ok(scenes.every(m=>structured.segments.some(s=>s.moduleId===m.id)));
 const project=projectFromMcSkyz({...plan,scenes:allocateScenes(plan.scenes,'louis','vincent')},'Test','2026-12-01');
 const attached=attachBrief(project,{id:'document',name:'brief.pdf',fileId:'pdf-file',fingerprint:'a'.repeat(64),pageCount:2,addedAt:new Date().toISOString(),modules:structured.modules,warnings:[]});
 assert.equal(attached.tasks.length,3);
 for(const module of attached.briefs[0].modules.filter(m=>m.sceneRef))assert.equal(module.taskId,project.tasks.find(t=>t.scene===module.sceneRef).id);
});

test('les anciens modules explicites en colonnes restent reconnus',()=>{
 const result=structureBrief([{number:1,width:600,height:900,lines:[
  {text:'Scène 01 — Hall',x:.05,y:.1,width:.4,height:.02},
  {text:'Scène 02 — Rue',x:.55,y:.1,width:.4,height:.02},
  {text:'Action : Entrée',x:.05,y:.2,width:.4,height:.02},
  {text:'Action : Départ',x:.55,y:.2,width:.4,height:.02},
 ]}]);
 assert.deepEqual(result.modules.filter(m=>m.sceneRef).map(m=>m.sceneRef),['SC.01','SC.02']);
});

test('un titre de scène suivi de toute sa description sur une seule ligne reste une scène',()=>{
 const long=n=>`SC.${n} – BUREAU DU PRÉSIDENT – NUIT – Il entre dans la pièce et regarde la caméra pendant que la lumière baisse lentement. Plan large puis travelling avant sur son visage. Il prend le téléphone, compose un numéro et attend. Dialogue : « Allô ? » Lumière froide, néons, ambiance tendue, figurants au fond du couloir.`;
 assert.ok(long('01').length>260);
 const plan=parseMcSkyz([{number:1,text:'Brief 3D, 2 scènes.\n'+long('01')},{number:2,text:long('02')}]);
 assert.deepEqual(plan.scenes.map(s=>s.label),['SC.01','SC.02']);
 assert.equal(plan.scenes[0].title,'BUREAU DU PRÉSIDENT – NUIT');
 assert.match(plan.scenes[0].action,/^Il entre dans la pièce/);
 assert.match(plan.scenes[0].action,/figurants au fond du couloir\.$/);
 assert.match(plan.scenes[0].source,/Dialogue : « Allô \? »/);
 assert.equal(plan.warnings.filter(w=>/n’ont pas été reconnus|annonce/.test(w)).length,0);
});

test('un long paragraphe qui commence par « Scène 3 » sans séparateur reste du texte',()=>{
 const text='Scène 3 se déroule dans le même décor que la précédente, mais la lumière change complètement et le personnage revient avec un sac. '.repeat(3);
 assert.ok(text.length>260);
 assert.equal(sceneHeading(text),null);
});

test('une variante collée au numéro est reconnue sans confondre un mot du récit',()=>{
 assert.equal(sceneHeading('SC 01A Bureau')?.ref,'SC.01A');
 assert.equal(sceneHeading('Scène 12B Parking souterrain')?.ref,'SC.12B');
 assert.equal(sceneHeading('Scène 1 a lieu au parking')?.ref,'SC.01');
 assert.equal(sceneHeading('Scène 1 a lieu au parking')?.title,'a lieu au parking');
 assert.equal(sceneHeading('SC 12Bis Rue'),null);
});

test('la lecture PDF garde un titre et son numéro sur la même ligne malgré un léger décalage vertical',async()=>{
 const {groupTextLines}=await import('../lib/pdf-import.ts');
 // 100.4 et 101.6 tombaient de part et d’autre de l’ancien arrondi par pas de 3.
 const text=groupTextLines([
  {x:40,y:101.6,text:'SC.01'},{x:80,y:100.4,text:'— Hall'},
  {x:40,y:80,text:'Décor : Hall'},{x:40,y:68,text:'Action : Entrée'},{x:300,y:68.8,text:'suite'},
 ]);
 assert.equal(text,'SC.01 — Hall\nDécor : Hall\nAction : Entrée suite');
 assert.deepEqual(parseMcSkyz([{number:1,text}]).scenes.map(s=>s.label),['SC.01']);
});
