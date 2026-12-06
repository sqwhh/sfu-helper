'use strict';
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),{chromium}=require('playwright'),{mockPage,modules,K}=require('./helpers.cjs');
let browser;
before(async()=>browser=await chromium.launch({headless:true,...(process.env.SFU_TEST_CHROMIUM_PATH?{executablePath:process.env.SFU_TEST_CHROMIUM_PATH}:{})}));
after(async()=>browser?.close());
const html=`<html><body><div class="active-term-label">2027 Spring</div><div class="reg_legend"><div class="course_box"><div class="legend_table computer-only"><div class="course_header bc1" role="checkbox" onclick="window.pinCount=(window.pinCount||0)+1"><div class="header_cell"><h4 class="course_title">CMPT 303<button data-sfu-helper-ui>R</button></h4><div><span class="mobileNUmber">1-</span>Operating Systems</div><div id="hoursInLegend">Wed 1:30–2:20 PM</div></div></div><div class="selection_row"><table><tr><td class="legendSelect is-checked"></td><td><strong class="type_block">LEC D100</strong><span class="course_state">Wait Listed - Pos: 57</span><span class="crn_value">4356</span><span class="seatText">135/150</span><span class="waitText">74/300</span></td><td><div class="credits_block">3.0 Units</div></td></tr></table></div></div></div></div><div class="bottom-buttons noprint"><div><button class="mdl-button mdl-js-button">Print</button><span id="createShareLink"><button class="mdl-button mdl-js-button">Share</button></span></div></div></body></html>`;
async function schedule(seed={}) {
 const result=await mockPage(browser,'share.html',seed,html,'https://myschedule.erp.sfu.ca');
 await result.page.context().grantPermissions(['clipboard-read','clipboard-write']);
 await result.page.addStyleTag({url:'https://myschedule.erp.sfu.ca/share-snapshot.css'});
 await modules(result.page,['share-snapshot.js','sites/myschedule-share.js']);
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
