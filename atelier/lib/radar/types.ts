import {z} from 'zod';

const safeKey=z.string().min(1).max(180).regex(/^[\w.-]+$/).refine(k=>!['__proto__','prototype','constructor'].includes(k));
const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const scalar=z.union([z.string().max(20000),z.number().finite().min(-1e12).max(1e12),z.boolean(),z.null()]);
export const trackingEntrySchema=z.object({
 status:z.enum(['À qualifier','À contacter','Contacté','En discussion','Gagné','À exclure']).optional(),
 notes:z.string().max(20000).optional(),updated:z.string().max(60).optional(),
 qualification:z.record(safeKey,scalar).refine(v=>Object.keys(v).length<=40).optional(),
 // Pipeline commercial : prochaine action, valeur estimée, contact, responsable, projet créé.
 nextAction:z.string().max(280).optional(),nextDate:z.union([day,z.literal('')]).optional(),
 value:z.number().min(0).max(1e9).optional(),contact:z.string().max(400).optional(),owner:z.string().max(180).optional(),projectId:z.string().max(180).optional(),
 // Recherche préparée par l'assistant : synthèse, adéquation sur 100, message proposé.
 brief:z.string().max(1200).optional(),fit:z.number().int().min(0).max(100).optional(),draft:z.string().max(3000).optional(),researched:z.string().max(60).optional(),
});
export type TrackingEntry=z.infer<typeof trackingEntrySchema>;
// Piste ajoutée à la main ou depuis une offre : elle n'existe pas dans le catalogue.
export const leadSchema=z.object({name:z.string().trim().min(1).max(180),website:z.string().max(400).default(''),place:z.string().max(180).default(''),kind:z.string().max(180).default(''),created:z.string().max(60).default('')});
export type CustomLead=z.infer<typeof leadSchema>;
export const radarStateSchema=z.object({
 tracking:z.record(safeKey,trackingEntrySchema).refine(v=>Object.keys(v).length<=2000),
 auditSettings:z.record(safeKey,scalar).refine(v=>Object.keys(v).length<=100),
 leads:z.record(safeKey,leadSchema).refine(v=>Object.keys(v).length<=500).default({}),
 // Offres déjà traitées (suivies ou ignorées) : elles ne reviennent plus dans le cockpit.
 dismissed:z.record(safeKey,z.literal(1)).refine(v=>Object.keys(v).length<=3000).default({}),
});
export type RadarState=z.infer<typeof radarStateSchema>;
export const emptyRadarState=():RadarState=>({tracking:{},auditSettings:{},leads:{},dismissed:{}});
export type Statement={text:string;args:unknown[]};
export type RadarDatabase={query:(text:string,args?:unknown[])=>Promise<Record<string,any>[]>;batch:(statements:Statement[])=>Promise<unknown>};
export type ScanJob={id:string;sourceId:string;company:string;title:string;description:string;firstSeen:string;lastSeen:string;status:string;missingCount:number;[key:string]:any};
export type ScanSnapshot={sources:any[];assisted:any[];runs:any[];sourceRuns:any[];jobs:ScanJob[];hypotheses:any[];scope:string;notice?:string;readOnly?:boolean;limits?:{jobs:number;total:number}};
export const legacyOwner='BcWLMyvjdMxgTeorM71mpz51AOQovcs6RmdEPDht5zJWaMksihJbfm';
export const legacyOrigin='https://explicit-prospect-radar.asbel-mac.chatgpt.site';
export function isLegacyAgency(agency:{owner_id:string;workspace_key:string}){return agency.owner_id===legacyOwner&&agency.workspace_key===legacyOwner;}
