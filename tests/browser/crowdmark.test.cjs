'use strict';
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm'),{spawnSync}=require('node:child_process'),{chromium}=require('playwright');
const ROOT=path.resolve(__dirname,'../../extension'),ORIGIN='https://app.crowdmark.com';
let browser,context,scan,servicePage,nextTab=1,maximumTabs=0;const tabs=new Map(),tabIds=new WeakMap(),errors=[];
const style=`<style>body{margin:0;font-family:Arial}main{padding:20px}.score-view__page-container{position:relative;width:1000px;height:1294px;margin:30px 0}.score-view__page{position:relative}.cm-aspect-img{display:block;width:1000px;height:1294px}.annotation-capture,.annotation-capture-inner,.comment-annotations{position:absolute;inset:0}.annotation-capture svg{position:absolute;inset:0;width:100%;height:100%}.cm-comment,.page__question-anchor{position:absolute}.cm-comment{opacity:.6;width:200px}.comment__preview{display:flex;gap:8px;padding:8px 12px;border-radius:8px;background:rgba(255,255,255,.9);border:1px solid transparent;box-shadow:0 0 0 1px rgba(20,21,26,.075),0 4px 6px rgba(20,21,26,.1)}.processed-text{font:14px/23.8px Arial;color:#2f3239}.processed-text p{margin:0}.comment__preview-points{align-self:end;color:#b7478e;font:600 16px/28.8px Arial}.page__question-anchor{z-index:2;opacity:.5;font:20px/40px Arial}.cm-label{color:#038153;padding:0 5px}.cm-points{display:inline-block;background:#038153;border:2px solid #038153;border-radius:2px;color:white;padding:0 10px 2px;font-weight:500;line-height:34px}.feedback-hidden .annotation-capture,.feedback-hidden .cm-points{visibility:hidden}</style>`;
function work(title='Test work',hasPages=true){return `<!doctype html><html><head>${style}</head><body><main><div class="main-content-wrapper"><div class="cm-score"><header class="cm-assignment__header"><a class="breadcrumb--course-name" href="/student/courses/test-course">Test course</a><h1>${title}</h1><div class="score-view__actions"><button aria-label="Print">Print</button><button onclick="document.documentElement.classList.toggle('feedback-hidden');this.textContent=document.documentElement.classList.contains('feedback-hidden')?'Show feedback':'Hide feedback'">Hide feedback</button></div></header>${hasPages?[1,2].map(n=>`<div class="score-view__page-container"><div class="page__question-anchor has-score" style="left:1%;top:15%"><span class="cm-label">Q${n}</span><span class="cm-points">8</span></div><div class="score-view__page"><div class="annotation-capture"><div class="annotation-capture-inner"><svg class="freeform-annotations" viewBox="0 0 1000 1294"><path d="M100 100L300 300" fill="none" stroke="red" stroke-width="12"/></svg><div class="comment-annotations"><div class="cm-comment" style="left:60%;top:60%"><div class="comment__preview"><div class="processed-text"><p>Teacher correction ${n}: prove this step.</p></div><span class="comment__preview-points">−2</span></div></div></div></div></div><img class="cm-aspect-img" alt="Page of student work" src="${scan}"></div></div>`).join(''):'<p>Not submitted</p>'}</div></div></main></body></html>`;}
function multipleChoice(){
 const html=work('Mixed quiz');
 return html.replace('</header>',`</header><style>.cm-multiple-choice__scan{display:block;width:1000px;height:1294px}.cm-multiple-choice__container{position:absolute;left:100px;top:100px;width:240px;height:150px;background:#00a000}.cm-multiple-choice__bubble{appearance:none;display:block;width:50px;height:50px;border:3px solid red;background:#00a000}</style>`).replace(/(<img class="cm-aspect-img"[^>]+>)/,`<div class="cm-multiple-choice__interaction-layer">$1<div class="cm-multiple-choice__container"><fieldset><legend>Question 1</legend><input class="cm-multiple-choice__bubble is-answer" type="radio" name="q1" checked><span class="cm-multiple-choice__question-points">1</span></fieldset></div></div>`).replace('class="cm-aspect-img" alt="Page of student work"','class="cm-multiple-choice__scan" alt="Multiple choice page"');
}
function submitted(){return `<!doctype html><html><head>${style}<style>.submitted-page{width:1000px;position:relative}.submitted-page img{display:block;width:1000px;height:1294px}</style></head><body><main><div class="cm-assignment"><header class="cm-assignment__header"><div class="cm-assignment__header-inner-wrap"><h1>Assignment awaiting grading</h1></div><p>Submitted successfully!</p><button>Edit and resubmit</button></header><div class="assigned-submit__submission-review">${[1,2].map(n=>`<div class="assigned-submit__question"><h3>Q${n}</h3><div class="submitted-page submitted-page--image"><img alt="Page ${n} of student work" src="${scan}"></div></div>`).join('')}</div></div></main></body></html>`;}
function course(partial=false){return `<!doctype html><html><body><main><div class="main-content-wrapper"><header class="main-header"><h1>Test course</h1><ul class="button-group"><li><button>Performance report</button></li></ul></header><div class="student-assessment-list"><a href="/student/assessments/work-a">Work A</a><a href="/student/assessments/${partial?'missing':'work-b'}">Work B</a><a href="/student/assessments/work-a">Duplicate</a></div></div></main></body></html>`;}
function unanswered(){return work('Unanswered work').replace('</style>',' .score-view__page-container.score-view__page--no-pages{height:auto;min-height:180px}.score-view__page-not-answered{padding:30px}.score-view__points-indicator{color:red}</style>').replace('</main>',`<div class="score-view__page-container score-view__page--no-pages"><div class="score-view__page score-view__page-not-answered"><div class="score-view__assigned-question"><h3>Q3</h3><div class="score-view__points-indicator">0 / 5</div><p>Explain why the algorithm is correct.</p></div><p>This question wasn't answered</p></div></div></main>`);}
function zipFiles(buffer){const files=new Map();let i=0;while(buffer.readUInt32LE(i)===0x04034b50){const size=buffer.readUInt32LE(i+18),n=buffer.readUInt16LE(i+26),extra=buffer.readUInt16LE(i+28),start=i+30+n+extra;files.set(buffer.subarray(i+30,i+30+n).toString(),buffer.subarray(start,start+size));i=start+size;}return files;}
function register(page){let id=tabIds.get(page);if(id)return id;id=nextTab++;tabIds.set(page,id);tabs.set(id,page);page.on('pageerror',e=>errors.push(e.message));page.on('close',()=>{tabs.delete(id);if(servicePage&&!servicePage.isClosed())void servicePage.evaluate(id=>{for(const fn of window.__removed)fn(id);},id).catch(()=>{});});maximumTabs=Math.max(maximumTabs,tabs.size);return id;}
before(async()=>{
 browser=await chromium.launch({headless:true,...(process.env.SFU_TEST_CHROMIUM_PATH?{executablePath:process.env.SFU_TEST_CHROMIUM_PATH}: {})});context=await browser.newContext({acceptDownloads:true,hasTouch:true});
 const setup=await context.newPage();scan=await setup.evaluate(()=>{const c=document.createElement('canvas');c.width=1000;c.height=1294;const x=c.getContext('2d');x.fillStyle='white';x.fillRect(0,0,c.width,c.height);x.fillStyle='black';x.font='24px Arial';x.fillText('Student answer',70,500);return c.toDataURL('image/png');});await setup.close();
 servicePage=await context.newPage();await servicePage.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<html><body>Extension storage test host</body></html>'}));await servicePage.goto('https://extension.test/');
 await servicePage.evaluate(()=>{window.__session={};window.__removed=[];window.chrome={runtime:{onStartup:{addListener(){}}},storage:{session:{get:async key=>key===null?structuredClone(__session):{[key]:structuredClone(__session[key])},set:async value=>Object.assign(__session,structuredClone(value)),remove:async key=>{delete __session[key];}}},tabs:{create(){throw Error('No new export tabs allowed');},onRemoved:{addListener:fn=>__removed.push(fn)}},windows:{create(){throw Error('No export windows allowed');}}};});
 for (const file of ['crowdmark/crowdmark-export-core.js','crowdmark/crowdmark-course-background.js']) {
  await servicePage.addScriptTag({content:fs.readFileSync(path.join(ROOT,file),'utf8')});
 }
 await context.exposeBinding('__cmRuntimeSend',async(source,m)=>{
  const id=register(source.page),{__documentId,__sourceUrl,...message}=m;
  return servicePage.evaluate(async({message,sender})=>{try{return await cmCourseMessage(message,sender);}catch(error){return {ok:false,error:error.message};}},{message,sender:{url:__sourceUrl,tab:{id},frameId:0,documentId:__documentId}});
 });
 const sources=['crowdmark/crowdmark-export-core.js','crowdmark/crowdmark-pdf.js','vendor/crowdmark-dom.js','crowdmark/crowdmark-render.js','crowdmark/crowdmark-course-ui.js','crowdmark/crowdmark.js'].map(n=>fs.readFileSync(path.join(ROOT,n),'utf8')),css=fs.readFileSync(path.join(ROOT,'crowdmark/crowdmark.css'),'utf8');
 await context.addInitScript(({sources,css})=>{
  if(location.origin!=='https://app.crowdmark.com')return;
  const changes=[],documentId=crypto.randomUUID(),sourceUrl=location.href;
  window.chrome={runtime:{sendMessage:m=>window.__cmRuntimeSend({...m,__documentId:documentId,__sourceUrl:sourceUrl}),onMessage:{addListener(){}}},storage:{local:{get:async keys=>{const d=JSON.parse(localStorage.getItem('sfu-cm-test')||'{}');return Object.fromEntries(keys.map(k=>[k,d[k]]));},set:async value=>{const d=JSON.parse(localStorage.getItem('sfu-cm-test')||'{}'),update={};for(const [k,v]of Object.entries(value)){update[k]={oldValue:d[k],newValue:v};d[k]=v;}localStorage.setItem('sfu-cm-test',JSON.stringify(d));for(const fn of changes)fn(update,'local');}},onChanged:{addListener:fn=>changes.push(fn)}}};
  for(const source of sources)new Function(source)();
  addEventListener('DOMContentLoaded',()=>{const style=document.createElement('style');style.textContent=css;document.head.append(style);},{once:true});
 },{sources,css});
 await context.route('https://app.crowdmark.com/**',async route=>{const u=new URL(route.request().url());let html;
  if(u.pathname==='/student/assessments/unanswered')html=unanswered();else if(u.pathname==='/student/courses/unanswered-course')html=course().replaceAll('work-a','unanswered');else if(u.pathname==='/student/courses/spa-course')html=course();else if(u.pathname==='/student/assessments/work-a')html=work('Work A');else if(u.pathname==='/student/assessments/work-b')html=work('Work B');else if(u.pathname==='/student/assessments/multiple-choice')html=multipleChoice();else if(u.pathname==='/student/assessments/submitted')html=submitted();else if(u.pathname==='/student/courses/mixed-course')html=course().replace('work-a','multiple-choice').replace('work-b','submitted');else if(u.pathname==='/student/assessments/missing')html=work('Missing',false);else if(u.pathname==='/student/courses/test-course')html=course();else if(u.pathname==='/student/courses/partial-course')html=course(true);else if(u.pathname==='/student/courses/slow-course')html=course().replaceAll('work-a','slow').replaceAll('work-b','slow2');else if(u.pathname==='/student/courses/half-course')html=course().replaceAll('work-b','slow');else if(u.pathname==='/student/assessments/slow'||u.pathname==='/student/assessments/slow2')html='<html><body><p>Still loading</p><script>window.__keys=0;addEventListener("keydown",()=>__keys++);</script></body></html>';else if(u.pathname==='/student/course-archive')html='<html><body><main><header class="main-header"><h1>Archived courses</h1></header><a class="courses__card" href="/student/courses/test-course"><h2>Archived test course</h2>2 assessments</a></main></body></html>';
  await route.fulfill({status:html?200:404,contentType:'text/html',headers:{'x-frame-options':'DENY','content-security-policy':"frame-ancestors 'none'"},body:html||'Offline test'});
 });
});
after(async()=>{await context?.close();await browser?.close();});
async function page(url){const p=await context.newPage();register(p);await p.goto(ORIGIN+url);await p.waitForSelector('[data-action="work"],[data-action="course"]');return p;}
async function download(p,action){const promise=p.waitForEvent('download',{timeout:90000});await p.locator(`[data-action="${action}"]`).click();const d=await promise;assert.equal(await d.failure(),null);const bytes=fs.readFileSync(await d.path());if(action==='work')await p.waitForFunction(()=>document.querySelector('[data-action="cancel"]')?.hidden);else await p.waitForFunction(()=>SFUCrowdmarkCourseUI.job?.phase==='done');return {name:d.suggestedFilename(),bytes};}
async function startCourse(p){await p.locator('[data-action="course"]').click();await p.locator('[data-action="start-course"]').click();}
async function clearExport(p){await p.locator('[data-action="course-dismiss"]').click();await p.waitForSelector('#sfu-cm-course-overlay',{state:'detached'});}
async function cacheState(){return servicePage.evaluate(async()=>({jobs:Object.keys(__session).length,pages:await cmCourseDBRequest('readonly',s=>s.count())}));}
async function pdfPixels(p,bytes){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sfu-pdf-test-')),file=path.join(dir,'test.pdf');try{fs.writeFileSync(file,bytes);const info=spawnSync('pdfinfo',[file],{encoding:'utf8'});assert.equal(info.status,0,info.stderr);const render=spawnSync('pdftoppm',['-f','1','-singlefile','-scale-to-x','1000','-scale-to-y','1294','-png',file,path.join(dir,'page')],{encoding:'utf8'});assert.equal(render.status,0,render.stderr);const pixels=await p.evaluate(async base64=>{const img=await createImageBitmap(await(await fetch('data:image/png;base64,'+base64)).blob());const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);const region=ctx.getImageData(580,750,260,140).data;let commentInk=0;for(let i=0;i<region.length;i+=4)if(Math.min(region[i],region[i+1],region[i+2])<230)commentInk++;return {commentInk,stroke:[...ctx.getImageData(200,200,1,1).data],comment:[...ctx.getImageData(900,800,1,1).data],score:[...ctx.getImageData(15,200,1,1).data]};},fs.readFileSync(path.join(dir,'page.png')).toString('base64'));return {pixels,info:info.stdout,png:fs.readFileSync(path.join(dir,'page.png'))};}finally{fs.rmSync(dir,{recursive:true,force:true});}}
test('Crowdmark: inline native PDF icon uses current feedback visibility; no extra checkbox or worker tab',async()=>{
 const p=await page('/student/assessments/work-a');assert.equal(await p.locator('.score-view__actions [data-action="work"]').count(),1);assert.equal(await p.locator('#sfu-crowdmark-export,input[type=checkbox]').count(),0);
 const count=tabs.size,marked=await download(p,'work');assert.match(marked.name,/-with-marks\.pdf$/);assert.equal(marked.bytes.subarray(0,8).toString(),'%PDF-1.4');assert.equal(tabs.size,count);
 const a=await pdfPixels(p,marked.bytes);assert.match(a.info,/Pages:\s+2/);assert.ok(a.pixels.stroke[0]>230&&a.pixels.stroke[1]<25);assert.ok(a.pixels.commentInk>30);
 await p.getByRole('button',{name:'Hide feedback',exact:true}).click();
 const clean=await download(p,'work');assert.match(clean.name,/-without-marks\.pdf$/);const b=await pdfPixels(p,clean.bytes);
 assert.deepEqual(b.pixels.stroke,[255,255,255,255]);assert.deepEqual(b.pixels.comment,[255,255,255,255]);assert.deepEqual(b.pixels.score,[255,255,255,255]);
 assert.equal(await p.getByRole('button',{name:'Show feedback',exact:true}).count(),1);await p.close();
});
test('Crowdmark: no export scrolling, including lazy images and pages outside the viewport',async()=>{
 const p=await page('/student/assessments/work-a');
 await p.evaluate(()=>{
  const img=document.querySelector('img.cm-aspect-img');img.setAttribute('data-src',img.src);img.src='data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';img.style.opacity='0';
  window.scrollTo(0,700);window.__exportStart={x:scrollX,y:scrollY};window.__scrollCalls=0;
  Element.prototype.scrollIntoView=function(){__scrollCalls++;throw Error('Unexpected export scrolling');};window.scrollTo=function(){__scrollCalls++;throw Error('Unexpected export scrolling');};
 });
 const event=p.waitForEvent('download');await p.locator('[data-action="work"]').evaluate(b=>b.click());const d=await event;const pixels=await pdfPixels(p,fs.readFileSync(await d.path()));assert.match(pixels.info,/Pages:\s+2/);
 assert.deepEqual(await p.evaluate(()=>({calls:__scrollCalls,same:scrollX===__exportStart.x&&scrollY===__exportStart.y})),{calls:0,same:true});await p.close();
});
test('Crowdmark: native cards, shadows and scores survive dark mode and PDF rendering',async()=>{
 const p=await page('/student/assessments/work-a');const paper=p.locator('.score-view__page-container').first();
 await p.addStyleTag({content:'.score-view__page-container { background: white }'});
 await paper.locator('img').evaluate(img=>img.decode());
 const native=await paper.screenshot();
 const paperColors=()=>paper.evaluate(node=>[node,...node.querySelectorAll('.comment__preview,.processed-text,.cm-points')].map(el=>{
  const computed=getComputedStyle(el);return [computed.backgroundColor,computed.color,computed.boxShadow];
 }));
 const originalColors=await paperColors();
 await p.addStyleTag({path:path.join(ROOT,'appearance/crowdmark-dark.css')});
 await p.evaluate(()=>Object.assign(document.documentElement.dataset,{sfuHelperDarkReader:'on',sfuHelperSite:'crowdmark'}));
 assert.equal(await p.locator('.cm-assignment__header').evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(36, 40, 47)');
 assert.deepEqual(await paperColors(),originalColors);
 const result=await download(p,'work'),rendered=await pdfPixels(p,result.bytes);
 const differences=await p.evaluate(async({native,pdf})=>{
  async function read(data){const image=await createImageBitmap(await(await fetch('data:image/png;base64,'+data)).blob());const c=document.createElement('canvas');c.width=image.width;c.height=image.height;const x=c.getContext('2d');x.drawImage(image,0,0);return x;}
  const a=await read(native),b=await read(pdf);return [[0,180,150,80],[580,750,260,140]].map(rect=>{const x=a.getImageData(...rect).data,y=b.getImageData(...rect).data;let sum=0;for(let i=0;i<x.length;i++)sum+=Math.abs(x[i]-y[i]);return sum/x.length;});
 },{native:native.toString('base64'),pdf:rendered.png.toString('base64')});
 assert.ok(differences.every(d=>d<6),'native annotation region mean pixel difference: '+differences);await p.close();
});
test('Crowdmark: native comments that extend beyond the scan are not cut off',async()=>{
 const p=await page('/student/assessments/work-a');const dimensions=await p.evaluate(async()=>{
  const page=document.querySelector('.score-view__page-container'),note=page.querySelector('.cm-comment');note.style.left='98%';
  const bounds=page.getBoundingClientRect(),r=note.getBoundingClientRect();const result=await SFUCrowdmarkExport.renderPage(page,true);
  return {width:result.width,required:Math.ceil(r.right-bounds.left),height:result.height};
 });assert.ok(dimensions.width>=dimensions.required);assert.ok(dimensions.height>=1294);await p.close();
});


test('Crowdmark: mixed scan and multiple-choice pages export completely with optional answer-key overlays',async()=>{
 const p=await page('/student/assessments/multiple-choice');
 const marked=await download(p,'work'),a=await pdfPixels(p,marked.bytes);assert.match(a.info,/Pages:\s+2/);
 assert.ok(a.pixels.stroke[1]>100&&a.pixels.stroke[0]<100,'answer-key overlay remains on marked MC page');
 await p.getByRole('button',{name:'Hide feedback',exact:true}).click();
 const clean=await download(p,'work'),b=await pdfPixels(p,clean.bytes);assert.match(b.info,/Pages:\s+2/);assert.deepEqual(b.pixels.stroke,[255,255,255,255]);
 assert.equal(await p.locator('.cm-multiple-choice__container').count(),1,'live answer sheet stays intact');await p.close();
});
test('Crowdmark: submitted assignment has a download action before grading and exports every uploaded page',async()=>{
 const p=await page('/student/assessments/submitted');assert.equal(await p.locator('.sfu-cm-submission-actions [data-action="work"]').count(),1);
 const result=await download(p,'work');assert.match(result.name,/-without-marks\.pdf$/);const pdf=await pdfPixels(p,result.bytes);assert.match(pdf.info,/Pages:\s+2/);
 assert.equal(await p.getByRole('button',{name:'Edit and resubmit',exact:true}).count(),1);assert.equal(await p.locator('.submitted-page').count(),2);await p.close();
});

test('Crowdmark: whole course navigates only the current tab, returns to course and clears native IndexedDB',async()=>{
 const p=await page('/student/courses/test-course'),navigations=[];p.on('framenavigated',frame=>{if(frame===p.mainFrame())navigations.push(frame.url());});
 await p.locator('[data-action="course"]').click();await p.locator('[data-action="zip-marks"]').check();const result=await download(p,'start-course'),files=zipFiles(result.bytes),report=JSON.parse(files.get('export-report.json'));
 assert.equal(report.complete,true);assert.deepEqual(report.works.map(w=>w.pages),[2,2]);assert.equal([...files.keys()].filter(n=>n.endsWith('.pdf')).length,2);
 assert.deepEqual(navigations.map(u=>new URL(u).pathname),['/student/courses/test-course','/student/assessments/work-a','/student/assessments/work-b','/student/courses/test-course']);assert.equal(tabs.size,1);assert.equal(maximumTabs,1);
 await p.waitForFunction(()=>SFUCrowdmarkCourseUI.job?.phase==='done');await new Promise(r=>setTimeout(r,100));assert.deepEqual(await cacheState(),{jobs:0,pages:0});
 assert.match(await p.locator('[data-counts]').textContent(),/Completed: 2 of 2.*Remaining: 0/);await clearExport(p);await p.close();
});
test('Crowdmark: ZIP marks choice is remembered and clean scans contain no teacher ink',async()=>{
 const p=await page('/student/courses/test-course');await p.locator('[data-action="course"]').click();await p.locator('[data-action="zip-marks"]').uncheck();const result=await download(p,'start-course'),files=zipFiles(result.bytes),r=JSON.parse(files.get('export-report.json'));assert.equal(r.teacherMarks,false);
 const clean=await pdfPixels(p,[...files].find(([n])=>n.endsWith('.pdf'))[1]);assert.deepEqual(clean.pixels.stroke,[255,255,255,255]);await clearExport(p);await p.locator('[data-action="course"]').click();assert.equal(await p.locator('[data-action="zip-marks"]').isChecked(),false);await p.getByRole('button',{name:'Cancel',exact:true}).last().click();await p.close();
});
test('Crowdmark: unavailable work is skipped and never becomes a truncated PDF',async()=>{
 const p=await page('/student/courses/partial-course');await p.locator('[data-action="course"]').click();const result=await download(p,'start-course'),files=zipFiles(result.bytes),r=JSON.parse(files.get('export-report.json'));assert.equal(r.complete,false);assert.equal(r.works[1].status,'skipped');assert.equal([...files.keys()].filter(n=>n.endsWith('.pdf')).length,1);assert.match(result.name,/-partial-/);await clearExport(p);await p.close();
});
test('Crowdmark: mixed answer sheets and submitted assignments remain complete during same-tab export',async()=>{
 const p=await page('/student/courses/mixed-course');await p.locator('[data-action="course"]').click();const result=await download(p,'start-course'),files=zipFiles(result.bytes),r=JSON.parse(files.get('export-report.json'));assert.equal(r.complete,true);assert.deepEqual(r.works.map(w=>w.pages),[2,2,2]);await clearExport(p);await p.close();
});
for(const interaction of ['click','keyboard','wheel','touch'])test('Crowdmark: trusted '+interaction+' stops same-tab export and blocks the underlying page',async()=>{
 const p=await page('/student/courses/slow-course');let downloaded=0;p.on('download',()=>downloaded++);await startCourse(p);await p.waitForURL(ORIGIN+'/student/assessments/slow');await p.locator('[data-warning]').waitFor();
 if(interaction==='click')await p.mouse.click(12,12);else if(interaction==='keyboard')await p.keyboard.press('a');else if(interaction==='wheel')await p.mouse.wheel(0,100);else await p.touchscreen.tap(12,12);
 await p.waitForFunction(()=>SFUCrowdmarkCourseUI.job?.phase==='stopped');assert.match(await p.locator('h2').filter({hasText:'Export stopped'}).textContent(),/stopped/);await new Promise(r=>setTimeout(r,350));assert.equal(p.url(),ORIGIN+'/student/assessments/slow');assert.equal(downloaded,0);assert.equal(await p.evaluate(()=>window.__keys),0);await clearExport(p);assert.deepEqual(await cacheState(),{jobs:0,pages:0});await p.close();
});
test('Crowdmark: after interruption, only fully collected works are offered in a partial ZIP',async()=>{
 const p=await page('/student/courses/half-course');await startCourse(p);await p.waitForURL(ORIGIN+'/student/assessments/slow');await p.waitForFunction(()=>SFUCrowdmarkCourseUI.job?.saved===1);await p.mouse.wheel(0,100);await p.waitForFunction(()=>SFUCrowdmarkCourseUI.job?.phase==='stopped');
 assert.match(await p.locator('[data-counts]').textContent(),/Completed: 1 of 2.*Remaining: 1/);const result=await download(p,'course-partial'),files=zipFiles(result.bytes),r=JSON.parse(files.get('export-report.json'));assert.equal(r.complete,false);assert.deepEqual(r.works.map(w=>w.status),['complete','not-exported']);assert.equal([...files.keys()].filter(n=>n.endsWith('.pdf')).length,1);await clearExport(p);await p.close();
});
test('Crowdmark: refresh stops rather than restarting or losing collected complete work',async()=>{
 const p=await page('/student/courses/half-course');await startCourse(p);await p.waitForURL(ORIGIN+'/student/assessments/slow');await p.waitForFunction(()=>SFUCrowdmarkCourseUI.job?.saved===1);await p.reload();await p.waitForFunction(()=>SFUCrowdmarkCourseUI.job?.phase==='stopped');assert.equal(await p.evaluate(()=>SFUCrowdmarkCourseUI.job.saved),1);await clearExport(p);assert.deepEqual(await cacheState(),{jobs:0,pages:0});await p.close();
});
test('Crowdmark: explicit Stop button cancels and closing the tab releases cached pages',async()=>{
 const p=await page('/student/courses/half-course');await startCourse(p);await p.waitForURL(ORIGIN+'/student/assessments/slow');await p.waitForFunction(()=>SFUCrowdmarkCourseUI.job?.saved===1);if(process.env.SFU_TEST_SCREENSHOT_DIR)await p.screenshot({path:path.join(process.env.SFU_TEST_SCREENSHOT_DIR,'course-active.png')});await p.locator('[data-action="course-stop"]').click();await p.waitForFunction(()=>SFUCrowdmarkCourseUI.job?.phase==='stopped');assert.equal((await cacheState()).pages,2);await p.close();await new Promise(r=>setTimeout(r,200));assert.deepEqual(await cacheState(),{jobs:0,pages:0});
});
test('Crowdmark: leaving the tab stops the process and keeps it stopped',async()=>{
 const p=await page('/student/courses/slow-course');await startCourse(p);await p.waitForURL(ORIGIN+'/student/assessments/slow');await p.waitForFunction(()=>SFUCrowdmarkCourseUI.job?.phase==='work');await p.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));});await p.waitForFunction(()=>SFUCrowdmarkCourseUI.job?.phase==='stopped');assert.match(await p.locator('[data-current]').textContent(),/left the tab/);await clearExport(p);await p.close();
});


