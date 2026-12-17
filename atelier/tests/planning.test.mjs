import test from 'node:test';
import assert from 'node:assert/strict';
import {createSeed,migrateWorkspace,workspaceSchema,deadlineEvents,calendarICS,taskSchema,projectSchema} from '../lib/studio.ts';
import {addWorkdays,autoPlan,isWeekend,moveSpan,planText,projectHealth,projectSpan,taskSpan,teamLoad,weekStart,workdays} from '../lib/planning.ts';

// 2026-12-07 est un lundi.
const monday='2026-12-07';
const step=(id,done=false)=>({id,key:id,label:'Étape '+id,done,assignee:'',indication:'',doneAt:''});
const task=(id,patch={})=>taskSchema.parse({id,title:'Scène '+id,scene:'SC.'+id,type:'3D',assignee:'louis',status:'todo',estimate:0,actual:0,blocker:'',notes:'',assetId:'',steps:[step(id+'-a'),step(id+'-b')],...patch});
const project=(tasks,patch={})=>projectSchema.parse({id:'p1',title:'Film',client:'Client',kind:'3D',color:'lime',budget:0,externalCosts:0,received:0,deadline:'2026-12-18',status:'active',notes:'',link:'',demo:false,tasks,...patch});
const options=(patch={})=>({start:monday,end:'2026-12-18',bufferDays:0,scope:'open',weekends:false,milestones:false,...patch});

test('le calendrier ouvré saute les week-ends',()=>{
 assert.equal(isWeekend('2026-12-12'),true);assert.equal(isWeekend('2026-12-14'),false);
 assert.equal(weekStart('2026-12-13'),monday);assert.equal(weekStart(monday),monday);
 assert.deepEqual(workdays('2026-12-11','2026-12-15'),['2026-12-11','2026-12-14','2026-12-15']);
 assert.equal(workdays('2026-12-11','2026-12-15',true).length,5);
 assert.equal(addWorkdays('2026-12-11',1),'2026-12-14');
 assert.equal(addWorkdays('2026-12-14',-1),'2026-12-11');
 assert.equal(addWorkdays(monday,0),monday);
});

test('les anciens espaces passent en version 8 sans planning, et le planning est conservé ensuite',()=>{
 const seed=createSeed();
 assert.equal(seed.version,8);
 assert.ok(seed.projects.every(p=>p.start===''&&p.milestones.length===0&&p.tasks.every(t=>t.start==='')));
 const old=JSON.parse(JSON.stringify(seed));old.version=7;
 for(const p of old.projects){delete p.start;delete p.milestones;for(const t of p.tasks)delete t.start;}
 const migrated=migrateWorkspace(old);
 assert.equal(migrated.version,8);assert.deepEqual(migrated,seed);
 const planned={...seed,projects:seed.projects.map((p,i)=>i?p:{...p,start:monday,milestones:[{id:'m1',title:'Validation animatique',date:'2026-12-10',kind:'validation',done:false}],tasks:p.tasks.map((t,j)=>j?t:{...t,start:monday,deadline:'2026-12-09'})})};
 assert.deepEqual(migrateWorkspace(JSON.parse(JSON.stringify(planned))),workspaceSchema.parse(planned));
});

test('deux jalons de même identifiant dans un projet sont refusés',()=>{
 const seed=createSeed();const m={id:'m1',title:'Jalon',date:'2026-12-10',kind:'jalon',done:false};
 const bad={...seed,projects:seed.projects.map((p,i)=>i?p:{...p,milestones:[m,m]})};
 assert.equal(workspaceSchema.safeParse(bad).success,false);
 // Le même identifiant dans deux projets différents reste permis.
 assert.equal(workspaceSchema.safeParse({...seed,projects:seed.projects.map(p=>({...p,milestones:[m]}))}).success,true);
});

test('le rétroplanning enchaîne les éléments de chaque responsable sans week-end ni dépassement',()=>{
 const p=project([task('01'),task('02'),task('03',{assignee:'vincent'}),task('04',{assignee:'vincent'}),task('05',{status:'done',steps:[step('x',true)]})]);
 const r=autoPlan(p,options());
 assert.equal(r.planned,4);assert.equal(r.kept,0);assert.equal(r.days,10);
 assert.equal(r.project.start,monday);assert.equal(r.project.deadline,'2026-12-18');
 const by=id=>r.project.tasks.find(t=>t.id===id);
 // Louis : deux éléments de même poids sur dix jours ouvrés → cinq jours chacun.
 assert.deepEqual([by('01').start,by('01').deadline],[monday,'2026-12-11']);
 assert.deepEqual([by('02').start,by('02').deadline],['2026-12-14','2026-12-18']);
 assert.deepEqual([by('03').start,by('04').deadline],[monday,'2026-12-18']);
 for(const t of r.project.tasks.filter(t=>t.status!=='done')){assert.ok(!isWeekend(t.start)&&!isWeekend(t.deadline));assert.ok(t.start<=t.deadline&&t.start>=monday&&t.deadline<='2026-12-18');}
 // Un élément terminé garde ses dates.
 assert.equal(by('05').deadline,'');
 assert.equal(projectSchema.safeParse(r.project).success,true);
});

