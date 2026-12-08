export type SceneHeading={ref:string;title:string};

const separator=String.raw`[:.)\-–—|]`;
// A variant letter may follow the number directly ("01A Hall") or after a
// separator-like boundary ("01 B : Couloir"). A detached letter followed by a
// word ("Scène 1 a lieu…") is not a variant.
const reference=String.raw`(\d{1,3}(?:[a-z](?=\s|${separator}|$)|\s*[a-z](?=\s*${separator}|\s*$))?|[a-z])`;
const prefix=String.raw`^\s*(sc[eè]ne|sc\.?|s[eé]quence|seq\.?|3d)\s*(?:n[°ºo]?\s*)?`;
const explicit=new RegExp(String.raw`${prefix}${reference}(?=\s|${separator}|$)\s*${separator}?\s*(.*)$`,'i');
// Long lines are only headings when a real separator follows the reference,
// so a narrative paragraph starting with "Scène 3 se déroule…" stays body text.
const explicitLong=new RegExp(String.raw`${prefix}${reference}\s*[:.)\-–—|]\s*(.*)$`,'i');
const numbered=/^\s*(\d{1,3}(?:\s*[a-z])?)\s*[.)\-–—:]\s+(.+?)\s*$/i;
const SHORT_LINE=260;

function makeHeading(number:string,title:string,sequence=false):SceneHeading{
 const ref=(sequence?'SEQ.':'SC.')+number.replace(/\s/g,'').toUpperCase().replace(/^\d+/,n=>String(Number(n)).padStart(2,'0'));
 return {ref,title:(title.trim()||ref).slice(0,180)};
}

// PDF text extraction often puts a scene heading and its whole description on
// one line. Keep the short leading segments ("BUREAU – NUIT") as the title and
// return the rest as body text instead of losing the scene.
function splitTitle(rest:string):{title:string;body:string}{
 const text=rest.trim();
 const parts=text.split(/\s+[–—|]\s+|\s+-\s+/);
 if(parts.length>1){
  const kept:string[]=[];let length=0;
  for(const part of parts.slice(0,-1)){
   if(part.length>80||length+part.length>160||kept.length>=3||/[.!?»]$/.test(part)&&kept.length)break;
   kept.push(part);length+=part.length+3;
  }
  if(kept.length){
   let index=0;for(const part of kept)index=text.indexOf(part,index)+part.length;
   return {title:kept.join(' – '),body:text.slice(index).replace(/^\s*[–—|-]\s*/,'').trim()};
  }
 }
 const sentence=text.slice(0,161).search(/[.!?:](?=\s)/);
 if(sentence>0)return {title:text.slice(0,sentence).trim(),body:text.slice(sentence+1).trim()};
 const cut=text.lastIndexOf(' ',120);
 return {title:text.slice(0,cut>20?cut:120).trim(),body:text.slice(cut>20?cut:120).trim()};
}

function longHeading(text:string){
 const match=text.normalize('NFC').match(explicitLong);
 if(!match)return null;
 const {title,body}=splitTitle(match[3]);
 return {heading:makeHeading(match[2],title,/^s[eé]q/i.test(match[1])),body};
}

// Explicit scene references remain valid without imposing a particular brief layout.
export function sceneHeading(text:string):SceneHeading|null{
 if(text.length>SHORT_LINE)return longHeading(text)?.heading??null;
 const match=text.normalize('NFC').match(explicit);
 return match?makeHeading(match[2],match[3],/^s[eé]q/i.test(match[1])):null;
}

// For a heading line that also carries the scene description, returns the
// description so callers can keep it as scene text.
export function headingBody(text:string):string{
 return text.length>SHORT_LINE?longHeading(text)?.body??'':'';
}

// A numbered list alone is not a scene list. Require production fields in the
// following block, including when the heading and fields straddle two pages.
export function findSceneHeadings(lines:string[]):Map<number,SceneHeading>{
 const candidates=lines.flatMap((text,index)=>{
  const heading=sceneHeading(text);
  if(heading)return [{index,heading,explicit:true}];
  const match=text.length<=SHORT_LINE?text.normalize('NFC').match(numbered):null;
  return match?[{index,heading:makeHeading(match[1],match[2]),explicit:false}]:[];
 });
 const found=new Map<number,SceneHeading>();
 for(let c=0;c<candidates.length;c++){
  const candidate=candidates[c];
  if(candidate.explicit){found.set(candidate.index,candidate.heading);continue;}
  const end=Math.min(candidates[c+1]?.index??lines.length,candidate.index+160);
  const fields=new Set<string>();
  for(let i=candidate.index+1;i<end;i++){
   const match=lines[i].match(/^\s*(d[eé]cor(?: principal| ma[iî]tre)?|lieu|environnement|location|sc[eè]ne|action|description|cam[eé]ras?|cadrages?|plans?)\s*[:–—-]/i);
   if(!match)continue;
   const label=match[1].normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
   fields.add(/^(decor|lieu|environnement|location)/.test(label)?'set':/^(scene|action|description)/.test(label)?'action':'camera');
  }
  if(fields.size>=2)found.set(candidate.index,candidate.heading);
 }
 return found;
}
