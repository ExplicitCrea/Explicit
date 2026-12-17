'use client';
import {useEffect,useState} from 'react';
import type {RadarSummary} from '../lib/radar/cockpit';

// Les quatre chiffres du Radar pour l'accueil. Une seule requête légère ;
// en cas d'échec la tuile reste neutre, l'accueil n'est jamais bloqué.
export function useRadarSummary(agencyId:string|undefined){
  const [summary,setSummary]=useState<RadarSummary|null>(null);
  useEffect(()=>{
    if(!agencyId)return;
    let alive=true;
    fetch('/atelier/api/radar/summary?agency='+encodeURIComponent(agencyId),{cache:'no-store'})
      .then(r=>r.ok?r.json():null).then(data=>{if(alive&&data)setSummary(data);}).catch(()=>{});
    return()=>{alive=false;};
  },[agencyId]);
  return summary;
}
