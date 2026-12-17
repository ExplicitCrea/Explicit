import 'server-only';
export {localDemo,demoIdentity} from './local-demo-flag';

type Rows=Record<string,unknown>[];
type Full={rows:Rows;rowCount:number};
type Pending={text:string;args:unknown[];full:boolean;then:<T>(ok:(v:Rows|Full)=>T,ko?:(e:unknown)=>T)=>Promise<T>};

// Chargé à l'exécution seulement, pour que le paquet de développement PGlite
// n'entre jamais dans le build de production.
const load=new Function('m','return import(m)') as (m:string)=>Promise<{PGlite:new(dir?:string)=>{query:(t:string,a?:unknown[])=>Promise<{rows:Rows;affectedRows?:number}>;transaction:<T>(fn:(tx:{query:(t:string,a?:unknown[])=>Promise<{rows:Rows;affectedRows?:number}>})=>Promise<T>)=>Promise<T>}}>;
// Une seule instance par processus, gardée hors du module : le rechargement à
// chaud de Next réévalue ce fichier, et deux instances PGlite ouvertes sur le
// même dossier corrompent la base.
const held=globalThis as typeof globalThis&{__atelierDemoDb?:Promise<InstanceType<Awaited<ReturnType<typeof load>>['PGlite']>>};
const db=()=>held.__atelierDemoDb??=load('@electric-sql/pglite').then(m=>new m.PGlite(process.env.ATELIER_DEMO_DB||'./.atelier-demo-db'));
const shape=(r:{rows:Rows;affectedRows?:number},full:boolean):Rows|Full=>full?{rows:r.rows,rowCount:r.affectedRows??r.rows.length}:r.rows;

// Même forme que le client Neon utilisé par lib/vercel-runtime.ts :
// query() renvoie une requête différée, transaction() les exécute en bloc.
export function demoSql(){
  const query=(text:string,args:unknown[]=[],options?:{fullResults?:boolean}):Pending=>({text,args,full:!!options?.fullResults,then(ok,ko){return db().then(d=>d.query(text,args)).then(r=>shape(r,!!options?.fullResults)).then(ok,ko);}});
  const transaction=async(queries:Pending[],options?:{fullResults?:boolean})=>(await db()).transaction(async tx=>{const out:(Rows|Full)[]=[];for(const q of queries)out.push(shape(await tx.query(q.text,q.args),!!options?.fullResults));return out;});
  return {query,transaction};
}

// Fichiers privés : un dossier local à la place de Vercel Blob.
export const demoBucket={
  async put(key:string,bytes:Uint8Array){const fs=await import('node:fs/promises');const path=await import('node:path');const file=path.resolve('.atelier-demo-files',key.replace(/[^a-zA-Z0-9._/-]/g,'_'));await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,bytes);return {pathname:key};},
  async get(key:string){const fs=await import('node:fs/promises');const path=await import('node:path');try{const bytes=await fs.readFile(path.resolve('.atelier-demo-files',key.replace(/[^a-zA-Z0-9._/-]/g,'_')));return {body:new Blob([bytes]).stream(),size:bytes.length};}catch{return null;}},
  async delete(key:string){const fs=await import('node:fs/promises');const path=await import('node:path');await fs.rm(path.resolve('.atelier-demo-files',key.replace(/[^a-zA-Z0-9._/-]/g,'_')),{force:true});},
};
