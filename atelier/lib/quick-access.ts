import { env } from '@/lib/vercel-runtime';
import { AccessError, type AccountContext } from './agencies';

// Personal read-only keys for the Chrome extension. Only a SHA-256 hash is
// stored; the key itself is shown once. A key reads the summary of one agency
// for one member, and stops working as soon as it is revoked or the member
// leaves the agency.
const db=()=>{if(!env.DB)throw new Error('Base indisponible');return env.DB;};
export const hashKey=async(value:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))).map(v=>v.toString(16).padStart(2,'0')).join('');
const MAX_KEYS=10;
export type QuickKeyRow={token_hash:string;label:string;created_at:string;last_used_at:string|null};

// Deux portées : 'read' (extension Chrome, lecture seule, préfixe atl_) et
// 'agent' (Claude, préfixe atg_) qui lit le dossier de l'assistant et rend ses
// résultats. Une clé d'une portée est refusée sur les routes de l'autre.
export type KeyScope='read'|'agent';
export async function createQuickKey(ctx:AccountContext,label:string,scope:KeyScope='read'){
  const name=label.trim().slice(0,60)||(scope==='agent'?'Claude':'Extension Chrome');
  const count=await db().prepare('SELECT COUNT(*) AS n FROM atelier_access_tokens WHERE user_id=? AND agency_id=? AND revoked=0').bind(ctx.userId,ctx.agency.id).first<{n:number|string}>();
  if(Number(count?.n??0)>=MAX_KEYS)throw new AccessError('10 clés actives maximum. Révoque une ancienne clé.',409);
  const key=(scope==='agent'?'atg_':'atl_')+crypto.randomUUID().replace(/-/g,'')+crypto.randomUUID().replace(/-/g,'');
  await db().prepare('INSERT INTO atelier_access_tokens (token_hash,agency_id,user_id,label,created_at,revoked,scope) VALUES (?,?,?,?,?,0,?)').bind(await hashKey(key),ctx.agency.id,ctx.userId,name,new Date().toISOString(),scope).run();
  return {key,label:name};
}

export async function listQuickKeys(ctx:AccountContext,scope:KeyScope='read'){
  const result=await db().prepare('SELECT token_hash,label,created_at,last_used_at FROM atelier_access_tokens WHERE user_id=? AND agency_id=? AND revoked=0 AND scope=? ORDER BY created_at DESC').bind(ctx.userId,ctx.agency.id,scope).all<QuickKeyRow>();
  return result.results;
}

export async function revokeQuickKey(ctx:AccountContext,tokenHash:string){
  await db().prepare('UPDATE atelier_access_tokens SET revoked=1 WHERE token_hash=? AND user_id=? AND agency_id=?').bind(tokenHash,ctx.userId,ctx.agency.id).run();
}

// Resolves a key to the agency workspace and the member's production profile.
// Membership is checked on every call, as for signed-in requests.
export async function resolveQuickKey(key:string){
  if(!/^atl_[0-9a-f]{64}$/.test(key))return null;
  const tokenHash=await hashKey(key);
  const row=await db().prepare('SELECT a.name,a.workspace_key,m.profile_id FROM atelier_access_tokens t JOIN atelier_memberships m ON m.agency_id=t.agency_id AND m.user_id=t.user_id JOIN atelier_agencies a ON a.id=t.agency_id WHERE t.token_hash=? AND t.revoked=0 AND t.scope=?').bind(tokenHash,'read').first<{name:string;workspace_key:string;profile_id:string|null}>();
  if(!row)return null;
  await db().prepare('UPDATE atelier_access_tokens SET last_used_at=? WHERE token_hash=?').bind(new Date().toISOString(),tokenHash).run();
  return row;
}

// Clé de l'assistant : même contrôle d'appartenance à chaque appel, et le
// membre doit pouvoir modifier l'agence (un lecteur ne peut rien écrire).
export type AgentAccess={agency_id:string;name:string;workspace_key:string;owner_id:string;user_id:string;profile_id:string|null;role:string};
export async function resolveAgentKey(key:string){
  if(!/^atg_[0-9a-f]{64}$/.test(key))return null;
  const tokenHash=await hashKey(key);
  const row=await db().prepare('SELECT a.id AS agency_id,a.name,a.workspace_key,a.owner_id,m.user_id,m.profile_id,m.role FROM atelier_access_tokens t JOIN atelier_memberships m ON m.agency_id=t.agency_id AND m.user_id=t.user_id JOIN atelier_agencies a ON a.id=t.agency_id WHERE t.token_hash=? AND t.revoked=0 AND t.scope=?').bind(tokenHash,'agent').first<AgentAccess>();
  if(!row||row.role==='viewer')return null;
  await db().prepare('UPDATE atelier_access_tokens SET last_used_at=? WHERE token_hash=?').bind(new Date().toISOString(),tokenHash).run();
  return row;
}
// Dernier passage de l'assistant dans l'agence, toutes clés confondues.
export async function agentLastSeen(agencyId:string){
  const row=await db().prepare('SELECT COUNT(*) AS n,MAX(last_used_at) AS seen FROM atelier_access_tokens WHERE agency_id=? AND revoked=0 AND scope=?').bind(agencyId,'agent').first<{n:number|string;seen:string|null}>();
  return {keys:Number(row?.n??0),lastSeen:row?.seen??''};
}
