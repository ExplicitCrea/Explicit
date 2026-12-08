import {DEFAULT_URL,settings,fetchSummary,originPattern} from './shared.js';

const extension=typeof chrome!=='undefined'&&!!chrome.storage;
const $=id=>document.getElementById(id);
const colors={lime:'#a7c96b',violet:'#8a76c2',blue:'#6fa39a',peach:'#d99a6c'};
const statusLabels={todo:'À faire',doing:'En cours',review:'À valider',done:'Terminé',blocked:'Bloqué'};
let summary=null,tab='projects',baseUrl=DEFAULT_URL;

// DOM helper: all data goes through textContent, never HTML.
function h(tag,attrs={},...children){const el=document.createElement(tag);for(const [k,v] of Object.entries(attrs)){if(k==='class')el.className=v;else if(k==='style')el.style.cssText=v;else if(k.startsWith('on'))el.addEventListener(k.slice(2),v);else el.setAttribute(k,v);}for(const c of children.flat())if(c!==null&&c!==undefined&&c!==false)el.append(c instanceof Node?c:String(c));return el;}
function when(days){if(days<0)return {text:'En retard · '+(-days)+' j',cls:'late'};if(days===0)return {text:'Aujourd’hui',cls:'late'};if(days===1)return {text:'Demain',cls:'soon'};if(days<=7)return {text:'Dans '+days+' j',cls:'soon'};return {text:'Dans '+days+' j',cls:''};}
const tag=(text,cls='')=>h('span',{class:'tag '+cls},text);
function open(projectId){const url=baseUrl+'/'+(projectId?'?project='+encodeURIComponent(projectId):'');if(extension)chrome.tabs.create({url});else window.open(url,'_blank','noopener');}

function projectItem(p){
  const w=when(p.daysLeft);
  return h('li',{},h('button',{class:'item',title:'Ouvrir '+p.title,onclick:()=>open(p.id)},
    h('div',{class:'line'},h('span',{class:'dot',style:'background:'+(colors[p.color]||colors.violet)}),h('span',{class:'title'},p.title),h('span',{class:'pct'},p.progress+' %')),
    h('div',{class:'bar'},h('span',{style:'width:'+p.progress+'%'})),
    h('div',{class:'meta'},
      p.status==='paused'?tag('En pause'):p.orderValidated?null:tag('Commande à valider','pending'),
      h('span',{},p.done+' / '+p.total+' terminés'),
      p.review?tag(p.review+' à valider','review'):null,
      p.blocked?tag(p.blocked+' bloqué'+(p.blocked>1?'s':''),'blocked'):null,
      tag(w.text,w.cls))));
}
function taskItem(t){
  const w=t.daysLeft===null?null:when(t.daysLeft);
  return h('li',{},h('button',{class:'item',title:'Ouvrir '+t.projectTitle,onclick:()=>open(t.projectId)},
    h('div',{class:'line'},h('span',{class:'title'},t.title),tag(statusLabels[t.status]||t.status,t.status)),
    h('div',{class:'meta',style:'margin-left:0'},h('span',{},t.projectTitle+(t.scene?' · '+t.scene:'')),t.progress?h('span',{},t.progress+' %'):null,w?tag(w.text,w.cls):null)));
}
function deadlineItem(d){
  const w=when(d.daysLeft);
  return h('li',{},h('button',{class:'item',title:'Ouvrir le projet',onclick:()=>open(d.projectId)},
    h('div',{class:'line'},h('span',{class:'title'},d.title),tag(w.text,w.cls)),
    h('div',{class:'meta',style:'margin-left:0'},h('span',{},d.kind==='project'?'Livraison du projet'+(d.projectTitle?' · '+d.projectTitle:''):d.projectTitle),h('span',{},new Date(d.date+'T12:00:00Z').toLocaleDateString('fr-FR',{weekday:'short',day:'numeric',month:'short'})))));
}
const empty=(title,text)=>h('li',{class:'empty'},h('b',{},title),text);

