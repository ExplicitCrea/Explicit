import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {radarStateSchema,emptyRadarState} from '../lib/radar/types.ts';
import {dismissGroup,dismissSignal,followGroup,followSignal,followUps,mergeStates,pipelineLeads,pipelineTotals,signalGroups,signalScore,suggestTargets,updateLead,usefulSignals,withStatus} from '../lib/radar/pipeline.ts';
import {catalogueFit,cockpitSnapshot,targets as catalogue} from '../lib/radar/cockpit.ts';
import vm from 'node:vm';
import {saveRadarState} from '../lib/radar/store.ts';
import {agentBrief,agentResultSchema,applyAgentRadar,limits} from '../lib/assistant.ts';
import {closeJob,completeBriefJob,failJob,jobOutput,listJobs,requestBriefJob} from '../lib/assistant-store.ts';
import {applySceneAnalysis} from '../lib/brief-reanalysis.ts';
import {projectSchema,taskSchema} from '../lib/studio.ts';

const schema=JSON.parse(readFileSync(new URL('../lib/vercel-schema.json',import.meta.url),'utf8'));
async function database(){
 const engine=new PGlite();for(const s of schema)await engine.exec(s);
 return {engine,query:async(text,args=[])=>(await engine.query(text,args)).rows,batch:async statements=>engine.transaction(async tx=>{for(const s of statements)await tx.query(s.text,s.args);})};
}
// 2026-12-07 est un lundi.
const monday='2026-12-07';
const targets=[{id:'alpha',name:'Alpha Studio',place:'Paris · France',kind:'Studio motion',website:'https://alpha.example',linkedin:'',angle:'Renfort 3D',fit:100,roles:'Head of Production',question:'Quels lots confier ?'},{id:'beta',name:'Beta Films',place:'Lyon · France',kind:'Production',website:'',linkedin:'',angle:'',fit:90,roles:'',question:''}];
const signal=(id,patch={})=>({id,leadId:'alpha',company:'Alpha Studio',title:'Freelance 3D Artist',discipline:'3D',contract:'Freelance',location:'Paris',url:'https://alpha.example/jobs/'+id,firstSeen:'2026-12-05T08:00:00.000Z',score:7,...patch});
const state=(patch={})=>radarStateSchema.parse({...emptyRadarState(),...patch});

test('l’ancien suivi Radar reste lisible et gagne les nouveaux champs',()=>{
 const old=radarStateSchema.parse({tracking:{alpha:{status:'Contacté',notes:'vu',updated:'x',qualification:{budget:'oui'}}},auditSettings:{}});
 assert.deepEqual(old.leads,{});assert.deepEqual(old.dismissed,{});assert.equal(old.tracking.alpha.status,'Contacté');
 assert.equal(radarStateSchema.safeParse({...emptyRadarState(),tracking:{alpha:{nextDate:'demain'}}}).success,false);
 assert.equal(radarStateSchema.safeParse(state({tracking:{alpha:{nextDate:'',value:1200,fit:80}}})).success,true);
});

test('le pipeline ne montre que les pistes engagées, triées par prochaine action',()=>{
 const s=state({tracking:{alpha:{status:'Contacté',nextDate:'2026-12-10'},beta:{notes:'rien'},ghost:{status:'Gagné'},perso:{status:'En discussion',nextDate:'2026-12-08',value:3000}},leads:{perso:{name:'Client direct',website:'',place:'',kind:'',created:''},neuf:{name:'Nouveau',website:'',place:'',kind:'',created:''}}});
 const leads=pipelineLeads(s,targets);
 assert.deepEqual(leads.map(l=>l.id),['perso','alpha','neuf']); // beta sans statut et ghost hors catalogue sont absents
 assert.equal(leads[2].status,'À qualifier');assert.equal(leads[0].custom,true);assert.equal(leads[1].angle,'Renfort 3D');
});

