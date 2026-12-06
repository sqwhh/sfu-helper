'use strict';
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{chromium}=require('playwright'),{ROOT,K,mockPage,modules}=require('./helpers.cjs');
let browser;before(async()=>browser=await chromium.launch({headless:true,...(process.env.SFU_TEST_CHROMIUM_PATH?{executablePath:process.env.SFU_TEST_CHROMIUM_PATH}: {})}));after(async()=>browser?.close());
const baseModules=['course-relations.js','data/wqb-catalog.js','modules/course-data.js','modules/course-equivalents.js','modules/academic-requirements.js','modules/program-progress.js','modules/program-pathways.js','modules/program-units.js'];
for(const fixture of ['applied-mathematics-minor.html','computing-science-spring.html','mbb-major.html','business-major.html','engineering-electronics.html'])test('Browser program UI: '+fixture,async()=>{
 const html=fs.readFileSync(path.join(__dirname,'../fixtures',fixture),'utf8'),{page,errors}=await mockPage(browser,'program.html',{},html);
 await page.evaluate(()=>history.replaceState(null,'','/students/calendar/2026/fall/programs/test/major.html'));await modules(page,baseModules);await page.addStyleTag({content:fs.readFileSync(path.join(ROOT,'program-progress.css'),'utf8')});
 await page.evaluate(()=>SFUProgramProgress.mount());assert.equal(await page.locator('#sfu-program-progress').count(),1);
 assert.equal(await page.locator('[role="progressbar"]').getAttribute('aria-valuenow'),'0');
 await page.evaluate(()=>SFUProgramProgress.mount());assert.equal(await page.locator('#sfu-program-progress').count(),1);
 await page.setViewportSize({width:390,height:844});const fits=await page.locator('#sfu-program-progress').evaluate(n=>n.getBoundingClientRect().right<=innerWidth);assert.ok(fits);
 await page.evaluate(()=>document.documentElement.dataset.sfuHelperDarkReader='on');const bg=await page.locator('#sfu-program-progress').evaluate(n=>getComputedStyle(n).backgroundColor);assert.equal(bg,'rgb(28, 44, 44)');
 assert.deepEqual(errors,[]);await page.close();
});
const history={takenCoursesStartTerm:'2026-spring',takenCourseSemesters:[{termId:'2026-spring',courseRecords:[{course:'MATH152',grade:'A',credits:3,status:'Taken'}]},{termId:'2026-fall',courseRecords:[{course:'MATH152',grade:'C',credits:3,status:'Taken'},{course:'MBB222',grade:'F',credits:3,status:'Taken'},{course:'HIST102',grade:'A',credits:3,status:'Transfer'}]}]};
test('Planner actual UI displays weighted GPA and earned-credit exclusions',async()=>{const {page,errors}=await mockPage(browser,'taken-courses.html',{[K+'settings']:history});await page.waitForFunction(()=>document.querySelector('#gpa-value')?.textContent==='2.00');assert.equal(await page.locator('#gpa-credits-count').innerText(),'6');assert.equal(await page.locator('#gpa-retake-excluded').innerText(),'1');assert.equal(await page.evaluate(()=>calculateEarnedCreditSummary().earnedCredits),6);assert.deepEqual(errors,[]);await page.close();});
test('Planner invalid grade is cleared; a valid edit saves and recomputes',async()=>{const {page,errors}=await mockPage(browser,'taken-courses.html',{[K+'settings']:history});await page.waitForSelector('.grade-input');const row=page.locator('.course-record-row[data-course="MBB222"]');await row.locator('.grade-input').fill('A+++');await row.locator('.grade-input').press('Enter');await page.waitForFunction(()=>__store['course-rmp-helper-v2:settings'].takenCourseSemesters.flatMap(s=>s.courseRecords).find(r=>r.course==='MBB222').grade==='');await page.locator('.course-record-row[data-course="MBB222"] .grade-input').fill('A-');await page.locator('.course-record-row[data-course="MBB222"] .grade-input').press('Enter');await page.waitForFunction(()=>__store['course-rmp-helper-v2:settings'].takenCourseSemesters.flatMap(s=>s.courseRecords).find(r=>r.course==='MBB222').grade==='A-');assert.deepEqual(errors,[]);await page.close();});
test('Settings actual UI exports JSON with metadata and pinned subjects',async()=>{const {page,errors}=await mockPage(browser,'settings.html',{[K+'settings']:history,[K+'subject-preferences']:{pinnedSubjects:['MBB','CMPT']}});await page.waitForSelector('#export-settings');const event=page.waitForEvent('download');await page.locator('#export-settings').click();const d=await event;const content=JSON.parse(fs.readFileSync(await d.path(),'utf8'));assert.equal(content.schemaVersion,'sfu-helper-settings-export/v1');assert.deepEqual(content.subjectPreferences.pinnedSubjects,['MBB','CMPT']);assert.deepEqual(errors,[]);await page.close();});
test('Settings actual file import preserves theme; clear cache keeps APR/preferences',async()=>{const seed={[K+'settings']:{...history,theme:'dark'},[K+'academic-requirements']:{requirements:[{title:'test'}]},[K+'program-progress-preferences']:{test:{Stream:true}},[K+'rmp:test']:{cached:true}};const {page,errors}=await mockPage(browser,'settings.html',seed);page.on('dialog',d=>d.accept());await page.waitForSelector('#import-course-data-input',{state:'attached'});await page.locator('#import-course-data-input').setInputFiles({name:'courses.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({schemaVersion:'sfu-helper-course-manager-export/v2',courseManager:{takenCourseSemesters:[{termId:'2026-fall',courseRecords:[{course:'MBB231',grade:'A',credits:3,status:'Taken'}]}]}}))});await page.waitForFunction(()=>__store['course-rmp-helper-v2:settings'].takenCourseSemesters[0]?.courseRecords?.[0]?.course==='MBB231');await page.locator('.advanced-panel > summary').click();await page.locator('#clear-cache').click();await page.waitForFunction(()=>!__store['course-rmp-helper-v2:rmp:test']);assert.equal(await page.evaluate(()=>__store['course-rmp-helper-v2:settings'].theme),'dark');assert.ok(await page.evaluate(()=>__store['course-rmp-helper-v2:academic-requirements']));assert.ok(await page.evaluate(()=>__store['course-rmp-helper-v2:program-progress-preferences']));assert.deepEqual(errors,[]);await page.close();});
test('Native actual MATH152 prerequisite sentence: alternative grades and cleanup',async()=>{const data=require('../fixtures/public-outlines.json').responses.find(x=>x.url.includes('/math/152/')).data.info.prerequisites;const linked=data.replace(/MATH (\d{3})/g,'<a href="https://www.sfu.ca/students/calendar/2026/fall/courses/math/$1.html">MATH $1</a>');const {page,errors}=await mockPage(browser,'program.html',{},`<html><body><div class="course-description">Prerequisite: ${linked}</div></body></html>`);await page.evaluate(()=>history.replaceState(null,'','/students/calendar/2026/fall/programs/test.html'));await modules(page,['modules/course-data.js','course-relations.js','modules/prerequisites.js','modules/calendar-prerequisites.js']);await page.evaluate(()=>SFUCalendarPrerequisites.refresh({takenCourseSemesters:[{termId:'2026-fall',courseRecords:[{course:'MATH151',grade:'C-',credits:3,status:'Taken'}]}]}));assert.equal(await page.locator('.sfu-native-course-eligibility').innerText(),'✓ Can take');assert.equal(await page.locator('a:has-text("MATH 151")').getAttribute('data-sfu-prerequisite-state'),'met');assert.equal(await page.locator('a:has-text("MATH 150")').getAttribute('data-sfu-prerequisite-state'),null,'unused alternative stays neutral');await page.evaluate(()=>SFUCalendarPrerequisites.refresh({},false));assert.equal(await page.locator('.sfu-native-course-eligibility').count(),0);assert.equal(await page.locator('[data-sfu-prerequisite-state]').count(),0);assert.deepEqual(errors,[]);await page.close();});

test('CourSys hides saved courses at the first paint and on native redraws before the main script loads',async()=>{
 const seed={[K+'settings']:{takenCourses:['CMPT120'],takenCourseSemesters:[{courseRecords:[{course:'CMPT125'}]}]}};
 const html='<html><body><table id="courses"><thead><tr><th>Semester</th><th>Course</th></tr></thead><tbody></tbody></table><a id="courses_next">Next</a></body></html>';
 const {page,errors}=await mockPage(browser,'browse/',seed,html,'https://coursys.sfu.ca');
 await page.evaluate(()=>{
  const get=chrome.storage.local.get;
  chrome.storage.local.get=key=>new Promise(resolve=>{window.finishRead=()=>get(key).then(resolve);});
  window.drawCourses=codes=>{
   document.querySelector('#courses tbody').innerHTML=codes.map(code=>'<tr><td>Spring 2027</td><td>'+code+'</td></tr>').join('');
   return new Promise(resolve=>requestAnimationFrame(()=>resolve(Array.from(document.querySelectorAll('#courses tbody tr'))
    .filter(row=>getComputedStyle(row).display!=='none'&&getComputedStyle(row).visibility==='visible')
    .map(row=>row.cells[1].textContent))));
  };
 });
 await page.addStyleTag({content:fs.readFileSync(path.join(ROOT,'sites/coursys-taken-start.css'),'utf8')});
 await modules(page,['sites/coursys-taken-start.js']);
 const codes=['CMPT\u00a0120 D100','CMPT 125 D100','CMPT 225 D100'];
 assert.deepEqual(await page.evaluate(codes=>drawCourses(codes),codes),[]);
 await page.evaluate(()=>finishRead());
 assert.deepEqual(await page.evaluate(codes=>drawCourses(codes),codes),['CMPT 225 D100']);
 assert.deepEqual(await page.evaluate(()=>drawCourses(['CMPT 120 D200'])),[]);
 await page.evaluate(()=>history.replaceState(null,'','/browse/#!subject=CMPT&number=120'));
 assert.deepEqual(await page.evaluate(()=>drawCourses(['CMPT 120 D200'])),['CMPT 120 D200']);
 await page.evaluate(()=>history.replaceState(null,'','/browse/#!subject=CMPT'));
 await page.evaluate(key=>chrome.storage.local.set({[key]:{...__store[key],takenCoursesHideEnabled:false}}),K+'settings');
 assert.deepEqual(await page.evaluate(codes=>drawCourses(codes),codes),codes);
 assert.deepEqual(errors,[]);await page.close();
});

for (const changed of [false,true]) test(`CourSys loads repeated batches of 100 and ${changed?'updates changed rows':'keeps identical rows'}`,async()=>{
 const row=(number,section=100)=>['Spring 2027',`<a href="/browse/info/2027sp-cmpt-${number}-d${section}">CMPT ${number} D${section}</a>`,'TBA'];
 const native=[row(120),row(125),row(130),...Array.from({length:97},(_,i)=>row(200+i))];
 const next=[native[3],...Array.from({length:98},(_,i)=>row(120,200+i)),row(310)];
 const following=Array.from({length:100},(_,i)=>row(320+i));
 const all=[...native,row(125,200),...next.slice(1),...following];
 if(changed)all[200]=[...all[200].slice(0,2),'Updated instructor'];
 const markup=native.map(data=>'<tr>'+data.map(cell=>'<td>'+cell+'</td>').join('')+'</tr>').join('');
 const html=`<html><body>
  <form id="filterform"><ul><li><label>Crosslisted [?]</label><span class="field"><span class="field">
   <label for="id_xlist_0"><input type="checkbox" name="xlist" value="yes" id="id_xlist_0"></label>
  </span></span></li></ul></form>
  <table id="courses"><thead><tr><th>Semester</th><th>Course</th><th>Instructor</th></tr></thead><tbody>${markup}</tbody></table>
  <a id="courses_next">Next</a>
 </body></html>`;
 const settings={takenCourses:['CMPT120','CMPT125','CMPT130'],displayMode:'off',scorePillsEnabled:false,courSysScoreSortEnabled:false,courseHoverEnabled:false};
 const {page,errors}=await mockPage(browser,'browse/',{[K+'settings']:settings},html,'https://coursys.sfu.ca');
 let finishFull;
 const fullReady=new Promise(resolve=>{finishFull=resolve;});
 const requests=[];
 await page.route(url=>url.pathname==='/browse/' && url.searchParams.get('tabledata')==='yes',async route=>{
  const params=new URL(route.request().url()).searchParams;
  const length=params.get('length'),start=params.get('start');
  requests.push([start,length,params.get('subject[]'),params.get('order[0][column]')]);
  if(length==='-1') await fullReady;
  await route.fulfill({json:{data:length==='-1'?all:start==='100'?next:following,recordsFiltered:all.length,recordsTotal:all.length}});
 });
 try {
  await page.addStyleTag({content:fs.readFileSync(path.join(ROOT,'sites/coursys-taken-start.css'),'utf8')});
  await modules(page,['sites/coursys-taken-start.js']);
  await page.evaluate(({native,recordCount})=>{
   const settings={iDraw:1,oFeatures:{bServerSide:true},nTBody:document.querySelector('#courses tbody'),aoData:[]};
   function record(row,data,index){
    row._DT_RowIndex=index;
    const anCells=Array.from(row.cells);
    anCells.forEach((cell,column)=>{cell._DT_CellIndex={row:index,column};});
    return {nTr:row,anCells,_aData:data};
   }
   settings.aoData=Array.from(settings.nTBody.rows,(row,index)=>record(row,native[index],index));
   const page=()=>0;
   let rows=[];
   page.info=()=>({start:0,end:100,length:100,recordsDisplay:recordCount,recordsTotal:recordCount});
   page.len=()=>100;
   function drawRows(data){
    settings.nTBody.innerHTML=data.slice(0,100).map(row=>'<tr>'+row.map(cell=>'<td>'+cell+'</td>').join('')+'</tr>').join('');
    settings.aoData=Array.from(settings.nTBody.rows,(row,index)=>record(row,data[index],index));
   }
   const api={page,settings:()=>[settings],order:()=>[[1,'asc']],clear:()=>{rows=[];},
    ajax:{params:()=>({draw:1,start:0,length:100,tabledata:'yes',subject:['CMPT'],order:[{column:1,dir:'asc'}]}),json:()=>({draw:1}),url:()=>location.pathname,reload:()=>drawRows(native)},
    rows:{add:data=>{rows=data;}},draw:()=>drawRows(rows)};
   function jquery(){return {DataTable:()=>api,on(){}};}
   jquery.fn={dataTable:{isDataTable:()=>true}};
   window.jQuery=jquery;
   window.readCurrentRows=()=>Array.from(document.querySelectorAll('#courses tbody tr')).filter(row=>getComputedStyle(row).display!=='none');
   window.nativeFilterEvents=[];
   const form=document.getElementById('filterform');
   for(const type of ['input','change']) form.addEventListener(type,event=>nativeFilterEvents.push(event.target.id));
  },{native,recordCount:all.length});
  await modules(page,['data/coursediggers-map.js','modules/course-data.js','modules/course-insights.js','content.js']);
  const preview=page.locator('tr[data-sfu-taken-course-preview]');
  await preview.nth(2).waitFor();
  assert.deepEqual(await preview.locator('td:nth-child(2)').allTextContents(),['CMPT 310 D100','CMPT 320 D100','CMPT 321 D100']);
  assert.equal(await page.locator('#courses tbody tr:visible').count(),100);
  assert.equal(await page.locator('#courses').getAttribute('data-sfu-taken-course-filter-rendered'),null);
  assert.deepEqual(requests,[['100','100','CMPT','1'],['0','-1','CMPT','1'],['200','100','CMPT','1']]);
  await page.evaluate(()=>{window.rowsBeforeFull=readCurrentRows();});
  finishFull();
  await page.waitForFunction(()=>document.querySelector('#courses').dataset.sfuTakenCourseFilterRendered==='true');
  assert.equal(await preview.count(),0);
  assert.equal(await page.locator('#courses tbody tr:visible').count(),100);
  assert.equal(await page.evaluate(()=>readCurrentRows().every((row,index)=>row===rowsBeforeFull[index])),!changed);
  assert.equal(await page.getByText('Updated instructor',{exact:true}).count(),changed?1:0);
  assert.equal(requests.length,3);

  const filter=page.getByRole('checkbox',{name:'Hide taken',exact:true});
  assert.equal(await filter.isChecked(),true);
  assert.equal(await filter.evaluate(input=>input.closest('li').previousElementSibling.querySelector('input').id),'id_xlist_0');
  assert.deepEqual(await filter.evaluate(input=>Array.from(new FormData(input.form).keys())),[]);
  const help=page.getByRole('button',{name:'About Hide taken'});
  const instructions=page.locator('#sfu-coursys-hide-taken-help');
  const importLink=page.getByRole('link',{name:'Import course history',exact:true});
  await instructions.waitFor({state:'hidden'});
  await help.press('Enter');
  await instructions.waitFor({state:'visible'});
  assert.match(await instructions.innerText(),/completed.*import your course history/i);
  await importLink.click();
  assert.deepEqual(await page.evaluate(()=>__messages.find(message=>message.type==='SFU_HELPER_OPEN_EXTENSION_PAGE')),{
   type:'SFU_HELPER_OPEN_EXTENSION_PAGE',page:'taken-courses.html'
  });
  assert.equal(await filter.isChecked(),true);
  await page.keyboard.press('Escape');
  await instructions.waitFor({state:'hidden'});
  const savedCourse=page.locator('#courses tbody tr').filter({hasText:'CMPT 120 D100'});
  await filter.uncheck();
  await savedCourse.waitFor({state:'visible'});
  assert.equal(await page.evaluate(key=>__store[key].takenCoursesHideEnabled,K+'settings'),false);
  assert.deepEqual(await page.evaluate(()=>nativeFilterEvents),[]);
  await page.evaluate(key=>chrome.storage.local.set({[key]:{...__store[key],takenCoursesHideEnabled:true}}),K+'settings');
  await savedCourse.waitFor({state:'hidden'});
  assert.equal(await filter.isChecked(),true);
  assert.deepEqual(errors,[]);
 } finally {finishFull();await page.close();}
});

test('Full content script: CourSys subject search, pin persistence, filtering and disable cleanup',async()=>{
 const seed={[K+'settings']:{helperEnabled:true,displayMode:'off',scorePillsEnabled:false,courSysScoreSortEnabled:false,courseHoverEnabled:false,courseProfessorHighlightEnabled:false,takenCoursesHideEnabled:true,takenCourses:['CMPT201'],takenCourseSemesters:[{termId:'2026-fall',courseRecords:[{course:'MBB222',grade:'A',credits:3,status:'Taken'}]}]}};
 const html='<html><body><label>Subject<select id="id_subject" name="subject"><option value="">All subjects</option><option value="MBB">Molecular Biology and Biochemistry</option><option value="CMPT">Computing Science</option><option value="MATH">Mathematics</option></select></label><table id="courses"><thead><tr><th>Course</th><th>Instructor</th></tr></thead><tbody><tr><td>CMPT 201</td><td>TBA</td></tr><tr><td>MBB 222</td><td>TBA</td></tr></tbody></table></body></html>';
 const {page,errors}=await mockPage(browser,'browse/',seed,html,'https://coursys.sfu.ca');await modules(page,['data/coursediggers-map.js','modules/course-data.js','modules/course-insights.js','content.js']);
 await page.waitForSelector('.sfu-coursys-subject-search-input');assert.equal(await page.locator('#id_subject').inputValue(),'');
 const input=page.locator('.sfu-coursys-subject-search-input');await input.fill('MATH');await page.getByRole('button',{name:'Pin MATH',exact:true}).click();await page.waitForFunction(()=>__store['course-rmp-helper-v2:subject-preferences']?.pinnedSubjects.includes('MATH'));assert.equal(await page.locator('#id_subject').inputValue(),'','pinning does not filter');
 await input.fill('MBB');await input.press('ArrowDown');await input.press('Enter');assert.equal(await page.locator('#id_subject').inputValue(),'MBB');
 assert.equal(await page.locator('tr:has-text("CMPT 201")').getAttribute('data-sfu-taken-course-hidden'),'true');
 await page.evaluate(()=>chrome.storage.local.set({'course-rmp-helper-v2:settings':{...__store['course-rmp-helper-v2:settings'],helperEnabled:false}}));await page.waitForFunction(()=>!document.querySelector('.sfu-coursys-subject-search'));assert.notEqual(await page.locator('#id_subject').evaluate(n=>getComputedStyle(n).display),'none');assert.deepEqual(errors,[]);await page.close();
});
test('Desktop settings search and mobile theme switches',async()=>{const {page,errors}=await mockPage(browser,'settings.html');await page.locator('#settings-search').fill('no-such-feature-xyz');await page.waitForFunction(()=>!document.getElementById('search-empty').hidden);await page.locator('#settings-search').fill('');await page.setViewportSize({width:390,height:844});await page.locator('[data-control="theme"] [data-value="dark"]').click();await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark');assert.deepEqual(errors,[]);await page.close();});
test('Program meter stream selection survives remount and history changes update green credits',async()=>{const html=fs.readFileSync(path.join(__dirname,'../fixtures/applied-mathematics-minor.html'),'utf8'),seed={[K+'settings']:{takenCourseSemesters:[{termId:'2026-fall',courseRecords:['MATH151','MATH152','MATH232','MATH251','MATH260','MATH322'].map(course=>({course,credits:3,grade:'A',status:'Taken'}))}]}};const {page,errors}=await mockPage(browser,'program.html',seed,html);await page.evaluate(()=>history.replaceState(null,'','/students/calendar/2026/fall/programs/applied-mathematics/minor.html'));await modules(page,baseModules);await page.evaluate(()=>SFUProgramProgress.mount());assert.equal(await page.locator('.sfu-units-headline strong').innerText(),'18 / 30 units');await page.selectOption('[aria-label="Stream"]','Biomathematics Stream');await page.evaluate(()=>SFUProgramProgress.mount());assert.equal(await page.locator('[aria-label="Stream"]').inputValue(),'Biomathematics Stream');await page.evaluate(()=>chrome.storage.local.set({'course-rmp-helper-v2:settings':{takenCourseSemesters:[]}}));await page.evaluate(()=>SFUProgramProgress.mount());assert.equal(await page.locator('.sfu-units-headline strong').innerText(),'0 / 30 units');await page.evaluate(()=>chrome.storage.local.set({'course-rmp-helper-v2:settings':{helperEnabled:false}}));await page.evaluate(()=>SFUProgramProgress.mount());assert.equal(await page.locator('#sfu-program-progress').count(),0);assert.deepEqual(errors,[]);await page.close();});