function render(){
  const list=$('list');list.replaceChildren();
  for(const b of document.querySelectorAll('[data-tab]'))b.setAttribute('aria-selected',String(b.dataset.tab===tab));
  if(!summary)return;
  $('agency').textContent=summary.agency+(summary.profile?' · '+summary.profile.name:'');
  $('count-projects').textContent=summary.projects.length||'';
  $('count-tasks').textContent=summary.myTasks.length||'';
  $('count-deadlines').textContent=summary.deadlines.length||'';
  if(tab==='projects'){
    const active=summary.projects.filter(p=>p.status==='active'),paused=summary.projects.filter(p=>p.status!=='active');
    if(!summary.projects.length)list.append(empty('Aucune production en cours','Les projets livrés et les exemples ne sont pas affichés.'));
    list.append(...active.map(projectItem));
    if(paused.length)list.append(h('li',{class:'group'},'En pause'),...paused.map(projectItem));
  }else if(tab==='tasks'){
    if(!summary.profile)list.append(empty('Profil non relié','Dans Atelier, relie ton compte à un profil de production pour voir tes tâches.'));
    else if(!summary.myTasks.length)list.append(empty('Rien sur ta liste','Aucune tâche ouverte ne t’est attribuée.'));
    else list.append(...summary.myTasks.map(taskItem));
  }else{
    if(!summary.deadlines.length)list.append(empty('Semaine dégagée','Aucune échéance dans les 7 prochains jours.'));
    else list.append(...summary.deadlines.map(deadlineItem));
  }
  $('updated').textContent='Mis à jour à '+new Date(summary.generatedAt).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'});
}

function showSetup(show,message=''){$('main').hidden=show;$('setup').hidden=!show;$('setup-error').textContent=message;}
function setStatus(text,error=false){const s=$('status');s.textContent=text;s.classList.toggle('error',error);}

async function load(){
  $('refresh').classList.add('spin');
  try{
    summary=extension?await fetchSummary():demoSummary();
    setStatus('');showSetup(false);render();
    if(extension)chrome.runtime.sendMessage({type:'summary',summary}).catch(()=>{});
  }catch(e){
    if(e.code==='setup')showSetup(true,summary?e.message:'');
    else setStatus(e.message+(summary?' Affichage de la dernière version.':''),true);
  }finally{$('refresh').classList.remove('spin');}
}

for(const b of document.querySelectorAll('[data-tab]'))b.addEventListener('click',()=>{tab=b.dataset.tab;render();});
$('refresh').addEventListener('click',()=>void load());
$('open').addEventListener('click',()=>open(''));
$('gear').addEventListener('click',async()=>{const s=extension?await settings():{url:baseUrl,key:''};$('url').value=s.url;$('key').value='';$('key').placeholder=s.key?'Clé enregistrée · colle une nouvelle clé pour la remplacer':'atl_…';$('forget').hidden=!s.key;showSetup(true);});
$('cancel').addEventListener('click',()=>{if(summary)showSetup(false);});
$('forget').addEventListener('click',async()=>{if(extension){await chrome.storage.local.remove(['atelierKey','lastSummary']);await chrome.action.setBadgeText({text:''});}summary=null;$('list').replaceChildren();$('forget').hidden=true;$('setup-error').textContent='Clé retirée de cet ordinateur. Pense à la révoquer dans Atelier.';});
$('save').addEventListener('click',async()=>{
  const key=$('key').value.trim(),rawUrl=$('url').value.trim()||DEFAULT_URL;
  let url;try{url=new URL(rawUrl);if(url.protocol!=='https:')throw 0;}catch{$('setup-error').textContent='L’adresse doit commencer par https://';return;}
  if(key&&!/^atl_[0-9a-f]{64}$/.test(key)){$('setup-error').textContent='Cette clé n’a pas le bon format. Copie-la de nouveau depuis Atelier.';return;}
  if(!extension){showSetup(false);return;}
  const clean=url.origin+url.pathname.replace(/\/+$/,'');
  if(!/(^|\.)explicitcrea\.com$/.test(url.hostname)){const ok=await chrome.permissions.request({origins:[originPattern(clean)]});if(!ok){$('setup-error').textContent='Chrome doit autoriser cette adresse pour lire Atelier.';return;}}
  const current=await settings();
  if(!key&&!current.key){$('setup-error').textContent='Colle ta clé de suivi.';return;}
  await chrome.storage.local.set({atelierUrl:clean,...(key?{atelierKey:key}:{})});baseUrl=clean;
  await load();
});