test('à faire : actions échues d’abord, puis pistes ouvertes sans prochaine action',()=>{
 const s=state({tracking:{alpha:{status:'Contacté',nextDate:'2026-12-04',nextAction:'Relancer'},beta:{status:'En discussion'},won:{status:'Gagné',nextDate:'2026-12-01'}},leads:{won:{name:'Gagné',website:'',place:'',kind:'',created:''},later:{name:'Plus tard',website:'',place:'',kind:'',created:''}}});
 const s2=updateLead(s,'later',e=>({...e,status:'À contacter',nextDate:'2026-12-20'}));
 const todo=followUps(pipelineLeads(s2,targets),monday);
 assert.deepEqual(todo.map(f=>[f.lead.id,f.days,f.late]),[['alpha',-3,true],['beta',null,false]]);
 const totals=pipelineTotals(pipelineLeads(updateLead(s2,'beta',e=>({...e,value:4000})),targets),monday);
 assert.deepEqual([totals.due,totals.late,totals.idle,totals.talking,totals.open,totals.openValue,totals.won],[1,1,1,1,3,4000,1]);
});

test('changer d’étape propose la prochaine action sans écraser celle saisie à la main',()=>{
 const contacted=withStatus({},'Contacté',monday);
 assert.deepEqual([contacted.status,contacted.nextAction,contacted.nextDate],['Contacté','Relancer','2026-12-14']); // 5 jours ouvrés
 const talking=withStatus(contacted,'En discussion',monday);
 assert.deepEqual([talking.nextAction,talking.nextDate],['Envoyer la proposition','2026-12-10']);
 const manual=withStatus({nextAction:'Appeler Julie',nextDate:'2026-12-09'},'Contacté',monday);
 assert.deepEqual([manual.nextAction,manual.nextDate],['Appeler Julie','2026-12-09']);
 const won=withStatus(talking,'Gagné',monday);
 assert.deepEqual([won.nextAction,won.nextDate],['','']);
});

test('faire avancer une piste remplace l’action en cours, la faire reculer la garde',()=>{
 // Action née d'une offre repérée, puis la piste est contactée : la relance est programmée.
 const spotted={status:'À contacter',nextAction:'Proposer un renfort : Motion designer',nextDate:'2026-12-08'};
 const contacted=withStatus(spotted,'Contacté',monday);
 assert.deepEqual([contacted.nextAction,contacted.nextDate],['Relancer','2026-12-14']);
 // Même règle pour une action tapée à la main : elle appartenait à l'étape quittée.
 const typed=withStatus({status:'Contacté',nextAction:'Rappeler après le salon',nextDate:'2026-12-20'},'En discussion',monday);
 assert.deepEqual([typed.nextAction,typed.nextDate],['Envoyer la proposition','2026-12-10']);
 // Retour en arrière : rien n'a été fait, l'action tapée reste.
 const back=withStatus({status:'En discussion',nextAction:'Attendre le brief client',nextDate:'2026-12-18'},'Contacté',monday);
 assert.deepEqual([back.nextAction,back.nextDate],['Attendre le brief client','2026-12-18']);
});

test('les offres utiles : récentes, non traitées, freelance d’abord',()=>{
 assert.ok(signalScore({contract:'Freelance',discipline:'3D'})>signalScore({contract:'Salarié',discipline:'3D'}));
 assert.ok(signalScore({contract:'Roster',discipline:'Design'})>signalScore({contract:'CDD',discipline:'Motion'}));
 const list=[signal('a',{score:5}),signal('b'),signal('cdi',{score:1}),signal('old',{firstSeen:'2026-10-01T08:00:00.000Z'}),signal('out',{leadId:'beta'}),signal('seen')];
 const s=state({tracking:{beta:{status:'À exclure'}},dismissed:{seen:1}});
 // Le poste salarié (score 1) reste dans l'onglet Offres : il n'entre pas dans le cockpit.
 assert.deepEqual(usefulSignals(list,s,monday).map(x=>x.id),['b','a']);
 assert.deepEqual(usefulSignals(list,dismissSignal(s,'b'),monday).map(x=>x.id),['a']);
 assert.deepEqual(usefulSignals(list,s,monday,30,0).map(x=>x.id),['b','a','cdi']);
});

