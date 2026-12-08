import test from 'node:test';
import assert from 'node:assert/strict';
import {createSeed} from '../lib/studio.ts';
import {quickSummary} from '../lib/quick-summary.ts';

const real=()=>{const w=createSeed();return {...w,projects:w.projects.map(p=>({...p,demo:false}))};};

test('le résumé de l’extension exclut les exemples et les projets livrés',()=>{
 const w=createSeed();
 assert.ok(w.projects.length>0&&w.projects.every(p=>p.demo));
 assert.equal(quickSummary(w,{agency:'Explicit Crea',profileId:null}).projects.length,0);
 const r=real();r.projects[0]={...r.projects[0],status:'delivered'};
 const s=quickSummary(r,{agency:'Explicit Crea',profileId:null});
 assert.ok(!s.projects.some(p=>p.id===r.projects[0].id));
});

test('le résumé ne transmet ni budget, ni notes, ni brief',()=>{
 const s=quickSummary(real(),{agency:'Explicit Crea',profileId:null});
 const json=JSON.stringify(s);
 for(const field of ['budget','received','externalCosts','notes','briefs','indication','source'])assert.ok(!json.includes('"'+field+'"'),field);
 for(const p of s.projects){assert.ok(p.progress>=0&&p.progress<=100);assert.ok(p.done<=p.total);}
});

test('mes tâches ne contiennent que celles du profil, non terminées, bloquées et à valider en tête',()=>{
 const w=real();
 const people=[...new Set(w.projects.flatMap(p=>p.tasks.map(t=>t.assignee)).filter(Boolean))];
 assert.ok(people.length);
 const me=people[0];
 const s=quickSummary(w,{agency:'A',profileId:me});
 assert.ok(s.myTasks.length>0);
 const byId=new Map(w.projects.flatMap(p=>p.tasks).map(t=>[t.id,t]));
 for(const t of s.myTasks){const src=byId.get(t.id);assert.notEqual(src.status,'done');assert.ok(src.assignee===me||src.coAssignees.includes(me)||src.steps.some(x=>!x.done&&x.assignee===me));}
 const order={blocked:0,review:1,doing:2,todo:3};
 for(let i=1;i<s.myTasks.length;i++)assert.ok(order[s.myTasks[i-1].status]<=order[s.myTasks[i].status]);
 assert.equal(quickSummary(w,{agency:'A',profileId:'inconnu'}).myTasks.length,0);
});

test('les échéances couvrent les 7 prochains jours et les retards, triées par date',()=>{
 const w=real();const from=w.projects[0].deadline;
 const s=quickSummary(w,{agency:'A',profileId:null,from});
 assert.ok(s.deadlines.some(d=>d.projectId===w.projects[0].id&&d.kind==='project'&&d.daysLeft===0));
 for(const d of s.deadlines)assert.ok(d.daysLeft<=7);
 for(let i=1;i<s.deadlines.length;i++)assert.ok(s.deadlines[i-1].date<=s.deadlines[i].date);
});
