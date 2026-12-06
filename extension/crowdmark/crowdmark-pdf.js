/* Image-only PDF: annotations are flattened into page pixels, with no remote resources. */
(function () {
  'use strict';
  const api=globalThis.SFUCrowdmarkExport, enc=new TextEncoder();
  class PdfWriter {
    constructor(limit=400*1024*1024) { this.pages=[];this.size=0;this.limit=limit; }
    add(jpeg,width,height) {
      const bytes=jpeg instanceof Uint8Array?jpeg:new Uint8Array(jpeg);
      if(bytes[0]!==255||bytes[1]!==216||!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||Math.max(width,height)>16000) throw Error('Invalid PDF page image.');
      if(this.size+bytes.length>this.limit)throw Error('This work is too large to export as one PDF.');
      this.pages.push({bytes,width,height});this.size+=bytes.length;
    }
    blob() {
      if(!this.pages.length)throw Error('No pages available for PDF export.');
      const parts=[],offsets=[0];let offset=0;
      function push(value){const b=typeof value==='string'?enc.encode(value):value;parts.push(b);offset+=b.length;}
      function object(id,value){offsets[id]=offset;push(`${id} 0 obj\n`);push(value);push('\nendobj\n');}
      push('%PDF-1.4\n%SFU Helper Crowdmark\n');
      object(1,'<< /Type /Catalog /Pages 2 0 R >>');
      object(2,`<< /Type /Pages /Count ${this.pages.length} /Kids [${this.pages.map((_,i)=>`${3+i*3} 0 R`).join(' ')}] >>`);
      this.pages.forEach((page,i)=>{
        const id=3+i*3, w=612, h=Number((w*page.height/page.width).toFixed(5));
        object(id,`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Scan ${id+1} 0 R >> >> /Contents ${id+2} 0 R >>`);
        offsets[id+1]=offset;push(`${id+1} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.bytes.length} >>\nstream\n`);
        push(page.bytes);push('\nendstream\nendobj\n');
        const commands=`q\n${w} 0 0 ${h} 0 0 cm\n/Scan Do\nQ\n`;
        object(id+2,`<< /Length ${enc.encode(commands).length} >>\nstream\n${commands}endstream`);
      });
      const start=offset,count=3+this.pages.length*3;
      push(`xref\n0 ${count}\n0000000000 65535 f \n`);
      for(let id=1;id<count;id++)push(String(offsets[id]).padStart(10,'0')+' 00000 n \n');
      push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
      return new Blob(parts,{type:'application/pdf'});
    }
  }
  function bytesToBase64(bytes){let s='';for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(s);}
  function base64ToBytes(value){const s=atob(value),b=new Uint8Array(s.length);for(let i=0;i<s.length;i++)b[i]=s.charCodeAt(i);return b;}
  function feedbackControl(doc=document){return [...doc.querySelectorAll('.score-view__actions button')].find(b=>/^(show|hide) feedback$/i.test(b.textContent.trim())||b.querySelector('.feather-eye, .feather-eye-off'));}
  function feedbackVisible(doc=document){
    const b=feedbackControl(doc);
    if(b){const text=(b.textContent+' '+(b.getAttribute('aria-label')||'')).trim();if(/show feedback/i.test(text))return false;if(/hide feedback/i.test(text))return true;return !!b.querySelector('.feather-eye-off');}
    const layer=doc.querySelector('.cm-score .annotation-capture');
    if(layer){const style=doc.defaultView.getComputedStyle(layer);return style.display!=='none'&&style.visibility!=='hidden';}
    return false;
  }
  Object.assign(api,{PdfWriter,bytesToBase64,base64ToBytes,feedbackControl,feedbackVisible});
})();