test('le poids suit les étapes restantes : un élément plus lourd reçoit plus de jours',()=>{
 const heavy=task('01',{steps:[step('a'),step('b'),step('c'),step('d'),step('e'),step('f')]});
 const light=task('02',{steps:[step('g'),step('h')]});
 const r=autoPlan(project([heavy,light]),options({end:'2026-12-16'})); // 8 jours ouvrés, poids 6 et 2
 const [a,b]=r.project.tasks;
 assert.equal(workdays(a.start,a.deadline).length,6);assert.equal(workdays(b.start,b.deadline).length,2);
 assert.equal(addWorkdays(a.deadline,1),b.start);
});

test('la marge avant livraison et les jalons proposés',()=>{
 const p=project([task('01'),task('02')],{milestones:[{id:'manuel',title:'Tournage',date:'2026-12-08',kind:'jalon',done:true},{id:'auto-v1',title:'Ancien',date:'2026-12-01',kind:'livraison',done:true}]});
 const r=autoPlan(p,options({bufferDays:2,milestones:true}));
 assert.equal(r.days,8);assert.equal(r.productionEnd,'2026-12-16');
 assert.ok(r.project.tasks.every(t=>t.deadline<='2026-12-16'));
 assert.deepEqual(r.project.milestones.map(m=>m.id),['manuel','auto-mid','auto-v1']);
 const v1=r.project.milestones.find(m=>m.id==='auto-v1');
 assert.equal(v1.date,'2026-12-16');assert.equal(v1.done,true); // la validation déjà cochée est conservée
 assert.equal(r.project.milestones.find(m=>m.id==='manuel').done,true);
 // Sans l’option, les jalons existants ne sont pas touchés.
 assert.deepEqual(autoPlan(p,options({bufferDays:2})).project.milestones,p.milestones);
});

test('« seulement les éléments sans date » garde ce qui est déjà planifié',()=>{
 const p=project([task('01',{start:'2026-12-08',deadline:'2026-12-09'}),task('02')]);
 const r=autoPlan(p,options({scope:'unplanned'}));
 assert.equal(r.planned,1);assert.equal(r.kept,1);
 assert.deepEqual([r.project.tasks[0].start,r.project.tasks[0].deadline],['2026-12-08','2026-12-09']);
 assert.deepEqual([r.project.tasks[1].start,r.project.tasks[1].deadline],[monday,'2026-12-18']);
});

test('les cas limites : départ un samedi, période trop courte, trop d’éléments',()=>{
 const tasks=Array.from({length:5},(_,i)=>task('0'+(i+1)));
 const r=autoPlan(project(tasks),options({start:'2026-12-12',end:'2026-12-15',bufferDays:5}));
 assert.equal(r.project.start,'2026-12-14'); // le samedi est reporté au lundi
 assert.equal(r.days,1);assert.equal(r.warnings.length,2);
 assert.ok(r.project.tasks.every(t=>t.start==='2026-12-14'&&t.deadline==='2026-12-14'));
 // Fin avant le début : tout tient sur le jour de départ.
 const short=autoPlan(project(tasks),options({start:'2026-12-16',end:'2026-12-10'}));
 assert.equal(short.project.deadline,'2026-12-16');assert.ok(short.project.tasks.every(t=>t.start==='2026-12-16'));
 // Week-ends travaillés.
 assert.equal(autoPlan(project(tasks),options({start:'2026-12-12',end:'2026-12-13',weekends:true})).days,2);
 // Aucun élément ouvert : rien à planifier, pas d’erreur.
 assert.equal(autoPlan(project([]),options()).planned,0);
});

test('les éléments sans responsable sont planifiés et signalés',()=>{
 const r=autoPlan(project([task('01',{assignee:''})]),options());
 assert.equal(r.planned,1);assert.ok(r.warnings.some(w=>w.includes('sans responsable')));
});

test('fenêtres et déplacements',()=>{
 assert.equal(taskSpan({start:'',deadline:''}),null);
 assert.deepEqual(taskSpan({start:'',deadline:'2026-12-10'}),{start:'2026-12-10',end:'2026-12-10'});
 assert.deepEqual(taskSpan({start:'2026-12-15',deadline:'2026-12-10'}),{start:'2026-12-10',end:'2026-12-10'});
 const span={start:'2026-12-08',end:'2026-12-10'};
 assert.deepEqual(moveSpan(span,'move',3),{start:'2026-12-11',end:'2026-12-13'});
 assert.deepEqual(moveSpan(span,'start',5),{start:'2026-12-10',end:'2026-12-10'});
 assert.deepEqual(moveSpan(span,'end',-9),{start:'2026-12-08',end:'2026-12-08'});
 const p=project([task('01',{start:'2026-12-02',deadline:'2026-12-22'})]);
 assert.deepEqual(projectSpan(p,'2026-12-09'),{start:'2026-12-02',end:'2026-12-22'});
 assert.deepEqual(projectSpan(project([task('01')]),'2026-12-09'),{start:'2026-12-09',end:'2026-12-18'});
 assert.deepEqual(projectSpan(project([task('01')]),'2026-12-30'),{start:'2026-12-18',end:'2026-12-18'});
});