test('les offres sont regroupées par studio : une décision par studio',()=>{
 const list=[signal('a1'),signal('a2',{title:'Roster motion',contract:'Roster',score:6}),signal('b1',{leadId:'scan-buck',company:'BUCK',score:7}),signal('b2',{leadId:'scan-buck',company:'BUCK',score:5}),signal('b3',{leadId:'scan-buck',company:'BUCK',score:1})];
 const groups=signalGroups(list,state(),monday);
 assert.deepEqual(groups.map(g=>[g.company,g.signals.map(s=>s.id).join()]),[['Alpha Studio','a1,a2'],['BUCK','b1,b2']]);
 const followed=followGroup(state(),groups[1],monday);
 assert.equal(followed.tracking['scan-buck'].status,'À contacter');assert.equal(followed.leads['scan-buck'].name,'BUCK');
 assert.equal(followed.tracking['scan-buck'].notes.split('\n').length,2);assert.deepEqual(Object.keys(followed.dismissed).sort(),['b1','b2']);
 assert.deepEqual(signalGroups(list,followed,monday).map(g=>g.company),['Alpha Studio']);
 assert.deepEqual(signalGroups(list,dismissGroup(followed,groups[0]),monday),[]);
 assert.equal(radarStateSchema.safeParse(dismissGroup(followed,groups[0])).success,true);
});

test('les cibles suggérées : meilleure adéquation, hors pipeline, hors studios déjà signalés',()=>{
 const list=[...targets,{...targets[0],id:'gamma',name:'Gamma',place:'Londres · Royaume-Uni'},{...targets[0],id:'doute',name:'À revérifier',fit:0}];
 assert.deepEqual(suggestTargets(list,state(),[]).map(t=>t.id),['alpha','gamma','beta']);
 assert.deepEqual(suggestTargets(list,state({tracking:{alpha:{status:'Contacté'},beta:{notes:'vu'}}}),[{leadId:'gamma',company:'Gamma',signals:[signal('g',{leadId:'gamma'})]}]).map(t=>t.id),['beta']);
 assert.deepEqual(suggestTargets(list,state(),[],1).map(t=>t.id),['alpha']);
});

test('l’adéquation du catalogue reste celle de l’onglet Cibles',()=>{
 const context={};context.globalThis=context;
 vm.runInNewContext(readFileSync(new URL('../radar-ui/model.js',import.meta.url),'utf8'),context);
 const agencies=JSON.parse(readFileSync(new URL('../lib/radar/catalogue.json',import.meta.url),'utf8')).agencies;
 for(const agency of agencies)assert.equal(catalogueFit(agency),context.RadarModel.assess(agency,{}).fit,agency.name);
 assert.equal(catalogue.filter(t=>t.fit===0).length,agencies.filter(a=>a.reviewBeforeOutreach||a.outsourcingCounterSignal).length);
 assert.ok(catalogue.every(t=>t.roles.length<=200&&typeof t.question==='string'));
});

test('suivre une offre crée la piste, garde l’offre en note et la retire du cockpit',()=>{
 const followed=followSignal(state(),signal('a'),monday);
 assert.equal(followed.tracking.alpha.status,'À contacter');assert.equal(followed.tracking.alpha.nextDate,'2026-12-08');
 assert.match(followed.tracking.alpha.nextAction,/^Proposer un renfort : Freelance 3D Artist/);assert.match(followed.tracking.alpha.notes,/alpha\.example\/jobs\/a/);
 assert.equal(followed.dismissed.a,1);assert.deepEqual(followed.leads,{});
 // Studio vu seulement par le scanner : une fiche de piste est créée.
 const scanned=followSignal(state(),signal('z',{leadId:'scan-buck',company:'BUCK'}),monday);
 assert.equal(scanned.leads['scan-buck'].name,'BUCK');assert.equal(pipelineLeads(scanned,targets)[0].name,'BUCK');
 // Une piste déjà en discussion garde son étape et sa prochaine action.
 const busy=followSignal(state({tracking:{alpha:{status:'En discussion',nextAction:'Devis',nextDate:'2026-12-09'}}}),signal('b'),monday);
 assert.deepEqual([busy.tracking.alpha.status,busy.tracking.alpha.nextAction],['En discussion','Devis']);
 assert.equal(radarStateSchema.safeParse(scanned).success,true);
});