// Sans Chrome (aperçu de la maquette) : données fictives.
function demoSummary(){const d=n=>{const x=new Date();x.setDate(x.getDate()+n);return x.toISOString().slice(0,10);};return {generatedAt:new Date().toISOString(),agency:'Explicit Crea',profile:{id:'louis',name:'Louis',color:'#8a76c2'},
  projects:[{id:'p1',title:'McSkyz — Affaire Las Vegas',client:'McSkyz',color:'violet',deadline:d(5),daysLeft:5,status:'active',orderValidated:true,progress:62,done:14,total:24,review:3,blocked:1},{id:'p2',title:'Montage YouTube — Épisode 12',client:'Chaîne client',color:'lime',deadline:d(1),daysLeft:1,status:'active',orderValidated:true,progress:85,done:5,total:6,review:1,blocked:0},{id:'p3',title:'Documentaire hybride — Teaser',client:'Prod. partenaire',color:'blue',deadline:d(18),daysLeft:18,status:'active',orderValidated:false,progress:10,done:1,total:12,review:0,blocked:0},{id:'p4',title:'Pack réseaux sociaux',client:'Marque',color:'peach',deadline:d(30),daysLeft:30,status:'paused',orderValidated:true,progress:40,done:2,total:5,review:0,blocked:0}],
  myTasks:[{id:'t1',projectId:'p1',projectTitle:'McSkyz — Affaire Las Vegas',title:'Scène 07 — Parking souterrain',scene:'SC.07',status:'blocked',deadline:d(2),daysLeft:2,progress:50},{id:'t2',projectId:'p1',projectTitle:'McSkyz — Affaire Las Vegas',title:'Scène 03A — Bureau du président',scene:'SC.03A',status:'review',deadline:d(1),daysLeft:1,progress:90},{id:'t3',projectId:'p2',projectTitle:'Montage YouTube — Épisode 12',title:'Montage — version 2',scene:'',status:'doing',deadline:d(1),daysLeft:1,progress:60},{id:'t4',projectId:'p1',projectTitle:'McSkyz — Affaire Las Vegas',title:'Scène 11 — Hall du casino',scene:'SC.11',status:'todo',deadline:'',daysLeft:null,progress:0}],
  deadlines:[{id:'x0',projectId:'p1',title:'Scène 05 — Ruelle',projectTitle:'McSkyz — Affaire Las Vegas',date:d(-1),daysLeft:-1,kind:'task'},{id:'x1',projectId:'p2',title:'Montage YouTube — Épisode 12',projectTitle:'Chaîne client',date:d(1),daysLeft:1,kind:'project'},{id:'x2',projectId:'p1',title:'Scène 07 — Parking souterrain',projectTitle:'McSkyz — Affaire Las Vegas',date:d(2),daysLeft:2,kind:'task'},{id:'x3',projectId:'p1',title:'McSkyz — Affaire Las Vegas',projectTitle:'McSkyz',date:d(5),daysLeft:5,kind:'project'}]};}

(async()=>{
  if(extension){const s=await settings();baseUrl=s.url;const {lastSummary}=await chrome.storage.local.get('lastSummary');if(lastSummary){summary=lastSummary;render();}if(!s.key){showSetup(true);return;}}
  await load();
})();
