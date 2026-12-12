'use strict';
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),{chromium}=require('playwright'),{mockPage,modules,K}=require('./helpers.cjs');
let browser;
before(async()=>browser=await chromium.launch({headless:true,...(process.env.SFU_TEST_CHROMIUM_PATH?{executablePath:process.env.SFU_TEST_CHROMIUM_PATH}:{})}));
after(async()=>browser?.close());
const html=`<html><meta charset="utf-8"><body><div class="active-term-label">2027 Spring</div><div class="reg_legend"><div class="course_box"><div class="legend_table computer-only"><div class="course_header bc1" role="checkbox" onclick="window.pinCount=(window.pinCount||0)+1"><div class="header_cell"><h4 class="course_title">CMPT 303<button data-sfu-helper-ui>R</button></h4><div><span class="mobileNUmber">1-</span>Operating Systems</div><div id="hoursInLegend">Wed 1:30–2:20 PM</div></div></div><div class="selection_row"><table><tr><td class="legendSelect is-checked"></td><td><strong class="type_block">LEC D100</strong><span class="course_state">Wait Listed - Pos: 57</span><span class="crn_value">4356</span><span class="seatText">135/150</span><span class="waitText">74/300</span></td><td><div class="credits_block">3.0 Units</div></td></tr></table></div></div></div></div><div class="bottom-buttons noprint"><div><button class="mdl-button mdl-js-button">Print</button><span id="createShareLink"><button class="mdl-button mdl-js-button">Share</button></span></div></div></body></html>`;
async function schedule(seed={}) {
 const result=await mockPage(browser,'share.html',seed,html,'https://myschedule.erp.sfu.ca');
 await result.page.context().grantPermissions(['clipboard-read','clipboard-write']);
 await result.page.addStyleTag({url:'https://myschedule.erp.sfu.ca/share-snapshot.css'});
 await modules(result.page,['ui/snapshot-frame.js','share-snapshot.js','sites/myschedule-share.js']);
 await result.page.waitForSelector('.sfu-share-copy');return result;
}
async function imageInfo(page){return page.evaluate(async()=>{const item=(await navigator.clipboard.read())[0];const blob=await item.getType('image/png');const image=await createImageBitmap(blob);return {type:blob.type,size:blob.size,width:image.width,height:image.height}});}
test('Sharing copies a real PNG to Chromium clipboard and previews/downloads the same image',async()=>{
 const {page,errors}=await schedule();await page.locator('.sfu-share-copy').click();await page.waitForSelector('#sfu-share-notice:has-text("Screenshot copied")');
 const info=await imageInfo(page);assert.equal(info.type,'image/png');assert.equal(info.width,1600);assert(info.height>400);assert(info.size>10000);
 await page.locator('#sfu-share-notice button:has-text("Preview")').click();await page.waitForSelector('#sfu-share-dialog[open]');
 assert.equal(await page.locator('#sfu-share-dialog img').evaluate(n=>n.naturalWidth),1600);
 await page.setViewportSize({width:360,height:800});assert(await page.locator('#sfu-share-dialog').evaluate(n=>n.getBoundingClientRect().right<=innerWidth));
 const pending=page.waitForEvent('download');await page.locator('#sfu-share-dialog button:has-text("Download PNG")').click();const download=await pending;assert.equal(download.suggestedFilename(),'SFU-Helper-enrollment-Spring-2027.png');
 await page.locator('#sfu-share-dialog button:has-text("Close")').click();await page.waitForSelector('#sfu-share-dialog',{state:'detached'});assert.deepEqual(errors,[]);await page.close();
});
test('Per-course copy never changes the native pin state; SPA remount does not duplicate controls',async()=>{
 const {page,errors}=await schedule();await page.locator('.sfu-share-course').click();await page.waitForSelector('#sfu-share-notice:has-text("Screenshot copied")');assert.equal(await page.evaluate(()=>window.pinCount||0),0);
 await page.evaluate(()=>{SFUMyScheduleShare.mount();SFUMyScheduleShare.mount();document.querySelector('.seatText').textContent='140/150'});
 await page.locator('.sfu-share-course').click();await page.waitForFunction(()=>!document.querySelector('.sfu-share-course').disabled);
 assert.equal(await page.locator('.sfu-share-toolbar').count(),0);assert.equal(await page.locator('.sfu-share-copy').count(),1);assert.equal(await page.locator('.sfu-share-course').count(),1);
 assert.equal(await page.locator('.course_state + .sfu-share-course').count(),1);assert.equal(await page.locator('#createShareLink').evaluate(n=>n.parentElement.firstElementChild.classList.contains('sfu-share-copy')),true);
 await page.evaluate(()=>chrome.storage.local.set({'course-rmp-helper-v2:settings':{helperEnabled:false}}));await page.waitForSelector('.sfu-share-copy',{state:'detached'});assert.equal(await page.locator('.sfu-share-course').count(),0);assert.deepEqual(errors,[]);await page.close();
});
test('Clipboard denial gives an actionable failure and PNG download, never a copied confirmation',async()=>{
 const {page,errors}=await schedule();await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{write:()=>Promise.reject(new Error('Permission denied'))},configurable:true}));
 await page.locator('.sfu-share-copy').click();await page.waitForSelector('#sfu-share-notice:has-text("Could not copy")');assert(!(await page.locator('#sfu-share-notice').innerText()).includes('Screenshot copied'));assert.equal(await page.locator('#sfu-share-notice button:has-text("Download PNG")').count(),1);assert.equal(await page.locator('.sfu-share-copy').isDisabled(),false);assert.deepEqual(errors,[]);await page.close();
});
const history={takenCoursesStartTerm:'2026-spring',takenCourseSemesters:[{termId:'2026-spring',courseRecords:[{course:'CMPT225',credits:3,grade:'A',status:'Taken'}]},{termId:'2026-fall',courseRecords:[{course:'CMPT225',credits:3,grade:'C',status:'Taken'},{course:'MATH152',credits:3,grade:'A-',status:'Taken'},{course:'HIST102',credits:3,grade:'A',status:'Transfer'},{course:'STAT271',credits:3,grade:'',status:'In Progress'}]}]};
test('Planner copy shares only its chosen semester, preserves GPA exclusions, and writes PNG',async()=>{
 const {page,errors}=await mockPage(browser,'taken-courses.html',{[K+'settings']:history});await page.context().grantPermissions(['clipboard-read','clipboard-write']);await page.waitForSelector('.semester-card[data-term-id="2026-fall"] .share-semester');
 await page.evaluate(()=>{const original=SFUShareSnapshot.copy;SFUShareSnapshot.copy=(model,button)=>{window.lastShareModel=model;return original(model,button)}});
 await page.locator('.semester-card[data-term-id="2026-fall"] .share-semester').click();await page.waitForSelector('#sfu-share-notice:has-text("Screenshot copied")');
 const model=await page.evaluate(()=>lastShareModel);assert.equal(model.kind,'grades');assert.equal(model.term,'Fall 2026');assert.equal(model.gpa,3.67);assert.equal(model.courses.length,4);assert.equal(model.courses.find(c=>c.course==='CMPT 225').note,'Retake excluded');assert.equal(model.courses.find(c=>c.course==='HIST 102').note,'Transfer — not in GPA');assert.equal((await imageInfo(page)).width,1600);assert.deepEqual(errors,[]);await page.close();
});
test('Combined share copies a 2400px three-column overview with the parsed weekly schedule',async()=>{
 const {page,errors}=await schedule();
 await page.evaluate(()=>{
   const box=document.querySelector('.course_box');box.querySelector('[id="hoursInLegend"]').textContent='Mon, Wed, Fri 10:30 AM to 11:20 AM';
   for(const course of ['CMPT 308','CMPT 354']){const clone=box.cloneNode(true);clone.querySelector('.sfu-share-course')?.remove();clone.querySelector('.course_title').textContent=course;document.querySelector('.reg_legend').append(clone);}
   SFUMyScheduleShare.mount();const original=SFUShareSnapshot.copy;SFUShareSnapshot.copy=(m,b)=>{window.lastOverview=m;return original(m,b)};
 });
 await page.locator('.sfu-share-copy').click();await page.waitForSelector('#sfu-share-notice:has-text("Screenshot copied")');
 const m=await page.evaluate(()=>lastOverview);assert.equal(m.courses.length,3);assert.equal(m.schedule.events.length,9);assert.equal(m.schedule.events[0].start,630);assert.equal((await imageInfo(page)).width,2400);
 await page.locator('#sfu-share-notice button:has-text("Preview")').click();await page.waitForSelector('#sfu-share-dialog[open]');assert.equal(await page.locator('#sfu-share-dialog img').evaluate(n=>n.naturalWidth),2400);assert.deepEqual(errors,[]);await page.close();
});