test('la santé d’un projet compare l’avancement au temps écoulé',()=>{
 const done=task('01',{status:'done',steps:[step('a',true)]});
 const base=project([done,task('02'),task('03'),task('04')],{start:monday}); // 25 %
 assert.equal(projectHealth(base,'2026-12-08').state,'ok');
 const behind=projectHealth(base,'2026-12-16'); // 82 % du temps écoulé
 assert.equal(behind.state,'risk');assert.equal(behind.expected,82);assert.equal(behind.progress,25);assert.ok(behind.reasons.length);
 assert.equal(projectHealth(base,'2026-12-19').state,'late');
 assert.equal(projectHealth({...base,start:''},'2026-12-16').state,'ok'); // sans début connu, pas de jugement sur le rythme
 assert.equal(projectHealth(project([done,task('02',{status:'blocked',blocker:'x'})]),'2026-12-08').state,'risk');
 assert.equal(projectHealth(project([done,task('02',{deadline:'2026-12-08'})]),'2026-12-09').late,1);
 assert.equal(projectHealth(project([done]),'2026-12-08').state,'ready');
 assert.equal(projectHealth(project([]),'2026-12-08').state,'empty');
 assert.equal(projectHealth({...base,status:'paused'},'2026-12-30').state,'paused');
 assert.equal(projectHealth({...base,status:'delivered'},'2026-12-30').state,'delivered');
});

test('la charge hebdomadaire répartit les jours planifiés par personne',()=>{
 const seed=createSeed();
 const p=project([task('01',{start:monday,deadline:'2026-12-11'}),task('02',{start:'2026-12-10',deadline:'2026-12-15',coAssignees:['vincent']}),task('03',{assignee:''}),task('04',{start:monday,deadline:monday,status:'done',steps:[step('z',true)]})],{leadIds:['louis','vincent']});
 const w={...seed,projects:[p]};
 const load=teamLoad(w,'2026-12-09',2);
 assert.deepEqual(load.weeks,[monday,'2026-12-14']);
 const row=id=>load.rows.find(r=>r.profileId===id);
 assert.equal(row('louis').cells[0].days,5+1);   // 5 jours seuls + 2 jours partagés à deux
 assert.equal(row('louis').cells[1].days,1);
 assert.equal(row('vincent').cells[0].days,1);assert.equal(row('vincent').open,1);
 assert.equal(row('').unplanned,1);assert.equal(row('').cells[0].days,0);
 assert.deepEqual(load.rows.map(r=>r.profileId),['louis','vincent','']);
 assert.equal(row('louis').cells[0].items.length,2);
 // Un projet en pause ne charge personne.
 assert.equal(teamLoad({...seed,projects:[{...p,status:'paused'}]},'2026-12-09',2).rows.every(r=>r.open===0),true);
});

test('les jalons apparaissent dans l’agenda et l’export calendrier',()=>{
 const seed=createSeed();
 const w={...seed,projects:seed.projects.map((p,i)=>i?p:{...p,milestones:[{id:'m1',title:'Validation animatique',date:'2026-12-10',kind:'validation',done:false},{id:'m2',title:'Fait',date:'2026-12-11',kind:'jalon',done:true}]})};
 const events=deadlineEvents(w).filter(e=>e.milestoneId);
 assert.deepEqual(events.map(e=>[e.id,e.milestoneId,e.title,e.date]),[[w.projects[0].id+':m1','m1','Validation animatique','2026-12-10']]);
 assert.equal(new Set(deadlineEvents(w).map(e=>e.id)).size,deadlineEvents(w).length);
 assert.ok(calendarICS(w).includes('SUMMARY:Validation animatique'));
});

test('le planning à partager liste jalons, livraison et production',()=>{
 const seed=createSeed();
 const p=autoPlan(project([task('01'),task('02',{assignee:'vincent'}),task('03',{assignee:''})]),options({bufferDays:2,milestones:true,scope:'open'})).project;
 const text=planText(p,seed.profiles);
 assert.match(text,/^Planning — Film\nClient\n\nDémarrage : 7 déc\./);
 assert.match(text,/Livraison V1 · retours client \(livraison\)/);
 assert.match(text,/Livraison finale : 18 déc\./);
 assert.match(text,/• SC\.01 — Scène 01 : 7 déc\. → 16 déc\. \(Louis\)/);
 assert.ok(!planText(p,seed.profiles,{team:false}).includes('Production'));
 assert.match(planText(project([task('01')]),seed.profiles),/1 élément\(s\) restent à planifier/);
});