test('fusion à trois voies : deux pistes modifiées en parallèle, conflit sur le même champ',()=>{
 const base=state({tracking:{alpha:{status:'Contacté'},beta:{status:'À contacter'}}});
 const local=updateLead(base,'alpha',e=>({...e,value:500,updated:'l'})),remote={...base,tracking:{...base.tracking,beta:{status:'Contacté'}},dismissed:{x:1}};
 const merged=mergeStates(base,{...local,tracking:{...local.tracking,alpha:{...local.tracking.alpha,updated:undefined}}},remote);
 assert.deepEqual(merged.conflicts,[]);assert.equal(merged.state.tracking.alpha.value,500);assert.equal(merged.state.tracking.beta.status,'Contacté');assert.equal(merged.state.dismissed.x,1);
 const clash=mergeStates(base,{...base,tracking:{...base.tracking,alpha:{status:'Gagné'}}},{...base,tracking:{...base.tracking,alpha:{status:'À exclure'}}});
 assert.deepEqual(clash.conflicts,['tracking.alpha.status']);assert.equal(clash.state.tracking.alpha.status,'Gagné');
});

test('le dossier de l’assistant : recherches, relances sans message, offres à trier, demandes',()=>{
 const tracking={alpha:{status:'À contacter',notes:'n'.repeat(900)},beta:{status:'Contacté',nextDate:'2026-12-04',nextAction:'Relancer',researched:'x'},done:{status:'Contacté',nextDate:'2026-12-01',draft:'déjà prêt'}};
 const leads={done:{name:'Déjà prêt',website:'',place:'',kind:'',created:''}};
 for(let i=0;i<8;i++){tracking['q'+i]={status:'À qualifier'};leads['q'+i]={name:'Piste '+i,website:'',place:'',kind:'',created:''};}
 const job={id:'11111111-1111-4111-8111-111111111111',kind:'brief',status:'pending',title:'Film · brief.pdf',input:{projectId:'p',documentId:'22222222-2222-4222-8222-222222222222',fileId:'33333333-3333-4333-8333-333333333333',name:'brief.pdf',pageCount:4},error:'',attempts:0,createdAt:'',updatedAt:''};
 const brief=agentBrief({agency:'Explicit',state:state({tracking,leads}),targets,signals:[signal('a'),signal('b',{leadId:'scan-x',company:'X'})],lastScan:'2026-12-07T05:00:00.000Z',jobs:[job,{...job,id:'44444444-4444-4444-8444-444444444444',status:'done'}],from:monday});
 assert.equal(brief.research.length,limits.research);assert.equal(brief.research[0].id,'alpha'); // « À contacter » passe devant
 assert.ok(brief.research[0].notes.length<=600);assert.equal(brief.research[0].offers.length,1);
 assert.deepEqual(brief.followUps.map(f=>f.id),['beta']); // « done » a déjà son message
 assert.deepEqual(brief.signals.map(s=>[s.id,s.known,s.count,s.offers.length]),[['a',true,1,1],['b',false,1,1]]);
 assert.ok(!('briefRules' in agentBrief({agency:'Explicit',state:state(),targets,signals:[],lastScan:'',jobs:[],from:monday})));assert.match(brief.briefRules,/PAR SCÈNE/);assert.equal(brief.briefFormat.type,'object');
 assert.deepEqual(brief.jobs.map(j=>j.id),[job.id]);assert.equal(brief.scan.due,false);assert.equal(brief.empty,false);
 const quiet=agentBrief({agency:'Explicit',state:state(),targets,signals:[],lastScan:'2026-12-07T05:00:00.000Z',jobs:[],from:monday});
 assert.equal(quiet.empty,true);
 assert.equal(agentBrief({agency:'Explicit',state:state(),targets,signals:[],lastScan:'',jobs:[],from:monday}).scan.due,true);
});

