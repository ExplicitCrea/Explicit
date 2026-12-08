import type { PdfPage } from './mcskyz';

export type TextItem={x:number;y:number;text:string};

// Groups PDF text items into visual lines. Items whose baselines are within a
// small tolerance stay on the same line, so a heading such as "SC.01" is not
// separated from its title when the two items sit either side of a rounding
// boundary. Lines are read top to bottom, items left to right.
export function groupTextLines(items:TextItem[],tolerance=2.5):string{
  const rows:{y:number;items:TextItem[]}[]=[];
  for(const item of [...items].sort((a,b)=>b.y-a.y)){
    const row=rows[rows.length-1];
    if(row&&Math.abs(row.y-item.y)<=tolerance)row.items.push(item);else rows.push({y:item.y,items:[item]});
  }
  return rows.map(r=>r.items.sort((a,b)=>a.x-b.x).map(v=>v.text).filter(t=>t.trim()).join(' ')).filter(t=>t.trim()).join('\n');
}

export async function readBriefPdf(file:File,onProgress:(message:string)=>void):Promise<PdfPage[]>{
  if(file.size>25*1024*1024)throw new Error('Le PDF doit peser moins de 25 Mo.');
  if(!file.name.toLowerCase().endsWith('.pdf'))throw new Error('Choisis un fichier PDF.');
  const pdfjs=await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc='/atelier/vendor/pdf.worker.min.mjs';
  const task=pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,useSystemFonts:true});
  const pdf=await task.promise;
  try{
    if(pdf.numPages>120)throw new Error('120 pages maximum par import. Sépare les briefs plus longs.');
    const pages:PdfPage[]=[];
    for(let p=1;p<=pdf.numPages;p++){
      onProgress('Lecture du PDF · page '+p+' / '+pdf.numPages);
      const page=await pdf.getPage(p);const content=await page.getTextContent();
      const items:TextItem[]=[];
      for(const item of content.items){if('str' in item)items.push({x:item.transform[4],y:item.transform[5],text:item.str});}
      pages.push({number:p,text:groupTextLines(items)});page.cleanup();
    }
    if(pages.reduce((n,p)=>n+p.text.trim().length,0)<80)throw new Error('Ce PDF semble être un scan. Exporte une version avec du texte sélectionnable, ou colle le texte du brief dans l’onglet Texte.');
    return pages;
  }finally{await pdf.destroy();}
}