test('Crowdmark: unanswered questions are real PDF pages in direct and course downloads',async()=>{
 const p=await page('/student/assessments/unanswered');
 await p.evaluate(()=>{const original=SFUCrowdmarkDOM.nodeToDataURL;SFUCrowdmarkDOM.nodeToDataURL=(node,...args)=>{if(node.querySelector('.score-view__page-not-answered'))window.__unanswered={text:node.textContent,score:!!node.querySelector('.score-view__points-indicator')};return original(node,...args);};});
 const marked=await download(p,'work'),a=await pdfPixels(p,marked.bytes);assert.match(a.info,/Pages:\s+3/);assert.match(await p.evaluate(()=>__unanswered.text),/Q3.*Explain why.*wasn't answered/s);assert.equal(await p.evaluate(()=>__unanswered.score),true);
 await p.getByRole('button',{name:'Hide feedback',exact:true}).click();const clean=await download(p,'work');assert.match((await pdfPixels(p,clean.bytes)).info,/Pages:\s+3/);assert.equal(await p.evaluate(()=>__unanswered.score),false);await p.evaluate(()=>document.querySelectorAll('.score-view__page-container:not(.score-view__page--no-pages)').forEach(n=>n.remove()));const blankOnly=await download(p,'work');assert.match((await pdfPixels(p,blankOnly.bytes)).info,/Pages:\s+1/);await p.close();
 const c=await page('/student/courses/unanswered-course');await c.locator('[data-action="course"]').click();const result=await download(c,'start-course'),r=JSON.parse(zipFiles(result.bytes).get('export-report.json'));assert.equal(r.complete,true);assert.deepEqual(r.works.map(w=>w.pages),[3,2]);await clearExport(c);await c.close();
});
test('Crowdmark: image rendering never waits for a browser animation frame',async()=>{
 const p=await page('/student/assessments/work-a');await p.evaluate(()=>{window.__frames=0;window.requestAnimationFrame=()=>{__frames++;return 1;};window.cancelAnimationFrame=()=>{};});
 const event=p.waitForEvent('download',{timeout:15000});await p.locator('[data-action="work"]').evaluate(b=>b.click());const d=await event,bytes=fs.readFileSync(await d.path());assert.match(bytes.subarray(0,8).toString(),/%PDF-1.4/);assert.equal(await p.evaluate(()=>__frames),0);await p.close();
});
test('Crowdmark: a stalled page renderer can be stopped without hanging the progress panel',async()=>{
 const p=await page('/student/courses/test-course');await startCourse(p);await p.waitForURL(ORIGIN+'/student/assessments/work-a');await p.evaluate(()=>{SFUCrowdmarkDOM.createImage=()=>new Promise(()=>{});});
 await p.waitForFunction(()=>document.querySelector('#sfu-cm-course-overlay')?.shadowRoot.querySelector('[data-current]').textContent.includes('Rendering page image'),{},{polling:50});
 await p.mouse.click(12,12);await p.waitForFunction(()=>SFUCrowdmarkCourseUI.job?.phase==='stopped');await clearExport(p);assert.deepEqual(await cacheState(),{jobs:0,pages:0});await p.close();
});
test('Crowdmark: SPA course changes start from a fresh same-tab document instead of failing document validation',async()=>{
 const p=await page('/student/courses/test-course');await p.evaluate(()=>history.pushState(null,'','/student/courses/spa-course'));await p.waitForTimeout(850);await p.locator('[data-action="course"]').click();const result=await download(p,'start-course'),r=JSON.parse(zipFiles(result.bytes).get('export-report.json'));assert.equal(r.complete,true);assert.equal(p.url(),ORIGIN+'/student/courses/spa-course');await clearExport(p);await p.close();
});
test('Crowdmark: added UI messages and progress are English throughout the export',async()=>{
 const p=await page('/student/courses/slow-course');await p.locator('[data-action="course"]').click();assert.doesNotMatch(await p.locator('#sfu-cm-course-dialog').innerText(),/[А-Яа-яЁё]/);await p.locator('[data-action="start-course"]').click();await p.waitForURL(ORIGIN+'/student/assessments/slow');await p.waitForFunction(()=>SFUCrowdmarkCourseUI.job?.phase==='work');assert.match(await p.locator('[data-counts]').textContent(),/Completed: 0 of 2.*Remaining: 2/);assert.doesNotMatch(await p.locator('.card').innerText(),/[А-Яа-яЁё]/);await p.locator('[data-action="course-stop"]').click();assert.doesNotMatch(await p.locator('.card').innerText(),/[А-Яа-яЁё]/);await clearExport(p);await p.close();
});
test('Crowdmark: no uncaught browser runtime errors',()=>assert.deepEqual(errors,[]));
