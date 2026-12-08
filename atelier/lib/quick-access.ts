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

export async function createQuickKey(ctx:AccountContext,label:string){
  const name=label.trim().slice(0,60)||'Extension Chrome';
  const count=await db().prepare('SELECT COUNT(*) AS n FROM atelier_access_tokens WHERE user_id=? AND agency_id=? AND revoked=0').bind(ctx.userId,ctx.agency.id).first<{n:number|string}>();
  if(Number(count?.n??0)>=MAX_KEYS)throw new AccessError('10 clés actives maximum. Révoque une ancienne clé.',409);
  const key='atl_'+crypto.randomUUID().replace(/-/g,'')+crypto.randomUUID().replace(/-/g,'');
  await db().prepare('INSERT INTO atelier_access_tokens (token_hash,agency_id,user_id,label,created_at,revoked) VALUES (?,?,?,?,?,0)').bind(await hashKey(key),ctx.agency.id,ctx.userId,name,new Date().toISOString()).run();
  return {key,label:name};
}

export async function listQuickKeys(ctx:AccountContext){
  const result=await db().prepare('SELECT token_hash,label,created_at,last_used_at FROM atelier_access_tokens WHERE user_id=? AND agency_id=? AND revoked=0 ORDER BY created_at DESC').bind(ctx.userId,ctx.agency.id).all<QuickKeyRow>();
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
  const row=await db().prepare('SELECT a.name,a.workspace_key,m.profile_id FROM atelier_access_tokens t JOIN atelier_memberships m ON m.agency_id=t.agency_id AND m.user_id=t.user_id JOIN atelier_agencies a ON a.id=t.agency_id WHERE t.token_hash=? AND t.revoked=0').bind(tokenHash).first<{name:string;workspace_key:string;profile_id:string|null}>();
  if(!row)return null;
  await db().prepare('UPDATE atelier_access_tokens SET last_used_at=? WHERE token_hash=?').bind(new Date().toISOString(),tokenHash).run();
  return row;
}
