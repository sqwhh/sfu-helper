/* Copy native page markup/styles into a self-contained raster; never move the viewport. */
(function () {
  'use strict';
  const api=globalThis.SFUCrowdmarkExport,dom=globalThis.SFUCrowdmarkDOM;
  const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const PAGE_SELECTOR='.score-view__page-container, .assigned-submit__submission-review .submitted-page';
  const IMAGE_SELECTOR='img.cm-aspect-img, img.cm-multiple-choice__scan, img[alt="Page of student work"]';
  function pageImage(page){
    return page.querySelector(IMAGE_SELECTOR)||(page.matches('.submitted-page--image')?page.querySelector('img'):null);
  }
  function unansweredPage(page){return page.matches('.score-view__page--no-pages')||!!page.querySelector('.score-view__page-not-answered');}
  function check(signal){if(signal?.aborted)throw new DOMException('Export cancelled.','AbortError');}
  function bounded(action,timeout=30000,signal,message='The export step timed out. Please retry.'){
    check(signal);
    return new Promise((resolve,reject)=>{
      let ended=false;const finish=(error,value)=>{if(ended)return;ended=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);error?reject(error):resolve(value);};
      const abort=()=>finish(new DOMException('Export cancelled.','AbortError'));
      const timer=setTimeout(()=>finish(Error(message)),timeout);signal?.addEventListener('abort',abort,{once:true});
      Promise.resolve().then(()=>{check(signal);return action();}).then(value=>finish(null,value),error=>finish(error));
    });
  }
  async function waitFor(test,timeout=45000,signal){const start=Date.now();while(Date.now()-start<timeout){check(signal);const value=test();if(value)return value;await delay(150);}throw Error('Crowdmark did not finish loading. Check your sign-in and try again.');}
  async function settle(root,signal,max=10000){
    let changed=Date.now();const start=changed;
    const observer=new MutationObserver(records=>{if(records.some(r=>!(r.target.nodeType===1?r.target:r.target.parentElement)?.closest?.('[data-sfu-cm-ui]')))changed=Date.now();});
    observer.observe(root,{childList:true,subtree:true,attributes:true,characterData:true});
    try{do{check(signal);await delay(150);}while(Date.now()-start<max&&(Date.now()-start<650||Date.now()-changed<450));}finally{observer.disconnect();}
  }
  function imageSource(img){
    const candidates=[img.currentSrc,img.getAttribute('src'),img.getAttribute('data-src'),img.getAttribute('data-original'),img.getAttribute('data-lazy-src')];
    // Prefer the actual lazy source over a 1px placeholder when one is provided.
    const lazy=candidates.slice(2).find(Boolean);if(lazy&&(!img.getAttribute('src')||/^data:image\/(?:gif|svg)/i.test(img.getAttribute('src'))))return lazy;
    return candidates.find(Boolean)||'';
  }
  async function prepareAssessment(doc,signal,feedback=false,progress=()=>{}){
    await waitFor(()=>doc.querySelector('.cm-score, '+PAGE_SELECTOR+', .cm-assignment'),45000,signal);
    if(feedback){const show=[...doc.querySelectorAll('.score-view__actions button')].find(b=>/^show feedback$/i.test(b.textContent.trim()));if(show){show.click();await settle(doc.querySelector('main')||doc.body,signal);}}
    progress('Reading work pages…');
    await settle(doc.querySelector('main')||doc.body,signal);
    const pages=[...doc.querySelectorAll(PAGE_SELECTOR)];
    if(!pages.length)throw Error('No submitted image pages found. This work may be unsubmitted, unreleased, or use an unsupported answer format.');
    if(pages.some(p=>!pageImage(p)&&!unansweredPage(p)))throw Error('Some answers use an unsupported format. Export stopped to avoid an incomplete work.');
    await waitFor(()=>pages.every(p=>unansweredPage(p)||imageSource(pageImage(p))),15000,signal);
    return pages;
  }
  function embeddedImage(source){
    const match=/^data:([^,]*),([\s\S]*)$/i.exec(source);if(!match)throw Error('Invalid embedded image.');
    const parts=match[1].split(';'),mime=parts.shift().toLowerCase(),base64=parts.some(p=>p.toLowerCase()==='base64');
    const payload=match[2].includes('%')?decodeURIComponent(match[2]):match[2],raw=base64?atob(payload):payload;
    const bytes=base64?Uint8Array.from(raw,c=>c.charCodeAt(0)):new TextEncoder().encode(raw);
    if(bytes.length>32*1024*1024||!mime.startsWith('image/'))throw Error('Invalid or oversized page image.');
    return new Blob([bytes],{type:mime});
  }
  async function scanBlob(img,signal){
    check(signal);const source=imageSource(img);if(!source)throw Error('A scan URL is not available yet.');
    const url=new URL(source,img.ownerDocument.baseURI);if(!['https:','blob:','data:'].includes(url.protocol))throw Error('Unsupported scan URL.');
    if(url.protocol==='data:')return embeddedImage(source);
    const controller=new AbortController(),abort=()=>controller.abort();signal?.addEventListener('abort',abort,{once:true});
    const timer=setTimeout(abort,30000);
    try{
      const response=await fetch(url.href,{credentials:url.origin===location.origin?'include':'omit',signal:controller.signal});
      if(!response.ok)throw Error('Scan download failed.');const blob=await response.blob();
      if(!blob.type.startsWith('image/'))throw Error('The scan is not an image.');if(blob.size>32*1024*1024)throw Error('Scan exceeds 32 MB.');return blob;
    }catch(error){
      check(signal);if(url.protocol!=='https:')throw error;
      const result=await bounded(()=>chrome.runtime.sendMessage({type:'SFU_CROWD_IMAGE',url:url.href}),35000,signal,'The scan download timed out.');check(signal);
      if(!result?.ok)throw Error(result?.error||'Could not read this scan.');return embeddedImage(result.dataUrl);
    }finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
  }
  function dataUrl(blob){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('Could not read page image.'));reader.readAsDataURL(blob);});}
  function inlineSvgStyles(original,clone){
    const styles=['fill','fill-opacity','fill-rule','stroke','stroke-width','stroke-opacity','stroke-linecap','stroke-linejoin','stroke-dasharray','opacity','color','font-size','font-family','font-weight','text-anchor','paint-order'];
    const sources=[original,...original.querySelectorAll('*')],copies=[clone,...clone.querySelectorAll('*')];
    for(let i=0;i<sources.length;i++){
      const computed=getComputedStyle(sources[i]),copy=copies[i];if(!copy?.style)continue;
      for(const name of styles){const value=computed.getPropertyValue(name);if(value&&!value.includes('url('))copy.style.setProperty(name,value);}
    }
  }
  function fontCSS(original){
    // System fonts render directly. Embed only used readable @font-face rules;
    // unlike upstream font embedding, this never inserts rules into the live page.
    const families=new Set();for(const node of [original,...original.querySelectorAll('*')]){
      for(const family of getComputedStyle(node).fontFamily.split(','))families.add(family.trim().replace(/["']/g,''));
    }
    const result=[];function read(rules){for(const rule of rules){if(rule.type===CSSRule.FONT_FACE_RULE){const family=rule.style.fontFamily.replace(/["']/g,'');if(families.has(family)&&!/@import|url\((?!["']?data:)/i.test(rule.cssText))result.push(rule.cssText);}else if(rule.cssRules)read(rule.cssRules);}}
    for(const sheet of original.ownerDocument.styleSheets){try{read(sheet.cssRules);}catch{}}
    return result.join('\n');
  }
  async function renderPageContent(page,withFeedback,signal,progress){
    check(signal);if(!dom)throw Error('Native page renderer is not available. Reload the extension and page.');
    const originalImage=pageImage(page);
    const unanswered=!originalImage&&unansweredPage(page);let source,sourceWidth;
    if(!originalImage&&!unanswered)throw Error('This answer has no supported page image.');
    if(originalImage){
      progress('Downloading scan…');source=await scanBlob(originalImage,signal);
      progress('Reading scan dimensions…');const bitmap=await bounded(()=>createImageBitmap(source),15000,signal,'The scan could not be decoded in time.');
      sourceWidth=bitmap.width;const sourceHeight=bitmap.height;bitmap.close();
      if(!sourceWidth||!sourceHeight||sourceWidth*sourceHeight>48000000||Math.max(sourceWidth,sourceHeight)>16000)throw Error('Scan dimensions exceed the export limit.');
    }else progress('Preserving unanswered question…');
    const originalRect=page.getBoundingClientRect(),imageRect=originalImage?.getBoundingClientRect();
    const cssWidth=originalRect.width||page.offsetWidth,cssHeight=originalRect.height||page.offsetHeight;
    if(!cssWidth||!cssHeight||(originalImage&&!imageRect.width))throw Error('The page layout is not ready. Wait for Crowdmark to display it and retry.');
    const ratio=originalImage?sourceWidth/imageRect.width:2;
    // Keep native floating cards intact if they extend into the page gutter.
    const extents={left:originalRect.left,right:originalRect.right,top:originalRect.top,bottom:originalRect.bottom};
    if(withFeedback)for(const note of page.querySelectorAll('.cm-comment,.page__question-anchor')){
      const r=note.getBoundingClientRect();if(!r.width||!r.height)continue;const shadow=note.matches('.cm-comment')?14:0;
      extents.left=Math.min(extents.left,r.left-shadow);extents.right=Math.max(extents.right,r.right+shadow);extents.top=Math.min(extents.top,r.top-shadow);extents.bottom=Math.max(extents.bottom,r.bottom+shadow);
    }
    const insetX=Math.ceil(originalRect.left-extents.left),insetY=Math.ceil(originalRect.top-extents.top);
    const captureWidth=Math.ceil(extents.right-extents.left),captureHeight=Math.max(Math.ceil(extents.bottom-extents.top),unanswered?Math.ceil((extents.right-extents.left)*11/8.5):0);
    const width=Math.round(captureWidth*ratio),height=Math.round(captureHeight*ratio);
    if(width*height>48000000||Math.max(width,height)>16000)throw Error('Page dimensions exceed the export limit.');
    const filter=node=>{
      if(node.nodeType!==1)return true;
      if(node.matches('script,iframe,object,embed,[data-sfu-cm-ui]'))return false;
      // The scan already contains the student's pencil bubbles. The overlaid
      // controls add the answer key, correctness colours and per-question scores.
      return withFeedback||!node.matches('.annotation-capture,.page__question-anchor,.comment-annotations,.freeform-annotations,.box-annotations,.cm-multiple-choice__container,.score-view__points-indicator');
    };
    progress('Copying page layout…');
    const clone=await bounded(()=>dom.cloneNode(page,{filter},true),30000,signal,'Copying the page layout timed out.');check(signal);
    // Radio checked state may differ from the original HTML attribute after
    // Ember updates. Preserve it in the serialized, detached snapshot.
    const originalInputs=[...page.querySelectorAll('input')];
    for(const input of clone.querySelectorAll('input')){
      const original=originalInputs.find(n=>n.name===input.name&&[...n.classList].every(c=>input.classList.contains(c)));
      if(original)input.toggleAttribute('checked',original.checked);
    }
    // Remove document positioning, retaining the native padding, border, layout,
    // comment opacity, rounded cards, shadows, rich text and separate score spans.
    Object.assign(clone.style,{margin:'0',position:'relative',top:'0',left:'0',right:'auto',bottom:'auto',transform:'none',width:cssWidth+'px',height:cssHeight+'px',minWidth:'0',minHeight:'0',maxWidth:'none',maxHeight:'none',contentVisibility:'visible'});
    const originalImages=[...page.querySelectorAll('img')],clonedImages=[...clone.querySelectorAll('img')];
    progress('Embedding page images…');
    const blobData=source?await bounded(()=>dataUrl(source),15000,signal,'Reading the scan bytes timed out.'):null;
    // Match by the source URL, not the viewport or lazy-loader completion state.
    for(const img of clonedImages){
      const original=originalImages.find(n=>n.getAttribute('src')===img.getAttribute('src')&&n.className===img.className);
      if(!original)throw Error('Could not match an image in the page snapshot.');
      img.loading='eager';img.removeAttribute('srcset');img.removeAttribute('sizes');
      img.src=original===originalImage?blobData:await dataUrl(await scanBlob(original,signal));
      if(original===originalImage){img.style.opacity='1';img.style.visibility='visible';}
    }
    const originalSvgs=[...page.querySelectorAll('svg')],clonedSvgs=[...clone.querySelectorAll('svg')];
    for(const svg of clonedSvgs){const original=originalSvgs.find(s=>s.id&&s.id===svg.id)||originalSvgs.find(s=>s.getAttribute('class')===svg.getAttribute('class'));if(original)inlineSvgStyles(original,svg);}
    for(const element of [clone,...clone.querySelectorAll('*')]){
      for(const attribute of [...element.attributes])if(/^on/i.test(attribute.name))element.removeAttribute(attribute.name);
      // A detached SVG snapshot must not load external scripts/styles or links.
      if(element.matches('script,iframe,object,embed'))element.remove();
      if(element.style){element.style.transition='none';element.style.animation='none';element.style.caretColor='transparent';}
    }
    const fonts=fontCSS(page);if(fonts){const style=document.createElement('style');style.textContent=fonts;clone.prepend(style);}
    const surface=document.createElement('div');
    surface.style.cssText=`position:relative;width:${captureWidth}px;height:${captureHeight}px;background:#fff;overflow:hidden;`;
    clone.style.position='absolute';clone.style.left=insetX+'px';clone.style.top=insetY+'px';surface.append(clone);
    progress('Rendering page image…');
    const serialized=await bounded(()=>dom.nodeToDataURL(surface,captureWidth,captureHeight),15000,signal,'Serializing the page timed out.');check(signal);
    const image=await bounded(()=>dom.createImage(serialized),30000,signal,'Rendering the page image timed out.'),canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
    try{
      const ctx=canvas.getContext('2d');if(!ctx)throw Error('Could not create the PDF image canvas.');
      ctx.fillStyle='#fff';ctx.fillRect(0,0,width,height);ctx.drawImage(image,0,0,width,height);check(signal);
      progress('Encoding PDF page…');
      const blob=await bounded(()=>new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('PDF page encoding failed.')),'image/jpeg',0.98)),15000,signal,'Encoding the PDF page timed out.');
      return {blob,width,height};
    }finally{canvas.width=0;canvas.height=0;}
  }
  function renderPage(page,withFeedback,signal,progress=()=>{}){return bounded(()=>renderPageContent(page,withFeedback,signal,progress),90000,signal,'The page took too long to render. Please retry this work.');}
  Object.assign(api,{delay,check,bounded,waitFor,settle,prepareAssessment,renderPage,imageSource,pageImage,unansweredPage,embeddedImage});
})();
