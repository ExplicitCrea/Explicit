// Mode démo local : `npm run demo`
// Lance Atelier sans Clerk, Neon ni Blob (voir lib/local-demo-flag.ts), avec
// une base PGlite locale et un utilisateur fictif. Avant de démarrer, les
// fichiers publics (polices, logos, moteurs PDF/OCR) absents du dépôt sont
// restaurés dans public/ : d'abord depuis node_modules, sinon depuis le site
// en production. Chaque fichier est comparé à l'empreinte d'asset-manifest.json
// avant d'être écrit ; un fichier qui ne correspond pas est ignoré.
import {spawn,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdir,readFile,readdir,rename,stat,writeFile} from 'node:fs/promises';
import {dirname,join,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const publicDir=join(root,'public');
const origin='https://atelier.explicitcrea.com/atelier/';
const hash=bytes=>createHash('sha1').update(Buffer.from('blob '+bytes.length+'\0')).update(bytes).digest('hex');

async function walk(dir,out=[],depth=0){
  let entries=[];try{entries=await readdir(dir,{withFileTypes:true});}catch{return out;}
  for(const entry of entries){
    const full=join(dir,entry.name);
    if(entry.isDirectory()){if(depth<5&&entry.name!=='node_modules')await walk(full,out,depth+1);}
    else if(entry.isFile())out.push(full);
  }
  return out;
}

async function restoreAssets(){
  const manifest=JSON.parse(await readFile(join(root,'asset-manifest.json'),'utf8'));
  const missing=[];
  for(const file of manifest){
    const target=resolve(publicDir,file.path);
    if(!target.startsWith(publicDir+sep))throw new Error('Chemin d’asset invalide : '+file.path);
    try{if(hash(await readFile(target))===file.sha)continue;}catch{}
    missing.push({...file,target});
  }
  if(!missing.length)return;
  // 1. Copies vérifiées depuis les paquets déjà installés.
  const bySize=new Map();
  for(const pkg of ['pdfjs-dist','tesseract.js','tesseract.js-core','@tesseract.js-data','@fontsource','@fontsource-variable']){
    for(const path of await walk(join(root,'node_modules',pkg))){
      try{const {size}=await stat(path);if(!bySize.has(size))bySize.set(size,[]);bySize.get(size).push(path);}catch{}
    }
  }
  const remote=[];
  for(const file of missing){
    let bytes=null;
    for(const candidate of bySize.get(file.size)||[]){
      try{const data=await readFile(candidate);if(hash(data)===file.sha){bytes=data;break;}}catch{}
    }
    if(bytes){await mkdir(dirname(file.target),{recursive:true});await writeFile(file.target,bytes);}
    else remote.push(file);
  }
  // 2. Le reste (logos, polices, modèle de budget) vient du site en production.
  let failed=0;
  for(let at=0;at<remote.length;at+=6){
    await Promise.all(remote.slice(at,at+6).map(async file=>{
      try{
        const response=await fetch(origin+file.path,{redirect:'error',signal:AbortSignal.timeout(60000)});
        if(!response.ok)throw new Error('HTTP '+response.status);
        const bytes=Buffer.from(await response.arrayBuffer());
        if(bytes.length!==file.size||hash(bytes)!==file.sha)throw new Error('empreinte différente');
        await mkdir(dirname(file.target),{recursive:true});await writeFile(file.target,bytes);
      }catch(error){failed++;console.warn('  asset non restauré : '+file.path+' ('+error.message+')');}
    }));
  }
  console.log('Assets : '+(missing.length-failed)+' restauré(s)'+(failed?', '+failed+' indisponible(s) — l’interface peut manquer d’une image ou d’une police.':'.'));
}

// Une base abîmée (arrêt brutal pendant une écriture) bloquerait tout le
// démarrage : elle est mise de côté, jamais supprimée, et la démo repart d'une
// base neuve.
async function checkDatabase(){
  const dir=resolve(root,process.env.ATELIER_DEMO_DB||'.atelier-demo-db');
  try{await stat(join(dir,'PG_VERSION'));}catch{return;}
  const check=spawnSync(process.execPath,[join(root,'scripts','demo-db-check.mjs'),dir],{cwd:root,stdio:'ignore',timeout:120000});
  if(check.status===0)return;
  const aside=dir+'.illisible-'+new Date().toISOString().slice(0,19).replace(/[:T]/g,'-');
  await rename(dir,aside);
  console.warn('Base de démo illisible : mise de côté dans '+aside+'. La démo repart d’une base neuve.');
}

await restoreAssets();
await checkDatabase();
const port=process.env.PORT||'3210';
const next=join(root,'node_modules','next','dist','bin','next');
console.log('Atelier · mode démo local → http://localhost:'+port+'/atelier');
const child=spawn(process.execPath,[next,'dev','-p',port],{cwd:root,stdio:'inherit',env:{...process.env,ATELIER_LOCAL_DEMO:'1',NEXT_PUBLIC_ATELIER_LOCAL_DEMO:'1'}});
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>child.kill(signal));
child.on('exit',code=>process.exit(code??0));
