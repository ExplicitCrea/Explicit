import {fetchSummary,updateBadge} from './shared.js';

async function refresh(){try{await updateBadge(await fetchSummary());}catch{await updateBadge(null);}}
chrome.runtime.onInstalled.addListener(()=>{chrome.alarms.create('atelier-refresh',{periodInMinutes:30});void refresh();});
chrome.runtime.onStartup.addListener(()=>{void refresh();});
chrome.alarms.onAlarm.addListener(a=>{if(a.name==='atelier-refresh')void refresh();});
chrome.runtime.onMessage.addListener((message)=>{if(message?.type==='summary')void updateBadge(message.summary);});
