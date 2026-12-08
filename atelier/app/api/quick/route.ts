import { apiUser, jsonBody, apiFailure, noStore } from '../../../lib/api';
import { accountContext, AccessError } from '../../../lib/agencies';
import { loadWorkspace } from '../../../lib/storage';
import { quickSummary } from '../../../lib/quick-summary';
import { createQuickKey, listQuickKeys, revokeQuickKey, resolveQuickKey } from '../../../lib/quick-access';
export const dynamic='force-dynamic';

// GET with the X-Atelier-Key header: read-only summary for the Chrome extension.
// The extension reaches this route through its host permission, so no CORS
// header is needed or added: web pages on other sites still cannot read it.
// GET without the header: the signed-in member's active keys.
export async function GET(request:Request){
  const key=request.headers.get('x-atelier-key');
  if(key!==null){
    try{
      const access=await resolveQuickKey(key.trim());
      if(!access)return Response.json({error:'Clé invalide ou révoquée. Crée une nouvelle clé dans Atelier.'},{status:401,headers:noStore});
      const snapshot=await loadWorkspace(access.workspace_key);
      return Response.json(quickSummary(snapshot.workspace,{agency:access.name,profileId:access.profile_id}),{headers:noStore});
    }catch(e){return apiFailure(e);}
  }
  try{
    const ctx=await accountContext(await apiUser(request),new URL(request.url).searchParams.get('agency'));
    return Response.json({keys:await listQuickKeys(ctx)},{headers:noStore});
  }catch(e){return apiFailure(e);}
}

// POST {action:'create',label} returns the key once. POST {action:'revoke',hash}.
export async function POST(request:Request){
  try{
    const ctx=await accountContext(await apiUser(request,true),new URL(request.url).searchParams.get('agency'));
    const body=await jsonBody(request,2000);
    if(body?.action==='create')return Response.json(await createQuickKey(ctx,String(body.label??'')),{headers:noStore});
    if(body?.action==='revoke'&&typeof body.hash==='string'&&/^[0-9a-f]{64}$/.test(body.hash)){await revokeQuickKey(ctx,body.hash);return Response.json({ok:true},{headers:noStore});}
    throw new AccessError('Action inconnue.',400);
  }catch(e){return apiFailure(e);}
}