test('les résultats de l’assistant complètent sans décider à la place de l’équipe',()=>{
 const s=state({tracking:{alpha:{status:'À contacter',contact:'Julie (prod)',nextAction:'Appeler',nextDate:'2026-12-09'},beta:{status:'Contacté'}}});
 const result=agentResultSchema.parse({leads:[{id:'alpha',brief:'Studio motion parisien.',fit:82,contact:'Autre',draft:'Bonjour…',nextAction:'Écrire',nextDate:'2026-12-20'},{id:'beta',nextAction:'Relancer par mail',nextDate:'2026-12-11'},{id:'inconnu',brief:'x'}],followSignals:[{id:'s1',why:'Besoin 3D ponctuel.'},{id:'absent'}],dismissSignals:['s2','absent']});
 const {state:next,report}=applyAgentRadar(s,result,targets,[signal('s1',{leadId:'scan-buck',company:'BUCK'}),signal('s1b',{leadId:'scan-buck',company:'BUCK',score:6}),signal('s2')],'2026-12-07T09:00:00.000Z');
 assert.deepEqual([next.tracking.alpha.brief,next.tracking.alpha.fit,next.tracking.alpha.draft,next.tracking.alpha.researched],['Studio motion parisien.',82,'Bonjour…','2026-12-07T09:00:00.000Z']);
 assert.deepEqual([next.tracking.alpha.contact,next.tracking.alpha.nextAction,next.tracking.alpha.nextDate,next.tracking.alpha.status],['Julie (prod)','Appeler','2026-12-09','À contacter']);
 assert.deepEqual([next.tracking.beta.nextAction,next.tracking.beta.nextDate],['Relancer par mail','2026-12-11']);
 assert.equal(next.tracking['scan-buck'].status,'À qualifier');assert.match(next.tracking['scan-buck'].notes,/Besoin 3D ponctuel/);assert.equal(next.leads['scan-buck'].name,'BUCK');
 // La piste proposée arrive avec une action datée : l'équipe la verra dans « À faire ».
 assert.deepEqual([next.tracking['scan-buck'].nextAction,next.tracking['scan-buck'].nextDate],['Qualifier la piste','2026-12-09']);
 // Suivre une offre vaut pour tout le studio : ses autres offres quittent le tri.
 assert.deepEqual(next.dismissed,{s1:1,s1b:1,s2:1});
 assert.deepEqual(report,{researched:1,drafts:1,followed:1,dismissed:1,skipped:['inconnu','absent']});
 assert.equal(radarStateSchema.safeParse(next).success,true);
 // Un résultat vide ne change rien ; un champ inconnu ou un statut imposé est refusé.
 assert.equal(applyAgentRadar(s,agentResultSchema.parse({}),targets,[]).state,s);
 assert.equal(agentResultSchema.safeParse({leads:[{id:'alpha',status:'Gagné'}],supprimer:true}).success,false);
});

