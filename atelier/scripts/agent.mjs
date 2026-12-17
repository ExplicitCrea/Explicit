#!/usr/bin/env node
// Passerelle entre Claude et Atelier.
//
// Atelier n'appelle aucune IA : c'est Claude, sur l'abonnement de l'équipe, qui
// vient lire le dossier du jour avec une clé dédiée (créée dans Atelier, Radar →
// Claude), fait le travail, puis rend ses résultats. Voir agent/ROUTINE.md.
//
//   node scripts/agent.mjs login            enregistre l'adresse et la clé (à lancer soi-même, une fois)
//   node scripts/agent.mjs status           vérifie la connexion
//   node scripts/agent.mjs brief            affiche le dossier du jour (JSON)
//   node scripts/agent.mjs file <id> <pdf>  télécharge le PDF d'une demande d'analyse
//   node scripts/agent.mjs submit <json>    rend un résultat
//   node scripts/agent.mjs scan             lance un scan du Radar
//   node scripts/agent.mjs logout           efface la clé de cet ordinateur
//
// La clé reste hors du dépôt : ~/.atelier/agent.json, ou les variables
// ATELIER_URL et ATELIER_KEY. Elle ne part que vers l'adresse enregistrée.
import {chmod,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {createInterface} from 'node:readline';

const store=process.env.ATELIER_AGENT_FILE||join(homedir(),'.atelier','agent.json');
const defaultUrl='https://www.explicitcrea.com/atelier';
const fail=message=>{console.error(message);process.exit(1);};

function cleanUrl(value){
  let url;
  try{url=new URL(String(value).trim());}catch{fail('Adresse invalide. Exemple : '+defaultUrl);}
  const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  if(url.protocol!=='https:'&&!(url.protocol==='http:'&&local))fail('Adresse refusée : https obligatoire (http seulement pour localhost).');
  return url.origin+url.pathname.replace(/\/+$/,'');
}
const cleanKey=value=>/^atg_[0-9a-f]{64}$/.test(String(value).trim())?String(value).trim():fail('Clé invalide. Elle commence par atg_ et se crée dans Atelier : Radar → Claude.');

async function config(){
  if(process.env.ATELIER_KEY)return {url:cleanUrl(process.env.ATELIER_URL||defaultUrl),key:cleanKey(process.env.ATELIER_KEY)};
  let saved;
  try{saved=JSON.parse(await readFile(store,'utf8'));}catch{fail('Atelier n’est pas encore branché sur cet ordinateur. Lance : node scripts/agent.mjs login');}
  return {url:cleanUrl(saved.url),key:cleanKey(saved.key)};
}

async function call(query='',init={}){
  const {url,key}=await config();
  let response;
  // redirect:'error' : la clé ne suit jamais une redirection vers une autre adresse.
  try{response=await fetch(url+'/api/agent'+query,{...init,redirect:'error',signal:AbortSignal.timeout(180000),headers:{...init.headers,'X-Atelier-Key':key}});}
  catch(error){fail('Atelier est injoignable ('+url+') : '+(error instanceof Error?error.message:error));}
  if(response.ok)return response;
  let message='';
  try{message=(await response.json()).error||'';}catch{}
  fail('Atelier a répondu '+response.status+(message?' : '+message:'.'));
}

function ask(question,hidden=false){
  const rl=createInterface({input:process.stdin,output:process.stdout});
  return new Promise(done=>{
    // Saisie masquée : la clé n'apparaît ni à l'écran ni dans l'historique du terminal.
    if(hidden)rl._writeToOutput=text=>{if(text.includes(question))rl.output.write(question);};
    rl.question(question,answer=>{rl.close();if(hidden)process.stdout.write('\n');done(answer.trim());});
  });
}

const commands={
  async login(){
    if(!process.stdin.isTTY)fail('À lancer toi-même dans un terminal : la clé ne doit passer ni par Claude ni par une conversation.');
    const url=cleanUrl(await ask('Adresse d’Atelier ['+defaultUrl+'] : ')||defaultUrl);
    const key=cleanKey(await ask('Clé Claude (atg_…) : ',true));
    await mkdir(dirname(store),{recursive:true});
    await writeFile(store,JSON.stringify({url,key},null,2)+'\n',{mode:0o600});
    await chmod(store,0o600).catch(()=>{});
    console.log('Clé enregistrée dans '+store+'.');
    await commands.status();
  },
  async logout(){await rm(store,{force:true});console.log('Clé effacée de cet ordinateur. Pense à la révoquer dans Atelier.');},
  async status(){
    const brief=await(await call()).json();
    console.log('Branché sur « '+brief.agency+' » · à rechercher : '+brief.research.length+' · relances : '+brief.followUps.length+' · signaux : '+brief.signals.length+' · briefs PDF : '+brief.jobs.length+(brief.scan.due?' · scan à lancer':''));
  },
  async brief(){console.log(JSON.stringify(await(await call()).json(),null,2));},
  async file(id,target){
    if(!/^[0-9a-f-]{36}$/.test(id||'')||!/\.pdf$/i.test(target||''))fail('Usage : node scripts/agent.mjs file <id de la demande> <fichier.pdf>');
    const bytes=Buffer.from(await(await call('?file='+id)).arrayBuffer());
    if(bytes.length>25*1024*1024||bytes.subarray(0,5).toString('latin1')!=='%PDF-')fail('Le fichier reçu n’est pas un PDF valide.');
    await mkdir(dirname(resolve(target)),{recursive:true});
    await writeFile(resolve(target),bytes);
    console.log(resolve(target)+' ('+Math.round(bytes.length/1024)+' Ko)');
  },
  async submit(path){
    if(!path)fail('Usage : node scripts/agent.mjs submit <resultat.json>');
    let body;
    try{body=JSON.stringify(JSON.parse(await readFile(resolve(path),'utf8')));}catch(error){fail('Résultat illisible : '+(error instanceof Error?error.message:error));}
    console.log(JSON.stringify(await(await call('',{method:'POST',headers:{'Content-Type':'application/json'},body})).json(),null,2));
  },
  async scan(){console.log(JSON.stringify((await(await call('',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"scan":true}'})).json()).scan,null,2));},
};

const [name,...args]=process.argv.slice(2);
if(!commands[name])fail('Commandes : login, status, brief, file <id> <fichier.pdf>, submit <resultat.json>, scan, logout');
await commands[name](...args);