test('Semester difficulty uses cached course evidence, refreshes on reopen and respects settings',async t=>{
 const savedAt = Date.now();
 const cached = data => ({data,savedAt});
 const seed = {
  [K+'coursediggers-stats-v2:CMPT354']:cached({fetchedAt:savedAt,stats:{difficulty:4.2,workload:4.6,
   distribution:{total:100,grades:[{grade:'B',count:80},{grade:'D',count:20}]}}}),
  [K+'course-professor-rankings-v19-instructor-forecast:CMPT354:course']:cached({
   rankingScope:'course',fullData:true,professors:[
    {dataScope:'course',difficulty:4.1,count:12,name:'Example'},
    {dataScope:'course',difficulty:4.8,count:8,name:'Alex Tester'},
    {dataScope:'overall',difficulty:1,count:100,name:'Fallback'}
   ]})
 };
 const excluded = html.match(/<div class="course_box".*?(?=<\/div><div class="bottom-buttons)/)[0];
 const scheduleHtml = html.replace('CMPT 303','CMPT 354').replace('<body>', `<body>
  <input type="checkbox" id="cnf_toggle_1" aria-label="CMPT 354 Database Systems I" checked>
  <input type="checkbox" id="cnf_toggle_2" aria-label="CMPT 308 Computability and Complexity">`)
  .replace('<div class="bottom-buttons', `${excluded.replace('CMPT 303','CMPT 308')}<div class="bottom-buttons`);
 const {page,errors}=await mockPage(browser,'schedule.html',seed,scheduleHtml,'https://myschedule.erp.sfu.ca');
 t.after(()=>page.close());
 await page.addStyleTag({url:'https://myschedule.erp.sfu.ca/share-snapshot.css'});
 await modules(page,['data/coursediggers-map.js','modules/course-data.js','modules/course-insights.js','modules/prerequisites.js','content.js',
  'ui/snapshot-frame.js','share-snapshot.js','modules/semester-difficulty.js','sites/myschedule-share.js']);
 await page.locator('.course_box').first().locator('.credits_block').evaluate(node=>{
  const instructor=document.createElement('span');
  instructor.title='Instructor';
  instructor.textContent='Alex Tester';
  node.after(instructor);
 });
 const button=page.locator('.sfu-load-button');
 await button.click({timeout:3000});
 const panel=page.locator('#sfu-semester-difficulty');
 await panel.getByText('4.6/5', {exact:true}).waitFor({timeout:4000});
 assert.equal(await panel.evaluate(el=>getComputedStyle(el).getPropertyValue('--sfu-course-card-accent').trim()),'#b5121b');
 await page.evaluate(key=>chrome.storage.local.set({[key]:{theme:'dark'}}),K+'settings');
 await page.waitForFunction(()=>document.querySelector('#sfu-semester-difficulty')?.dataset.theme==='dark');
 assert.equal(await panel.evaluate(el=>getComputedStyle(el).getPropertyValue('--sfu-course-card-accent').trim()),'#ff6069');
 assert.equal(await panel.getByText('20% of 100 grades').count(),1);
 assert.equal(await panel.getByText('4.1/5 (12 reviews)').count(),1);
 assert.equal(await panel.getByText('Instructor · Alex Tester').count(),1);
 assert.equal(await panel.getByText('4.8/5 · 8 course reviews').count(),1);
 assert.equal(await panel.getByText('CMPT 308').count(),0);
 assert.equal(await panel.getByText('How the estimate works').count(),0);
 assert.match(await panel.innerText(),/3 units/);
 await page.keyboard.press('Escape');
 await page.locator('.credits_block').first().evaluate(n=>n.textContent='4 Units');
 await button.click();
 await panel.getByText('4.6/5', {exact:true}).waitFor({timeout:4000});
 assert.match(await panel.innerText(),/4 units/);
 await page.setViewportSize({width:320,height:700});
 assert.equal(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
 await page.keyboard.press('Escape');
 await page.locator('#cnf_toggle_1').evaluate(el=>el.checked=false);
 await button.click();
 assert.equal(await panel.getByText('Check at least one course in the left sidebar to see an estimate.').count(),1);
 await page.evaluate(key=>chrome.storage.local.set({[key]:{helperEnabled:false}}),K+'settings');
 await button.waitFor({state:'detached'});
 await panel.waitFor({state:'detached'});
 assert.deepEqual(errors,[]);
});
