import { daysUntil, taskAssignees, taskProgress, today, type Task, type Workspace } from './studio.ts';

// Read-only digest for the Chrome extension. It carries titles, dates and
// progress only: no budgets, clients' invoices, notes, briefs or files.
export type QuickProject={id:string;title:string;client:string;color:string;deadline:string;daysLeft:number;status:'active'|'paused'|'delivered';orderValidated:boolean;progress:number;done:number;total:number;review:number;blocked:number};
export type QuickTask={id:string;projectId:string;projectTitle:string;title:string;scene:string;status:Task['status'];deadline:string;daysLeft:number|null;progress:number};
export type QuickDeadline={id:string;projectId:string;title:string;projectTitle:string;date:string;daysLeft:number;kind:'project'|'task'};
export type QuickSummary={generatedAt:string;agency:string;profile:{id:string;name:string;color:string}|null;projects:QuickProject[];myTasks:QuickTask[];deadlines:QuickDeadline[]};

const statusOrder:Record<Task['status'],number>={blocked:0,review:1,doing:2,todo:3,done:4};

export function quickSummary(w:Workspace,options:{agency:string;profileId:string|null;from?:string}):QuickSummary{
  const from=options.from??today();
  const projects=w.projects.filter(p=>!p.demo&&p.status!=='delivered');
  const profile=options.profileId?w.profiles.find(p=>p.id===options.profileId)??null:null;
  const summary:QuickProject[]=projects.map(p=>{
    const tasks=p.tasks;
    const progress=tasks.length?Math.round(tasks.reduce((n,t)=>n+taskProgress(t),0)/tasks.length):0;
    return {id:p.id,title:p.title,client:p.client,color:p.color,deadline:p.deadline,daysLeft:daysUntil(p.deadline,from),status:p.status as QuickProject['status'],orderValidated:p.orderValidated,progress,done:tasks.filter(t=>t.status==='done').length,total:tasks.length,review:tasks.filter(t=>t.status==='review').length,blocked:tasks.filter(t=>t.status==='blocked').length};
  }).sort((a,b)=>Number(b.status==='active')-Number(a.status==='active')||a.daysLeft-b.daysLeft);
  const myTasks:QuickTask[]=profile?projects.filter(p=>p.status==='active').flatMap(p=>p.tasks.filter(t=>t.status!=='done'&&(taskAssignees(t).includes(profile.id)||t.steps.some(s=>!s.done&&s.assignee===profile.id))).map(t=>({id:t.id,projectId:p.id,projectTitle:p.title,title:t.title,scene:t.scene,status:t.status,deadline:t.deadline,daysLeft:t.deadline?daysUntil(t.deadline,from):null,progress:taskProgress(t)}))).sort((a,b)=>statusOrder[a.status]-statusOrder[b.status]||(a.daysLeft??9999)-(b.daysLeft??9999)).slice(0,40):[];
  const deadlines:QuickDeadline[]=projects.filter(p=>p.status==='active').flatMap(p=>[
    {id:p.id,projectId:p.id,title:p.title,projectTitle:p.client,date:p.deadline,daysLeft:daysUntil(p.deadline,from),kind:'project' as const},
    ...p.tasks.filter(t=>t.deadline&&t.status!=='done').map(t=>({id:t.id,projectId:p.id,title:t.title,projectTitle:p.title,date:t.deadline,daysLeft:daysUntil(t.deadline,from),kind:'task' as const})),
  ]).filter(d=>d.daysLeft<=7).sort((a,b)=>a.date.localeCompare(b.date)).slice(0,30);
  return {generatedAt:new Date().toISOString(),agency:options.agency,profile:profile?{id:profile.id,name:profile.name,color:profile.color}:null,projects:summary.slice(0,30),myTasks,deadlines};
}