test('une demande d’analyse : file, résultat validé, trois refus, application',async()=>{
 const db=await database();
 const input={projectId:'p1',documentId:'22222222-2222-4222-8222-222222222222',fileId:'33333333-3333-4333-8333-333333333333',name:'brief.pdf',pageCount:2};
 const job=await requestBriefJob(db,'agence','u1','Film · brief.pdf',input);
 assert.equal((await requestBriefJob(db,'agence','u1','Film · brief.pdf',input)).id,job.id); // pas de doublon
 assert.equal((await listJobs(db,'autre')).length,0);
 const partial={declaredSceneCount:null,context:'Contexte',contextPages:[1],scenes:[],warnings:[]};
 const refused=await completeBriefJob(db,'agence',job.id,partial);
 assert.equal(refused.ok,false);assert.match(refused.error,/toutes les pages/);
 assert.equal((await completeBriefJob(db,'agence',job.id,{scenes:'non'})).ok,false);
 assert.deepEqual((await listJobs(db,'agence')).map(j=>[j.status,j.attempts]),[['pending',2]]);
 const analysis={...partial,scenes:[{reference:'1',title:'Ouverture',text:'Action : la porte s’ouvre.',pages:[2]}]};
 assert.equal((await completeBriefJob(db,'autre',job.id,analysis)).ok,false); // une autre agence ne peut pas répondre
 assert.deepEqual(await completeBriefJob(db,'agence',job.id,analysis),{id:job.id,ok:true,error:''});
 assert.equal((await jobOutput(db,'agence',job.id)).scenes[0].reference,'SC.01');
 assert.equal(await jobOutput(db,'autre',job.id),null);
 assert.equal((await completeBriefJob(db,'agence',job.id,analysis)).ok,false); // déjà traitée
 assert.equal(await closeJob(db,'agence',job.id,'applied'),true);assert.equal(await jobOutput(db,'agence',job.id),null);
 const second=await requestBriefJob(db,'agence','u1','Film · brief.pdf',input);assert.notEqual(second.id,job.id);
 for(let i=0;i<3;i++)await completeBriefJob(db,'agence',second.id,partial);
 assert.equal((await listJobs(db,'agence'))[0].status,'failed');
 const third=await requestBriefJob(db,'agence','u1','t',input);
 assert.equal((await failJob(db,'agence',third.id,'PDF illisible')).ok,true);assert.equal(await closeJob(db,'agence',third.id,'cancelled'),true);
 await db.engine.close();
});

test('le cockpit ne renvoie que l’essentiel : suivi, cibles compactes, offres notées',async()=>{
 const db=await database();
 const now=new Date().toISOString(),old=new Date(Date.now()-90*86400000).toISOString();
 const insert=(id,first,status,data)=>db.query("INSERT INTO atelier_radar_jobs(agency_id,id,source_id,company,title,data_json,first_seen,last_seen,missing_count,status,updated_at) VALUES('a',$1,'buck','BUCK',$2,$3,$4,$4,0,$5,$4)",[id,data.title,JSON.stringify(data),first,status]);
 await insert('j1',now,'observed',{sourceId:'buck',title:'Freelance Motion Designer',discipline:'Motion',contract:'Freelance',location:'Remote',url:'https://buck.co/j1',description:'x'.repeat(4000)});
 await insert('j2',old,'observed',{sourceId:'buck',title:'Ancien',discipline:'3D',contract:'Salarié'});
 await insert('j3',now,'not_seen',{sourceId:'buck',title:'Retirée',discipline:'3D',contract:'Freelance'});
 await insert('j4',now,'observed',{sourceId:'orple',title:'3D Motion Artist',discipline:'3D',contract:'Salarié',location:'Varsovie',url:'https://orplecg.com/jobs'});
 await db.query("INSERT INTO atelier_radar_runs(agency_id,id,status,started_at,finished_at,trigger_name,report_json,origin) VALUES('a','r1','completed',$1,$1,'manual',$2,'atelier')",[now,JSON.stringify({new:2})]);
 const cockpit=await cockpitSnapshot(db,'a');
 assert.deepEqual(cockpit.signals.map(s=>[s.id,s.leadId,s.score]).sort(),[['j1','scan-buck',7],['j4','orple-cg',1]]);
 assert.ok(!('description' in cockpit.signals[0]));
 assert.deepEqual(Object.keys(cockpit.targets[0]),['id','name','place','kind','website','linkedin','angle','fit','roles','question']);assert.equal(cockpit.targets.length,catalogue.length);
 assert.deepEqual([cockpit.revision,cockpit.lastRun.status,cockpit.lastRun.added],[0,'completed',2]);
 const saved=await saveRadarState(db,'a',followSignal(cockpit.state,cockpit.signals.find(s=>s.id==='j1')),cockpit.revision);
 assert.equal(saved.revision,1);assert.equal((await cockpitSnapshot(db,'a')).state.tracking['scan-buck'].status,'À contacter');
 assert.equal((await cockpitSnapshot(db,'vide')).lastRun,null);
 await db.engine.close();
});

