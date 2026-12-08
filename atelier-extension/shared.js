// Shared by the popup and the background worker.
export const DEFAULT_URL='https://atelier.explicitcrea.com/atelier';

export async function settings(){
  const {atelierUrl,atelierKey}=await chrome.storage.local.get(['atelierUrl','atelierKey']);
  return {url:(atelierUrl||DEFAULT_URL).replace(/\/+$/,''),key:atelierKey||''};
}

export function originPattern(url){return new URL(url).origin+'/*';}

// Reads the read-only summary. The key travels in a header, never in the URL,
// and no cookie is sent: the extension does not use the Atelier session.
export async function fetchSummary(){
  const {url,key}=await settings();
  if(!key)throw Object.assign(new Error('Ajoute ta clé Atelier.'),{code:'setup'});
  const response=await fetch(url+'/api/quick',{headers:{'X-Atelier-Key':key},credentials:'omit',cache:'no-store'});
  let data=null;try{data=await response.json();}catch{}
  if(response.status===401)throw Object.assign(new Error(data?.error||'Clé refusée.'),{code:'setup'});
  if(!response.ok)throw new Error(data?.error||'Atelier ne répond pas ('+response.status+').');
  if(!data||!Array.isArray(data.projects))throw new Error('Réponse inattendue. Vérifie l’adresse d’Atelier.');
  await chrome.storage.local.set({lastSummary:data});
  return data;
}

// Badge: late or due today/tomorrow.
export async function updateBadge(summary){
  const urgent=summary?summary.deadlines.filter(d=>d.daysLeft<=1).length:0;
  const late=summary?summary.deadlines.some(d=>d.daysLeft<0):false;
  await chrome.action.setBadgeText({text:urgent?String(Math.min(urgent,99)):''});
  await chrome.action.setBadgeBackgroundColor({color:late?'#a14638':'#514582'});
}