test('l’analyse de l’assistant réécrit un brief importé sans perdre images ni liens',()=>{
 const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
 const image=(n,page)=>({fileId:uuid(n),caption:'',kind:'image',page,width:100,height:100});
 const task=taskSchema.parse({id:'t1',title:'Ouverture',scene:'SC.01',type:'3D',assignee:'',status:'todo',estimate:0,actual:0,blocker:'',notes:'',assetId:'',description:'texte source 1',steps:[{id:'s1',key:'a',label:'A',done:false,assignee:'',indication:'',doneAt:''}]});
 const edited={...task,id:'t2',title:'Couloir',scene:'SC.02',description:'réécrit à la main'};
 const document={id:uuid(100),fileId:uuid(101),name:'brief.pdf',fingerprint:'a'.repeat(64),pageCount:3,addedAt:'2026-12-01',warnings:['Scènes repérées dans les titres du PDF.'],modules:[
  {id:uuid(1),sceneRef:'SC.01',title:'Ouverture',text:'texte source 1',pages:[1],taskId:'t1',images:[image(11,1)]},
  {id:uuid(2),sceneRef:'SC.02',title:'Couloir',text:'texte source 2',pages:[2],taskId:'t2',images:[image(12,2)]},
  {id:uuid(3),sceneRef:'',title:'Contexte général',text:'divers',pages:[3],taskId:'',images:[image(13,3)]}]};
 const project=projectSchema.parse({id:'p1',title:'Film',client:'Client',kind:'3D',color:'lime',budget:0,externalCosts:0,received:0,deadline:'2026-12-18',status:'active',notes:'',link:'',demo:false,tasks:[task,edited],briefs:[document]});
 const analysis={declaredSceneCount:3,context:'Film de marque.',contextPages:[3],warnings:['Dialogue illisible p. 2.'],scenes:[
  {reference:'SC.01',title:'Ouverture sur la ville',text:'Action : plan large.',pages:[1]},
  {reference:'SC.02',title:'Couloir',text:'Action : travelling.',pages:[2]},
  {reference:'SC.03',title:'Final',text:'Action : logo.',pages:[2]}]};
 const {project:next,created,linked}=applySceneAnalysis(project,document.id,analysis);
 assert.deepEqual([created,linked],[1,2]);
 const doc=next.briefs[0];
 assert.equal(doc.id,document.id);assert.equal(next.briefs.length,1);
 assert.deepEqual(doc.modules.map(m=>[m.sceneRef,m.title]),[['','Brief général'],['SC.01','Ouverture sur la ville'],['SC.02','Couloir'],['SC.03','Final']]);
 assert.deepEqual(doc.modules.slice(1,3).map(m=>m.taskId),['t1','t2']);
 const all=doc.modules.flatMap(m=>m.images.map(i=>i.fileId));
 for(const n of [11,12,13])assert.ok(all.includes(uuid(n)),'image '+n+' conservée');
 assert.ok(doc.warnings.includes('Dialogue illisible p. 2.'));
 // La scène non retouchée reçoit le nouveau texte ; celle réécrite à la main est laissée telle quelle.
 assert.equal(next.tasks.find(t=>t.id==='t1').description,'Action : plan large.');
 assert.equal(next.tasks.find(t=>t.id==='t2').description,'réécrit à la main');
 const fresh=next.tasks.find(t=>t.scene==='SC.03');
 assert.equal(next.tasks.length,3);assert.equal(fresh.title,'Final');assert.equal(doc.modules[3].taskId,fresh.id);
 assert.equal(projectSchema.safeParse(next).success,true);
 assert.throws(()=>applySceneAnalysis(project,uuid(999),analysis),/retiré/);
});
