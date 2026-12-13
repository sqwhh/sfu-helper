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
test('Planner grade picker opens on a saved grade, supports mouse, keyboard and clearing', async t => {
 const {page,errors}=await mockPage(browser,'taken-courses.html',{[K+'settings']:history});
 t.after(()=>page.close());
 page.setDefaultTimeout(4000);
 const field=page.locator('.course-record-row[data-course="MBB222"] .grade-input');
 const list=page.getByRole('listbox',{name:'Grades'});
 const saved=grade=>page.waitForFunction(grade=>__store['course-rmp-helper-v2:settings'].takenCourseSemesters
  .flatMap(s=>s.courseRecords).find(r=>r.course==='MBB222').grade===grade,grade);
 await field.click();
 await list.waitFor();
 assert.equal(await list.getByRole('option',{selected:true}).innerText(),'F');
 await list.getByRole('option',{name:'B+',exact:true}).click();
 await saved('B+');
 await list.waitFor({state:'hidden'});
 await field.click();
 await field.press('ArrowDown');
 await field.press('Enter');
 await saved('B');
 await field.click();
 await field.press('Escape');
 await list.waitFor({state:'hidden'});
 await field.click();
 await list.getByRole('option',{name:'Clear'}).click();
 await saved('');
 await field.click();
 await list.getByRole('option',{name:'A-',exact:true}).click();
 await saved('A-');
 assert.deepEqual(errors,[]);
});
test('Planner invalid grade is cleared; a valid edit saves and recomputes',async()=>{const {page,errors}=await mockPage(browser,'taken-courses.html',{[K+'settings']:history});await page.waitForSelector('.grade-input');const row=page.locator('.course-record-row[data-course="MBB222"]');await row.locator('.grade-input').fill('A+++');await row.locator('.grade-input').press('Enter');await page.waitForFunction(()=>__store['course-rmp-helper-v2:settings'].takenCourseSemesters.flatMap(s=>s.courseRecords).find(r=>r.course==='MBB222').grade==='');await page.locator('.course-record-row[data-course="MBB222"] .grade-input').fill('A-');await page.locator('.course-record-row[data-course="MBB222"] .grade-input').press('Enter');await page.waitForFunction(()=>__store['course-rmp-helper-v2:settings'].takenCourseSemesters.flatMap(s=>s.courseRecords).find(r=>r.course==='MBB222').grade==='A-');assert.deepEqual(errors,[]);await page.close();});
test('Settings actual UI exports JSON with metadata and pinned subjects',async()=>{const {page,errors}=await mockPage(browser,'settings.html',{[K+'settings']:history,[K+'subject-preferences']:{pinnedSubjects:['MBB','CMPT']}});await page.waitForSelector('#export-settings');const event=page.waitForEvent('download');await page.locator('#export-settings').click();const d=await event;const content=JSON.parse(fs.readFileSync(await d.path(),'utf8'));assert.equal(content.schemaVersion,'sfu-helper-settings-export/v1');assert.deepEqual(content.subjectPreferences.pinnedSubjects,['MBB','CMPT']);assert.deepEqual(errors,[]);await page.close();});
test('Settings actual file import preserves theme; clear cache keeps APR/preferences',async()=>{const seed={[K+'settings']:{...history,theme:'dark'},[K+'academic-requirements']:{requirements:[{title:'test'}]},[K+'program-progress-preferences']:{test:{Stream:true}},[K+'rmp:test']:{cached:true}};const {page,errors}=await mockPage(browser,'settings.html',seed);page.on('dialog',d=>d.accept());await page.waitForSelector('#import-course-data-input',{state:'attached'});await page.locator('#import-course-data-input').setInputFiles({name:'courses.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({schemaVersion:'sfu-helper-course-manager-export/v2',courseManager:{takenCourseSemesters:[{termId:'2026-fall',courseRecords:[{course:'MBB231',grade:'A',credits:3,status:'Taken'}]}]}}))});await page.waitForFunction(()=>__store['course-rmp-helper-v2:settings'].takenCourseSemesters[0]?.courseRecords?.[0]?.course==='MBB231');await page.locator('.advanced-panel > summary').click();await page.locator('#clear-cache').click();await page.waitForFunction(()=>!__store['course-rmp-helper-v2:rmp:test']);assert.equal(await page.evaluate(()=>__store['course-rmp-helper-v2:settings'].theme),'dark');assert.ok(await page.evaluate(()=>__store['course-rmp-helper-v2:academic-requirements']));assert.ok(await page.evaluate(()=>__store['course-rmp-helper-v2:program-progress-preferences']));assert.deepEqual(errors,[]);await page.close();});
test('Native actual MATH152 prerequisite sentence: alternative grades and cleanup',async()=>{const data=require('../fixtures/public-outlines.json').responses.find(x=>x.url.includes('/math/152/')).data.info.prerequisites;const linked=data.replace(/MATH (\d{3})/g,'<a href="https://www.sfu.ca/students/calendar/2026/fall/courses/math/$1.html">MATH $1</a>');const {page,errors}=await mockPage(browser,'program.html',{},`<html><body><div class="course-description">Prerequisite: ${linked}</div></body></html>`);await page.evaluate(()=>history.replaceState(null,'','/students/calendar/2026/fall/programs/test.html'));await modules(page,['modules/course-data.js','course-relations.js','modules/prerequisites.js','modules/calendar-prerequisites.js']);await page.evaluate(()=>SFUCalendarPrerequisites.refresh({takenCourseSemesters:[{termId:'2026-fall',courseRecords:[{course:'MATH151',grade:'C-',credits:3,status:'Taken'}]}]}));assert.equal(await page.locator('.sfu-native-course-eligibility').innerText(),'✓ Can take');assert.equal(await page.locator('a:has-text("MATH 151")').getAttribute('data-sfu-prerequisite-state'),'met');assert.equal(await page.locator('a:has-text("MATH 150")').getAttribute('data-sfu-prerequisite-state'),null,'unused alternative stays neutral');await page.evaluate(()=>SFUCalendarPrerequisites.refresh({},false));assert.equal(await page.locator('.sfu-native-course-eligibility').count(),0);assert.equal(await page.locator('[data-sfu-prerequisite-state]').count(),0);assert.deepEqual(errors,[]);await page.close();});

test('mySchedule retries transient failures, caches tags without displaying them, and updates reused cells', async () => {
 const cacheKey = K + 'professor-v9:avery tester';
 const savedMiss = {savedAt: Date.now(), data: {id: null, legacyId: null, professorName: 'Avery Tester', rating: null, difficulty: null}};
 const settings = {courseHoverEnabled: false, courseWarningEnabled: false, courseProfessorHighlightEnabled: false};
 const html = `<!doctype html><div id="flip_area"><div class="course_box">
  <div class="course_header"><h4 class="course_title">CMPT 225</h4></div>
  <div id="instructor" title="Instructor">Avery Tester</div>
 </div></div>`;
 const {page, errors} = await mockPage(browser, 'term.html', {[cacheKey]: savedMiss, [K + 'settings']: settings}, html, 'https://myschedule.erp.sfu.ca');
 await page.evaluate(({cacheKey, savedMiss}) => {
  localStorage.setItem(cacheKey, JSON.stringify(savedMiss));
  const sendMessage = chrome.runtime.sendMessage;
  window.rmpAvailable = false;
  window.ratingRequests = 0;
  window.queriedTags = false;
  chrome.runtime.sendMessage = (message, callback) => {
   if (!['SFU_PUBLIC_GET', 'SFU_RMP_GRAPHQL'].includes(message.type)) return sendMessage(message, callback);
   ratingRequests += 1;
   let response = {status: 503, responseText: '{}'};
   if (rmpAvailable && message.type === 'SFU_RMP_GRAPHQL' && message.operation === 'BatchNewSearchTeachersQuery') {
    const { variables } = message;
    const { query } = JSON.parse(SFUApiOperations.graphqlOperation(message.operation, variables).body);
    queriedTags = /teacherRatingTags\s*\{\s*tagName\s+tagCount\s*\}/.test(query);
    const [firstName, lastName] = variables.text0.split(' ');
    const legacyId = firstName === 'Avery' ? 101 : 102;
    const teacherRatingTags = legacyId === 101 ? [
     {tagName: 'Group projects', tagCount: 1},
     null,
     {tagName: 'Clear grading', tagCount: 13},
     {tagName: 'Helpful feedback', tagCount: 21},
     {tagName: 'Accessible', tagCount: 6}
    ] : [];
    const node = {id: `test-${legacyId}`, legacyId, firstName, lastName, avgRating: 4.5, avgDifficulty: 2.5, numRatings: 23, teacherRatingTags};
    response = {status: 200, responseText: JSON.stringify({data: {newSearch: {teacher0: {edges: [{node}]}}}})};
    if (legacyId === 101) {
     return new Promise(resolve => { window.releaseRmp = () => { callback?.(response); resolve(response); }; });
    }
   }
   callback?.(response);
   return Promise.resolve(response);
  };
 }, {cacheKey, savedMiss});
 await page.addStyleTag({path: path.join(ROOT, 'ui/skeleton.css')});
 await page.addStyleTag({path: path.join(ROOT, 'course-insights.css')});
 await modules(page, ['ui/skeleton.js', 'modules/course-data.js', 'modules/course-insights.js', 'content.js']);
 const badge = page.locator('#instructor .sfu-rmp-rating-badge');
 await page.locator('#instructor .sfu-rmp-rating-badge.missing').waitFor({timeout: 7000});
 assert.ok(await page.evaluate(() => ratingRequests > 0), 'an old missing result must allow a new lookup');
 assert.deepEqual(await page.evaluate(key => __store[key], cacheKey), savedMiss, 'failed lookups must not replace the saved result');

 await page.evaluate(() => {
  rmpAvailable = true;
  const results = document.getElementById('flip_area');
  results.innerHTML = `<div class="course_box"><h4 class="course_title">CMPT 225</h4>
   <div id="instructor" title="Instructor">Avery Tester</div></div>`;
 });
 const skeleton = page.locator('#instructor .sfu-rmp-rating-badge[data-sfu-rmp-skeleton]');
 await skeleton.waitFor();
 const loadingBox = await skeleton.boundingBox();
 assert.equal(await page.locator('#instructor .sfu-rmp-top-tags .sfu-rmp-skeleton-shape').count(), 0);
 assert.equal(await skeleton.getAttribute('aria-busy'), 'true');
 const shimmer = () => skeleton.evaluate(element => getComputedStyle(element, '::after').animationName);
 assert.equal(await shimmer(), 'sfu-rmp-shimmer');
 await page.emulateMedia({reducedMotion: 'reduce'});
 assert.equal(await shimmer(), 'none');
 const skeletonFill = () => skeleton.evaluate(element => getComputedStyle(element, '::after').backgroundColor);
 const lightFill = await skeletonFill();
 await page.evaluate(() => { document.documentElement.dataset.sfuHelperDarkReader = 'on'; });
 assert.notEqual(await skeletonFill(), lightFill);
 await page.waitForFunction(() => typeof releaseRmp === 'function');
 await page.emulateMedia({reducedMotion: 'no-preference'});
 await badge.evaluate(element => element.addEventListener('animationstart', event => {
   if (event.animationName === 'sfu-content-in') window.badgeRevealed = true;
 }));
 await page.evaluate(() => releaseRmp());
 await page.waitForFunction(() => window.badgeRevealed, null, {timeout: 3000});
 await page.waitForFunction(() => document.querySelector('#instructor .sfu-rmp-rating-badge')?.textContent === '★4.5 D2.5');
 assert.match(await badge.getAttribute('href'), /\/professor\/101$/);
 assert.equal(await badge.getAttribute('aria-busy'), null);
 assert.equal((await badge.boundingBox()).width, loadingBox.width);
 const tags = page.locator('#instructor .sfu-rmp-top-tag');
 assert.equal(await tags.count(), 0);
 assert.equal(await page.evaluate(() => queriedTags), true);
 assert.deepEqual(await page.evaluate(key => __store[key]?.data.topTags.map(tag => tag.tagCount), cacheKey), [21, 13, 6]);

 const originalRequests = await page.evaluate(() => {
  window.skeletonAppeared = false;
  new MutationObserver(records => {
   if (records.some(record => record.attributeName === 'data-sfu-rmp-skeleton')) skeletonAppeared = true;
  }).observe(document.querySelector('#flip_area'), {attributes: true, subtree: true});
  document.querySelector('#instructor').outerHTML = '<div id="instructor" title="Instructor">Avery Tester</div>';
  return ratingRequests;
 });
 await page.locator('#instructor .sfu-rmp-rating-badge[href$="/101"]').waitFor();
 assert.equal(await page.evaluate(() => ratingRequests), originalRequests);
 assert.equal(await page.evaluate(() => skeletonAppeared), false);

 await page.locator('#instructor').evaluate(cell => { cell.textContent = 'Morgan Example'; });
 await page.waitForFunction(() => document.querySelector('#instructor .sfu-rmp-rating-badge')?.pathname === '/professor/102');
 assert.equal(await page.locator('#instructor .sfu-rmp-score-pill').count(), 1);
 assert.equal(await tags.count(), 0);
 assert.deepEqual(errors, []);
 await page.close();
});

test('Confirmed RMP misses are reused from local and shared storage until six hours after lookup', async () => {
 const name = 'Absent Instructor';
 const cacheKey = K + 'professor-v9:absent instructor';
 const settings = {courseHoverEnabled: false, courseWarningEnabled: false, courseProfessorHighlightEnabled: false};
 const html = `<!doctype html><div id="flip_area"><div class="course_box">
  <h4 class="course_title">CMPT 225</h4><div id="instructor" title="Instructor">${name}</div>
 </div></div>`;
 const {page, errors} = await mockPage(browser, 'term.html', {[K + 'settings']: settings}, html, 'https://myschedule.erp.sfu.ca');
 await page.evaluate(() => {
  const sendMessage = chrome.runtime.sendMessage;
  window.searchRequests = 0;
  chrome.runtime.sendMessage = (message, callback) => {
   if (!['SFU_PUBLIC_GET', 'SFU_RMP_GRAPHQL'].includes(message.type)) return sendMessage(message, callback);
   let response = {status: 200, responseText: '<html><body></body></html>'};
   if (message.type === 'SFU_RMP_GRAPHQL') {
    const data = message.operation === 'BatchNewSearchTeachersQuery'
     ? {newSearch: {teacher0: {edges: []}}}
     : {autocomplete: {teachers: {edges: []}}};
    searchRequests += 1;
    response = {status: 200, responseText: JSON.stringify({data})};
   }
   callback?.(response);
   return Promise.resolve(response);
  };
 });
 await modules(page, ['modules/course-data.js', 'modules/course-insights.js', 'content.js']);
 const missing = page.locator('#instructor .sfu-rmp-rating-badge.missing');
 await missing.waitFor();
 const saved = await page.evaluate(key => __store[key], cacheKey);
 assert.deepEqual(saved.data, {confirmedMissing: true});
 const originalRequests = await page.evaluate(() => searchRequests);
 const reopen = async () => {
  await page.locator('#instructor').evaluate((cell, instructor) => {
   const replacement = document.createElement('div');
   replacement.id = cell.id;
   replacement.title = cell.title;
   replacement.textContent = instructor;
   cell.replaceWith(replacement);
  }, name);
  await missing.waitFor();
 };
 await reopen();
 await page.evaluate(key => localStorage.removeItem(key), cacheKey);
 await page.clock.setFixedTime(saved.savedAt + 5 * 60 * 60 * 1000);
 await reopen();
 assert.equal(await page.evaluate(() => searchRequests), originalRequests);
 await page.clock.setFixedTime(saved.savedAt + 6 * 60 * 60 * 1000 + 1);
 await reopen();
 assert.ok(await page.evaluate(() => searchRequests) > originalRequests);
 assert.ok(await page.evaluate(key => __store[key].savedAt, cacheKey) > saved.savedAt);
 assert.deepEqual(errors, []);
 await page.close();
});

test('An unresponsive RMP lookup clears the skeleton and keeps the search link', async t => {
 const settings = {courseHoverEnabled: false, courseWarningEnabled: false, courseProfessorHighlightEnabled: false};
 const html = `<!doctype html><div id="flip_area"><div class="course_box">
  <h4 class="course_title">CMPT 225</h4><div id="instructor" title="Instructor">Slow Instructor</div>
 </div></div>`;
 const {page, errors} = await mockPage(browser, 'term.html', {[K + 'settings']: settings}, html, 'https://myschedule.erp.sfu.ca');
 t.after(() => page.close());
 await page.clock.install();
 await page.evaluate(() => {
  const sendMessage = chrome.runtime.sendMessage;
  chrome.runtime.sendMessage = (message, callback) => ['SFU_PUBLIC_GET', 'SFU_RMP_GRAPHQL'].includes(message.type)
   ? new Promise(() => {})
   : sendMessage(message, callback);
 });
 await modules(page, ['modules/course-data.js', 'modules/course-insights.js', 'content.js']);
 const badge = page.locator('#instructor .sfu-rmp-rating-badge');
 await page.locator('#instructor .sfu-rmp-rating-badge[data-sfu-rmp-skeleton]').waitFor();
 await page.clock.fastForward(35001);
 await page.locator('#instructor .sfu-rmp-rating-badge.missing').waitFor();
 assert.match(await badge.getAttribute('href'), /\/search\/professors\//);
 assert.equal(await badge.getAttribute('aria-busy'), null);
 assert.equal(await badge.getAttribute('data-sfu-rmp-skeleton'), null);
 assert.equal(await page.evaluate(key => __store[key], K + 'professor-v9:slow instructor'), undefined);
 assert.deepEqual(errors, []);
});

test('Course R shows tags for assigned instructors inside and outside the historical ranking', async t => {
 const cached = data => ({savedAt: Date.now(), data});
 const instructor = {name: 'Avery Tester', profileUrl: 'https://www.ratemyprofessors.com/professor/98765', score: 90, rating: 4.8, difficulty: 2, count: 20, offerings: 5, dataLabel: 'overall',
  topTags: [{tagName: 'Clear grading', tagCount: 12}]};
 const seed = {
  [K + 'course-professor-rankings-v19-instructor-forecast:CMPT379:overall']: cached({
   professors: [instructor], fullData: true, rankingScope: 'overall'
  }),
  [K + 'professor-v9:avery tester']: cached({...instructor, id: 'a', professorName: instructor.name, numRatings: 20}),
  [K + 'professor-v9:morgan example']: cached({id: 'b', professorName: 'Morgan Example', rating: 4, difficulty: 3,
   numRatings: 10, topTags: [{tagName: 'Helpful feedback', tagCount: 8}]})
 };
 const html = `<!doctype html><div id="flip_area"><div class="course_box"><h4 class="course_title">CMPT 379</h4>
  <div title="Instructor">Avery Tester; Morgan Example</div></div></div>`;
 const {page, errors} = await mockPage(browser, 'term.html', seed, html, 'https://myschedule.erp.sfu.ca');
 t.after(() => page.close());
 await page.evaluate(key => {
  const get = chrome.storage.local.get;
  const pending = Promise.withResolvers();
  const send = chrome.runtime.sendMessage;
  chrome.runtime.sendMessage = (message, callback) => {
   if (message.operation === 'BatchTeacherHistoryQuery') {
    const first = !message.variables.after0;
    const reviews = first ? [
     ['2025-09-01 00:00:00 +0000 UTC', 'CMPT379', 5, 'Great <examples>'],
     ['2025-09-25', 'MACM101', 3, 'Fast lectures&#10084;&#65039;yet clear &amp; helpful&amp;#10084;&amp;#65039;']
    ] : [['2025-04-30', 'CMPT 379', 3], [null, 'MACM101', 1]];
    const edges = reviews.map(([date, course, helpfulRating, comment]) => ({node:{date, class:course, helpfulRating, comment}}));
    const pageInfo = {hasNextPage:first, endCursor:first ? 'more' : null};
    return Promise.resolve({status:200, responseText:JSON.stringify({data:{teacher0:{ratings:{edges, pageInfo}}}})});
   }
   if (message.type === 'SFU_REVIEW_INSIGHTS' && message.professorId === '98765') {
    return Promise.resolve({professorId: '98765',
     courses: {'CMPT 379': {status: 'limited_evidence', analyzedReviewCount: 3, summary: 'Course feedback', characteristics: {feedbackQuality: {mentions: 0, displayScore: null}}}},
     overall: {status: 'available', analyzedReviewCount: 20, summary: 'Overall feedback',
      strengths: [{label: 'Useful examples', supportingReviews: 9}],
      mixedOpinions: [{label: 'clarity', aspect: 'clarity', positive: 4, mixed: 1, negative: 5}],
      characteristics: {clarity: {mentions: 10, displayScore: 40}, examDifficulty: {mentions: 8, displayScore: 75},
       examples: {mentions: 2, displayScore: null, score: 100}}}
    });
   }
   if (message.url !== 'https://www.ratemyprofessors.com/professor/98765') return send(message, callback);
   const meters = ['awful','ok','good','great','awesome'].map((key, i) =>
    `<meter id="rating-${key}" value="${[0, 1, 2, 3, 14][i]}"></meter>`);
   const result = {status: 200, responseText: meters.join('')};
   callback?.(result);
   return Promise.resolve(result);
  };
  window.releaseProfile = pending.resolve;
  chrome.storage.local.get = (keys, callback) => keys === key
   ? pending.promise.then(() => get(keys, callback))
   : get(keys, callback);
 }, K + 'professor-v9:morgan example');
 await page.addStyleTag({path: path.join(ROOT, 'ui/skeleton.css')});
 await page.addStyleTag({path: path.join(ROOT, 'course-insights.css')});
 await modules(page, ['modules/course-data.js', 'modules/course-insights.js', 'modules/review-insights.js', 'modules/prerequisites.js', 'ui/snapshot-frame.js', 'content.js']);
 await page.locator('.sfu-course-r-pill').click();
 const current = page.locator('[data-course-card-section="current"] .sfu-course-hover-prof-row');
 const loading = page.locator('[data-course-card-section="current"] [data-sfu-rmp-skeleton]');
 await loading.waitFor({timeout: 5000});
 assert.equal(await loading.locator('.sfu-course-hover-prof-name').textContent(), 'Morgan Example');
 assert.equal(await loading.locator('.sfu-rmp-skeleton-shape').count(), 6);
 assert.equal(await current.first().locator('.sfu-rmp-top-tag').textContent(), 'Clear grading');
 const instructorCard = current.first();
 assert.equal(await instructorCard.getAttribute('href'), instructor.profileUrl);
 const scoreGroup = instructorCard.locator('.sfu-current-instructor-score');
 assert.equal(await scoreGroup.getByText('Overall RMP', {exact: true}).count(), 1);
 const scoreFits = () => scoreGroup.evaluate(group => {
  const title = group.parentElement;
  const badge = group.firstElementChild.getBoundingClientRect();
  const score = group.lastElementChild.getBoundingClientRect();
  return title.scrollWidth <= title.clientWidth && badge.right < score.left &&
   Math.abs(badge.top + badge.height / 2 - score.top - score.height / 2) < 1 &&
   Math.abs(title.getBoundingClientRect().right - score.right) < 1;
 });
 assert.ok(await scoreFits());
 const metrics = instructorCard.locator('.sfu-current-instructor-metric');
 assert.deepEqual(await metrics.evaluateAll(items => items.map(item =>
  [...item.children].map(child => child.textContent))), [
  ['Rating', '4.8/5'], ['Difficulty', '2.0/5'], ['Reviews', '20'], ['Times taught', '5'],
 ]);
 await page.setViewportSize({width: 320, height: 900});
 assert.ok(await scoreFits());
 assert.equal(await metrics.first().evaluate(node =>
  getComputedStyle(node.parentElement).gridTemplateColumns.split(' ').length), 2);
 const panel = page.locator('.sfu-review-insights');
 await panel.waitFor({timeout: 3000});
 const summary = panel.locator('.sfu-review-summary');
 const showSummary = enabled => page.evaluate(({key,enabled}) =>
  chrome.storage.local.set({[key]: {courseAiSummaryEnabled:enabled}}), {key:K+'settings',enabled});
 assert.doesNotMatch(await panel.innerText(), /AI Summary|Course feedback|reviews analyzed/);
 assert.equal(await panel.locator('.sfu-review-trends').isVisible(), true);
 await showSummary(true);
 await summary.waitFor({timeout:3000});
 assert.match(await panel.innerText(), /Course feedback/);
 assert.match(await panel.innerText(), /Limited Evidence/);
 assert.equal(await panel.locator('.sfu-review-chart').count(), 0);
 await panel.getByText('All Courses', {exact:true}).click({timeout: 3000});
 assert.match(await panel.innerText(), /Overall feedback/);
 assert.doesNotMatch(await panel.innerText(), /Course feedback/);
 await panel.getByText('Mixed Opinions').click();
 await panel.getByText('Teaching Characteristics').click();
 assert.deepEqual(await panel.locator('.sfu-review-legend span').allTextContents(), ['4 positive', '1 mixed', '5 negative']);
 for (const theme of ['dark', 'light']) {
  await page.locator('#sfu-course-hover-card').evaluate((node, theme) => node.dataset.theme = theme, theme);
  assert.ok(await panel.evaluate(node => node.scrollWidth <= node.clientWidth));
  assert.equal(await panel.locator('svg').count(), 5);
 }
 await page.evaluate(() => {
  const serialize = XMLSerializer.prototype.serializeToString;
  XMLSerializer.prototype.serializeToString = function (clone) {
   const line = clone.querySelector('.sfu-review-strengths .sfu-review-line');
   window.reviewSnapshot = {
    icon: clone.querySelector('img')?.src.startsWith('data:image/png;base64,'),
    rows: [...line.children].map(child => child.style.gridRowStart)
   };
   return serialize.call(this, clone);
  };
  Object.defineProperty(navigator, 'clipboard', {value: {async write([item]) {
   const bitmap = await createImageBitmap(await item.getType('image/png'));
   bitmap.close();
   window.reviewCopied = true;
  }}});
 });
 await page.getByRole('button', {name: 'Copy Section instructor as image'}).click({timeout: 3000});
 await page.waitForFunction(() => window.reviewCopied, null, {timeout: 5000});
 assert.deepEqual(await page.evaluate(() => window.reviewSnapshot), {icon: true, rows: ['1', '2']});
 assert.doesNotMatch(await panel.innerText(), /Insufficient data|Practical Examples/);
 assert.equal(await panel.locator('.sfu-review-intensity').evaluate(node => node.style.width), '75%');
 assert.ok(await panel.evaluate(node => node.scrollWidth <= node.clientWidth));
 await panel.getByText('Current Course').click();
 assert.match(await panel.innerText(), /Course feedback/);
 await page.setViewportSize({width: 1366, height: 900});
 const breakdown = page.locator('.sfu-instructor-ratings').first();
 assert.ok(await instructorCard.evaluate(node =>
  !node.classList.contains('current-instructor') &&
  node.parentElement.querySelector('.sfu-instructor-ratings') &&
  getComputedStyle(node).borderTopWidth === '0px'));
 const chart = breakdown.getByRole('list', {name: 'Overall Rate My Professors ratings'});
 await chart.waitFor({timeout: 4000});
 assert.equal(await breakdown.locator('summary').count(), 0);
 assert.deepEqual(await chart.locator('.sfu-cd-grade-label').allTextContents(), ['1','2','3','4','5']);
 assert.deepEqual(await chart.locator('.sfu-cd-grade-percent').allTextContents(), ['0','1','2','3','14']);
 assert.match(await breakdown.innerText(), /20 ratings/);
 const bars = await chart.locator('.sfu-cd-grade-track > span').evaluateAll(nodes =>
  nodes.map(node => ({bottom: node.getBoundingClientRect().bottom, height: node.offsetHeight})));
 assert.ok(bars.every(bar => bar.bottom === bars[0].bottom));
 assert.ok(bars[4].height > bars[3].height && bars[3].height > bars[0].height);
 const history = page.locator('.sfu-professor-history').first();
 assert.equal(await history.locator('summary').count(),0);
 const feedback = page.locator('.sfu-instructor-feedback').first();
 const reviews = feedback.getByRole('region',{name:'Reviews',exact:true});
 await reviews.waitFor({timeout:3000});
 const trend = history.getByRole('group',{name:'Professor ratings by semester'});
 await trend.waitFor({timeout:5000});
 const selected = history.locator('.sfu-teaching-score-detail');
 assert.match(await selected.innerText(), /4.0\/5 · 2 reviews · \+1.0 vs Spring 2025/);
 assert.equal(await selected.getByRole('listitem').count(), 0);
 const comments = reviews.getByRole('list',{name:'Fall 2025 reviews'}).getByRole('listitem');
 assert.equal(await reviews.getByRole('listitem').count(), 3);
 assert.deepEqual(await comments.locator('p').allTextContents(), ['Fast lectures ❤️ yet clear & helpful ❤️', 'Great <examples>']);
 assert.deepEqual(await comments.first().locator('.sfu-review-meta > *').allTextContents(), ['MACM 101','3/5','Sep 25, 2025']);
 assert.equal(await comments.first().locator('time').getAttribute('datetime'), '2025-09-25');
 assert.equal(await comments.locator('p *').count(), 0);
 assert.match(await feedback.innerText(), /Partial history/);
 const reviewScroll = reviews.locator('.sfu-reviews-scroll');
 await reviewScroll.evaluate(node => { node.style.maxHeight = '120px'; });
 assert.equal(await reviewScroll.evaluate(node => node.scrollTop), 0);
 await trend.getByRole('button',{name:/Spring 2025/}).click();
 assert.match(await selected.innerText(), /3.0\/5 · 1 review/);
 assert.deepEqual(await reviews.locator('[data-selected] p').allTextContents(), ['No written comment.']);
 assert.equal(await comments.count(), 2);
 assert.ok(await reviewScroll.evaluate(node => {
  const bounds = node.getBoundingClientRect();
  const target = node.querySelector('[data-selected] p').getBoundingClientRect();
  return node.scrollTop > 0 && target.top >= bounds.top && target.bottom <= bounds.bottom + 1;
 }));
 const courseFilter = feedback.getByRole('combobox',{name:'Filter reviews by subject or course'});
 assert.deepEqual(await courseFilter.locator('option').allTextContents(), ['All courses','CMPT','MACM','CMPT 379','MACM 101']);
 await courseFilter.selectOption('MACM');
 assert.deepEqual(await reviews.locator('li p').allTextContents(), ['Fast lectures ❤️ yet clear & helpful ❤️']);
 assert.equal(await trend.getByRole('button').count(), 1);
 await courseFilter.selectOption('MACM101');
 assert.equal(await reviews.getByRole('listitem').count(), 1);
 await feedback.getByRole('button',{name:'CMPT 379'}).click();
 assert.equal(await courseFilter.inputValue(), 'CMPT379');
 assert.deepEqual(await comments.locator('p').allTextContents(), ['Great <examples>']);
 assert.match(await selected.innerText(), /5.0\/5 · 1 review · \+2.0 vs Spring 2025/);
 assert.doesNotMatch(await feedback.innerText(), /Partial history/);
 await chart.getByRole('button',{name:'Show reviews rated 3 out of 5'}).click();
 assert.equal(await reviews.getByRole('listitem').count(), 1);
 assert.equal(await courseFilter.inputValue(), 'CMPT379');
 await courseFilter.selectOption('');
 assert.equal(await reviews.getByRole('listitem').count(), 3);
 await trend.getByRole('button',{name:/Fall 2025/}).click();
 assert.equal(await reviews.getByRole('listitem').count(), 3);
 assert.equal(await reviews.locator('[data-selected] li').count(), 2);
 const sortReviews = reviews.getByRole('combobox', {name:'Sort reviews'});
 await sortReviews.selectOption('course');
 await courseFilter.selectOption('CMPT');
 assert.equal(await reviews.getByRole('listitem').count(), 2);
 await courseFilter.selectOption('');
 assert.deepEqual(await reviews.locator('[data-review-course] > strong').allTextContents(), ['CMPT 379','MACM 101']);
 assert.deepEqual(await reviews.locator('[data-review-course="CMPT379"] time').allTextContents(), ['Sep 1, 2025','Apr 30, 2025']);
 await trend.getByRole('button',{name:/Spring 2025/}).click();
 assert.deepEqual(await reviews.locator('li p').allTextContents(), ['No written comment.']);
 await reviews.getByRole('button',{name:'Clear filter'}).click();
 assert.equal(await reviews.getByRole('listitem').count(), 3);
 await chart.getByRole('button',{name:'Show reviews rated 3 out of 5'}).click();
 assert.equal(await reviews.getByRole('listitem').count(), 2);
 await sortReviews.selectOption('semester');
 assert.equal(await reviews.getByRole('listitem').count(), 2);
 await reviews.getByRole('button',{name:'Clear filter'}).click();
 await page.setViewportSize({width:320,height:900});
 assert.ok(await history.evaluate(node => node.scrollWidth <= node.clientWidth));
 assert.ok(await feedback.evaluate(node => node.scrollWidth <= node.clientWidth));
 await page.setViewportSize({width:1366,height:900});
 await showSummary(false);
 await summary.waitFor({state:'hidden',timeout:3000});
 assert.equal(await panel.isVisible(), true);
 const customize = page.getByRole('button', {name:'Customize course card'});
 await customize.click();
 const options = page.getByRole('group', {name:'Instructor details'});
 const switches = page.locator('[data-layout-section="current"] input');
 const checkAlignment = async () => {
  const boxes = await switches.evaluateAll(inputs => inputs.map(input => {
   const {x,width,height} = input.getBoundingClientRect();
   return [x,width,height];
  }));
  assert.deepEqual(boxes, Array(4).fill([boxes[0][0],30,18]));
 };
 await checkAlignment();
 const reviewsToggle = options.getByRole('checkbox',{name:'Reviews',exact:true});
 await reviewsToggle.uncheck();
 assert.equal(await reviews.isVisible(), false);
 assert.equal(await history.isVisible(), true);
 assert.equal(await chart.getByRole('button').count(), 0);
 assert.ok(await trend.getByRole('button',{name:/Spring 2025/}).evaluate(button => {
  const card = button.closest('#sfu-course-hover-card');
  const before = card.scrollTop;
  button.click();
  return card.scrollTop === before;
 }));
 assert.equal(await reviews.isVisible(), false);
 await reviewsToggle.check();
 for (const [name,part] of [['Rating breakdown',breakdown],['Professor History',history]]) {
  await options.getByRole('checkbox',{name}).uncheck();
  assert.equal(await part.isVisible(), false);
  assert.equal(await instructorCard.isVisible(), true);
 }
 await checkAlignment();
 assert.equal(await reviews.isVisible(), true);
 await feedback.getByRole('button',{name:'CMPT 379'}).click();
 assert.equal(await reviews.getByRole('listitem').count(), 2);
 await page.getByRole('region',{name:'Customize course card'}).getByRole('button',{name:'Save',exact:true}).click();
 await page.evaluate(() => releaseProfile());
 await current.nth(1).locator('.sfu-rmp-top-tag').waitFor({timeout: 5000});
 assert.equal(await loading.count(), 0);
 assert.deepEqual(await current.locator('.sfu-rmp-top-tag').allTextContents(), ['Clear grading', 'Helpful feedback']);
 assert.equal(await page.locator('.sfu-current-instructor-panel :is(.sfu-instructor-ratings,.sfu-professor-history):visible').count(), 0);
 await customize.click();
 assert.equal(await options.getByRole('checkbox',{checked:false}).count(), 2);
 assert.equal(await options.getByRole('checkbox',{name:'AI Summary'}).count(), 0);
 assert.equal(await panel.first().isVisible(), true);
 assert.equal(await history.isVisible(), false);
 await customize.click();
 assert.equal(await summary.first().isVisible(), false);
 assert.equal(await current.locator('.sfu-course-hover-rank-badge').count(), 0);
 assert.equal(await page.getByText('Who might teach this section?', {exact: true}).count(), 0);
 assert.equal(await page.locator('.sfu-course-hover-sections .sfu-course-hover-prof-row').count(), 1);
 assert.deepEqual(errors, []);
});

test('Course R plots instructor scores and filters seat capacity by CourSys campus', async t => {
 const cached = data => ({savedAt: Date.now(), data});
 const seed = {
  [K + 'settings']: {courseWarningEnabled: false, courseProfessorHighlightEnabled: false},
  [K + 'professor-v9:avery tester']: cached({id: 'a', professorName: 'Avery Tester', rating: 4.8, difficulty: 2, numRatings: 20}),
  [K + 'professor-v9:morgan example']: cached({id: 'b', professorName: 'Morgan Example', rating: 3.6, difficulty: 4, numRatings: 4})
 };
 const html = `<!doctype html><table id="courses">
  <thead><tr><th>Semester</th><th>Course</th><th>Title</th><th>Enrollment</th><th>Instructor(s)</th><th>Campus</th></tr></thead>
  <tbody><tr><td>Spring 2019</td><td><a href="/browse/info/2019sp-cmpt-379-d100">CMPT 379 D100</a></td>
  <td>Course</td><td></td><td>Morgan Example</td><td>Burnaby</td></tr></tbody></table>`;
 const {page, errors} = await mockPage(browser, 'browse/', seed, html, 'https://coursys.sfu.ca');
 t.after(() => page.close());
 const nextSpring = `Spring ${new Date().getFullYear() + 1}`;
 await page.evaluate(nextSpring => {
  const rows = [
   ['Fall 2021', 'CMPT 379 D100', '80/100 (+20)', 'Avery Tester', 'Burnaby'],
   ['Fall 2021', 'CMPT 379 D100', '81/100 (+15)', 'Avery Tester', 'Burnaby'],
   ['Fall 2021', 'CMPT 379 D200', '<strong>110/120</strong>', 'Avery Tester', 'Burnaby'],
   ['Fall 2021', 'CMPT 379 D300', '30/60', 'Morgan Example', 'Surrey'],
   ['Fall 2021', 'CMPT 379 D400', '—', 'Morgan Example', 'Surrey'],
   ['Spring 2019', 'CMPT 379 D100', '70/80', 'Morgan Example', 'Burnaby'],
   ['Spring 2019', 'CMPT 379 D500', '20/40', 'TBA', 'Vancouver'],
   [nextSpring, 'CMPT 379 D500', '40/40 (+3)', 'TBA', 'Vancouver'],
   [nextSpring, 'CMPT 379 D500', '40/40 (+3)', 'TBA', 'Vancouver'],
   [nextSpring, 'CMPT 379 D100', '<strong>100/100</strong> (+7)', 'TBA', 'Surrey']
  ].map(([term, course, enrollment, instructor, campus]) => [term, course, 'Course', enrollment, instructor, campus]);
  const send = chrome.runtime.sendMessage;
  chrome.runtime.sendMessage = (message, callback) => {
   const url = message.url && new URL(message.url);
   if (url?.hostname !== 'coursys.sfu.ca' || url.searchParams.get('number[]') !== '379') return send(message, callback);
   const result = {status: 200, responseText: JSON.stringify({data: rows, recordsFiltered: rows.length})};
   callback?.(result);
   return Promise.resolve(result);
  };
 }, nextSpring);
 await page.addStyleTag({path: path.join(ROOT, 'course-insights.css')});
 await modules(page, ['modules/course-data.js', 'modules/course-insights.js', 'modules/prerequisites.js', 'ui/snapshot-frame.js', 'content.js']);
 await page.locator('.sfu-course-r-pill').click();
 const capacity = page.locator('[data-course-card-section="capacity"]')
  .getByRole('region', {name: 'Seat capacity by semester'});
 const seats = capacity.getByRole('group', {name: 'Seat capacity by CourSys semester'});
 await seats.waitFor();
 const next = page.locator('a.sfu-course-next-offered');
 assert.equal(await next.locator('.sfu-course-waitlist').innerText({timeout: 3000}), '10 waitlisted');
 assert.equal(await next.locator('.sfu-course-waitlist svg').isVisible(), true);
 assert.match(await next.getAttribute('aria-label'), /10 waitlisted/);
 const campus = name => capacity.getByRole('checkbox', {name, exact: true});
 const chooseCampuses = capacity.getByRole('button', {name: /^Choose campuses/});
 assert.equal(await campus('Burnaby').count(), 0);
 assert.equal(await seats.getByRole('button', {name: 'Spring 2019 · 80 seats', pressed: true}).count(), 1);
 await seats.getByRole('button', {name: 'Fall 2021 · 220 seats'}).press('Enter');
 const selectedSeat = seats.locator('.sfu-teaching-score-term[aria-pressed="true"]');
 assert.ok(await selectedSeat.evaluate(button => {
  const context = document.createElement('canvas').getContext('2d');
  context.fillStyle = getComputedStyle(button).backgroundColor;
  context.fillRect(0, 0, 1, 1);
  const alpha = context.getImageData(0, 0, 1, 1).data[3];
  return alpha > 0 && alpha < 100 && getComputedStyle(button.querySelector('.sfu-teaching-score-dot')).boxShadow !== 'none';
 }), 'Selected term keeps the chart line visible and marks the selected point');
 const capacityDetail = capacity.locator('.sfu-teaching-score-detail');
 assert.match(await capacityDetail.innerText(), /220 seats · 2 sections/);
 const sectionCards = capacityDetail.getByRole('listitem');
 assert.deepEqual(await sectionCards.locator('.sfu-course-hover-prof-name').allTextContents(), ['CMPT 379 D100', 'CMPT 379 D200']);
 assert.deepEqual(await sectionCards.locator('.sfu-course-hover-score').allTextContents(), ['100', '120']);
 await chooseCampuses.click();
 const menu = capacity.getByRole('group', {name: 'Campuses for seat capacity'});
 const bounds = await menu.boundingBox();
 const rows = await menu.locator('label').evaluateAll(labels => labels.map(label => {
  const row = label.getBoundingClientRect();
  const box = label.querySelector('input').getBoundingClientRect();
  return {x: box.x, top: row.top, bottom: row.bottom, centerOffset: box.y + box.height / 2 - row.y - row.height / 2};
 }));
 assert.ok(rows.every(row => row.x === rows[0].x && Math.abs(row.centerOffset) < 1));
 assert.ok(rows[0].top - bounds.y <= 4 && bounds.y + bounds.height - rows.at(-1).bottom <= 4);
 assert.equal(await campus('Burnaby').isChecked(), true);
 await campus('All campuses').check();
 assert.equal(await seats.locator('svg path').count(), 2);
 assert.deepEqual(await chooseCampuses.locator('span').allTextContents(), ['All campuses', 'Burnaby']);
 assert.equal(await sectionCards.count(), 4);
 assert.equal(await capacityDetail.getByRole('list').count(), 1);
 assert.equal(await seats.getByRole('button', {name: 'Fall 2021 · All campuses: 280 seats, Burnaby: 220 seats', pressed: true}).count(), 1);
 await campus('Vancouver').check();
 const vancouverPath = await seats.locator('svg path').last().getAttribute('d');
 assert.deepEqual(vancouverPath.match(/[MC]/g), ['M', 'M']);
 await campus('Vancouver').uncheck();
 await campus('Burnaby').uncheck();
 assert.equal(await seats.getByRole('button', {name: 'Fall 2021 · 280 seats', pressed: true}).count(), 1);
 assert.equal(await sectionCards.count(), 4);
 await campus('Surrey').check();
 await campus('All campuses').uncheck();
 assert.equal(await seats.getByRole('button', {name: 'Spring 2019 · 80 seats'}).count(), 0);
 assert.equal(await seats.getByRole('button', {name: 'Fall 2021 · 60 seats', pressed: true}).count(), 1);
 assert.match(await capacityDetail.innerText(), /60 seats · 1 of 2 sections with capacity/);
 assert.deepEqual(await sectionCards.locator('.sfu-course-hover-prof-meta').allTextContents(), ['Surrey · Seat capacity', 'Surrey · Capacity unavailable']);
 await campus('All campuses').press('Escape');
 assert.equal(await campus('All campuses').count(), 0);
 await seats.getByRole('button', {name: `${nextSpring} · Scheduled · 100 seats`}).click();
 assert.match(await capacityDetail.innerText(), /100 seats · 1 section/);
 const section = page.getByRole('region', {name: 'Instructor scores by semester'});
 const chart = section.getByRole('group', {name: 'Instructor scores by CourSys semester'});
 await chart.waitFor();
 assert.deepEqual(await chart.getByRole('button').evaluateAll(buttons => buttons.map(button => [
  button.getAttribute('aria-label'), button.style.gridColumn, button.querySelectorAll('.sfu-teaching-score-dot').length
 ])), [['Spring 2019 · 60/100', '1', 1], ['Fall 2021 · 92/100, 60/100', '2', 2],
  [`${nextSpring} · Scheduled · No score`, '3', 0]]);
 assert.equal(await section.getByRole('button', {name: 'Fit all', pressed: true}).count(), 1);
 assert.deepEqual(await chart.locator('.sfu-teaching-score-range > span:visible').allTextContents(), [
  'Sp 19', 'Fa 21', `Sp ${nextSpring.slice(-2)}`
 ]);
 const detail = section.locator('.sfu-teaching-score-detail');
 const title = page.locator('.sfu-course-hover-title');
 assert.deepEqual(await title.locator('span').allTextContents(), ['CMPT 379', 'Spring 2019']);
 const [courseStyle, semesterStyle] = await title.locator('span').evaluateAll(nodes => nodes.map(node => {
  const {fontSize, color} = getComputedStyle(node);
  return {size: parseFloat(fontSize), color};
 }));
 assert.ok(semesterStyle.size < courseStyle.size);
 assert.notEqual(semesterStyle.color, courseStyle.color);
 assert.equal(await chart.getByRole('button', {name: 'Spring 2019 · 60/100', pressed: true}).count(), 1);
 assert.equal(await detail.locator('.sfu-course-hover-prof-name').textContent(), 'Morgan Example');
 await chart.getByRole('button', {name: 'Fall 2021 · 92/100, 60/100'}).click();
 assert.deepEqual(await detail.locator('.sfu-course-hover-prof-name').allTextContents(), ['Avery Tester', 'Morgan Example']);
 assert.deepEqual(await detail.locator('.sfu-course-hover-score').allTextContents(), ['92', '60']);
 assert.equal(await detail.locator('a.sfu-course-hover-prof-row').count(), 2);
 const lineTouchesAverages = () => chart.evaluate(node => {
  const line = node.querySelector('.sfu-teaching-score-line path');
  const start = line.getPointAtLength(0);
  const end = line.getPointAtLength(line.getTotalLength());
  return line.getAttribute('d').includes('C') && [start, end].every((endpoint, index) => {
   const term = index === 0 ? '2019-spring' : '2021-fall';
   const boxes = [...node.querySelectorAll(`[data-term="${term}"] .sfu-teaching-score-dot`)].map(dot => dot.getBoundingClientRect());
   const point = endpoint.matrixTransform(line.getScreenCTM());
   const meanY = boxes.reduce((sum, box) => sum + box.top + box.height / 2, 0) / boxes.length;
   return Math.abs(point.x - boxes[0].left - boxes[0].width / 2) < 1 && Math.abs(point.y - meanY) < 1;
  });
 });
 assert.equal(await lineTouchesAverages(), true);
 await page.setViewportSize({width: 320, height: 900});
 const hasHorizontalOverflow = () => chart.locator('.sfu-teaching-score-scroll').evaluate(node => node.scrollWidth > node.clientWidth);
 await section.getByRole('button', {name: 'Scroll'}).click();
 assert.equal(await hasHorizontalOverflow(), false);
 assert.equal(await chart.locator('[data-term="2019-spring"] .sfu-teaching-score-label').textContent(), 'Sp 19');
 await section.getByRole('button', {name: 'Fit all'}).click();
 assert.equal(await section.getByRole('button', {name: 'Fit all', pressed: true}).count(), 1);
 assert.equal(await hasHorizontalOverflow(), false);
 assert.equal(await lineTouchesAverages(), true);
 await chart.getByRole('button', {name: `${nextSpring} · Scheduled · No score`}).click();
 assert.equal(await detail.locator('div').textContent(), 'Instructor not recorded');
 await chart.getByRole('button', {name: 'Spring 2019 · 60/100'}).press('Enter');
 assert.equal(await detail.locator('.sfu-course-hover-prof-name').textContent(), 'Morgan Example');
 await section.getByRole('button', {name: 'Scroll'}).click();
 assert.equal(await hasHorizontalOverflow(), false);
 assert.equal(await chart.getByRole('button', {name: 'Spring 2019 · 60/100', pressed: true}).count(), 1);
 const panels = page.locator('[data-course-card-section]:visible:not([data-course-card-section="rankScope"])');
 assert.equal(await page.locator('[data-course-card-section="rankScope"] .sfu-section-copy').count(), 0);
 assert.ok(await panels.evaluateAll(nodes => nodes.every(node => {
  const panel = node.getBoundingClientRect();
  const icon = node.querySelector('.sfu-section-copy').getBoundingClientRect();
  return icon.right < panel.right && icon.top > panel.top && icon.bottom <= panel.bottom;
 })));
 assert.equal(await panels.locator('.sfu-section-copy').count(), await panels.count());
 await page.evaluate(() => {
  const fillText = CanvasRenderingContext2D.prototype.fillText;
  const serialize = XMLSerializer.prototype.serializeToString;
  XMLSerializer.prototype.serializeToString = function (node) {
   const scroll = node.querySelector('.sfu-teaching-score-scroll');
   if (scroll) window.exportedChart = [
    scroll.style.overflow,
    node.querySelector('.sfu-teaching-score-view').style.flexWrap,
    node.querySelector('.sfu-course-capacity-row .sfu-course-hover-prof-name')?.style.flexBasis
   ];
   return serialize.call(this, node);
  };
  window.imageLabels = [];
  CanvasRenderingContext2D.prototype.fillText = function (...args) {
   window.imageLabels.push(args[0]);
   return fillText.apply(this, args);
  };
  Object.defineProperty(navigator, 'clipboard', {value: {async write([item]) {
   const blob = await item.getType('image/png');
   const bitmap = await createImageBitmap(blob);
   const canvas = document.createElement('canvas');
   canvas.width = bitmap.width;
   canvas.height = bitmap.height;
   const ctx = canvas.getContext('2d');
   ctx.drawImage(bitmap, 0, 0);
   const hasInk = (y, height) => ctx.getImageData(0, y, canvas.width, height).data
    .some((value, index) => index % 4 === 0 && value < 100);
   const header = ctx.getImageData(canvas.width - 240, 20, 210, 36).data;
   const redPixels = header.filter((value, i) => i % 4 === 0 && value > 150 && header[i + 1] < 80);
   window.copiedImage = [blob.type, hasInk(0, 120), hasInk(128, canvas.height - 128), redPixels.length > 300];
   bitmap.close();
  }}});
 });
 await chart.getByRole('button', {name: 'Fall 2021 · 92/100, 60/100'}).click();
 await page.getByRole('button', {name: 'Copy Seat capacity by semester as image'}).click();
 await page.waitForFunction(() => window.copiedImage, null, {timeout: 5000});
 assert.deepEqual(await page.evaluate(() => window.exportedChart), ['clip', 'nowrap', 'auto']);
 await page.evaluate(() => { window.copiedImage = null; });
 await page.getByRole('button', {name: 'Copy Instructor scores by semester as image'}).click();
 await page.waitForFunction(() => window.copiedImage, null, {timeout: 5000});
 assert.ok(await page.evaluate(() => window.imageLabels.includes('CMPT 379  ·  D100  ·  Spring 2019')));
 assert.ok(await page.evaluate(() => window.imageLabels.includes('Chrome extension')));
 assert.deepEqual(await page.evaluate(() => window.copiedImage), ['image/png', true, true, true]);
 await page.getByRole('button', {name: 'Close course ranking'}).click();
 await page.locator('#courses tbody tr td').last().evaluate(cell => { cell.textContent = '—'; });
 await page.locator('.sfu-course-r-pill').click();
 await seats.waitFor();
 await chooseCampuses.click();
 assert.equal(await campus('All campuses').isChecked(), true);
 assert.equal(await seats.getByRole('button', {name: 'Fall 2021 · 280 seats'}).count(), 1);
 assert.deepEqual(errors, []);
});

test('Course R places chances by the rankings, expands a single list, and links prerequisites inline', async () => {
 const prerequisite = '(MACM 201 or CMPT 210), (CMPT 295 or ENSC 254) and CMPT 225, all with a minimum grade of C-.';
 const calendarUrl = 'https://www.sfu.ca/students/calendar/2027/spring/courses/cmpt/379.html';
 const professors = [90, 80, 70, 55, 50, null, null, null, null, null].map((score, index) => ({
  name: `Test Professor ${index + 1}`, score, rating: score === null ? null : 4,
  difficulty: score === null ? null : 3, count: score === null ? 0 : 12,
  offerings: 2, dataLabel: 'Overall RMP', terms: ['Spring 2020', 'Fall 2021', 'Spring 2090', 'Summer 2016', 'Summer 2017', 'Summer 2018'],
  topTags: index === 0 ? [{tagName: 'Clear grading', tagCount: 12}] : [],
 }));
 const cached = data => ({savedAt: Date.now(), data});
 const ranking = {professors, fullData: true, rankingScope: 'overall', source: 'test',
  instructorHistory: [{name: 'CourSys History Teacher', terms: ['Spring 2024', 'Spring 2025', 'Spring 2026']}],
 };
 const seed = {
  [K + 'settings']: {theme: 'light', takenCourseSemesters: [{
   termId: '2026-fall', courseRecords: [{course: 'CMPT225', grade: 'B', status: 'Taken'}]
  }]},
  [K + 'course-professor-rankings-v19-instructor-forecast:CMPT379:overall']: cached(ranking),
  [K + 'course-professor-rankings-v19-instructor-forecast:CMPT379:course']: cached({
   ...ranking, rankingScope: 'course', professors: professors.slice(5),
  }),
 };
 const html = '<!doctype html><div class="active-term-label">Spring 2027</div><div class="course_box"><h4 class="course_title">CMPT 379</h4></div>';
 const {page, errors} = await mockPage(browser, 'term.html', seed, html, 'https://myschedule.erp.sfu.ca');
 await page.evaluate(({calendarUrl, prerequisite}) => {
  const getStorage = chrome.storage.local.get;
  const pendingReads = [];
  let heldScope = 'overall';
  window.holdRanking = scope => { heldScope = scope; };
  window.releaseRanking = () => {
   heldScope = null;
   pendingReads.splice(0).forEach(release => release());
  };
  chrome.storage.local.get = (key, callback) => {
   if (typeof key !== 'string' || !key.includes('course-professor-rankings') || !key.endsWith(':' + heldScope)) return getStorage(key, callback);
   return new Promise(resolve => pendingReads.push(() => resolve(getStorage(key, callback))));
  };
  const sendMessage = chrome.runtime.sendMessage;
  const prerequisiteRequest = Promise.withResolvers();
  window.releasePrerequisites = prerequisiteRequest.resolve;
  chrome.runtime.sendMessage = (message, callback) => {
   let response;
   if (message.url === calendarUrl) {
    response = {status: 200, responseText: `<main><h1>CMPT 379</h1><p>Prerequisite: ${prerequisite}</p></main>`};
    return prerequisiteRequest.promise.then(() => {
     callback?.(response);
     return response;
    });
   } else if (message.url?.includes('/data/1409.json')) {
    response = {status: 200, responseText: JSON.stringify({
     name: 'CMPT 379', labels: ['Median Grade', 'Fail Rate', 'F', 'B', 'A+'], xlabels: [2, 3, 4],
     data: [['B', 10, 2, 12, 6]]
    })};
   } else if (message.url?.includes('digger%5Bcourse_id%5D=1409')) {
    response = {status: 200, responseText: '<p>CMPT 379 Difficulty 3 / 5</p>'};
   } else {
    return sendMessage(message, callback);
   }
   callback?.(response);
   return Promise.resolve(response);
  };
 }, {calendarUrl, prerequisite});
 await page.addStyleTag({path: path.join(ROOT, 'ui/skeleton.css')});
 await page.addStyleTag({path: path.join(ROOT, 'course-insights.css')});
 await modules(page, ['ui/skeleton.js', 'data/coursediggers-map.js', 'modules/course-data.js', 'modules/course-insights.js', 'modules/prerequisites.js', 'data/prerequisite-tree.js', 'modules/prerequisite-tree.js', 'content.js']);
 await page.locator('.sfu-course-r-pill').click();

 const card = page.getByRole('dialog', {name: 'Course professor ranking'});
 const rankingSkeleton = card.locator('.sfu-rmp-ranking-skeleton[data-sfu-rmp-skeleton]');
 await rankingSkeleton.waitFor();
 assert.equal(await card.locator('.sfu-course-hover-term').textContent(), 'Spring 2027');
 assert.equal(await rankingSkeleton.locator('.sfu-course-hover-prof-row').count(), 6);
 assert.equal(await rankingSkeleton.locator('.sfu-course-hover-sections > div').count(), 2);
 assert.equal(await rankingSkeleton.locator('[data-loading-section]:visible').count(), 8);
 assert.equal(await rankingSkeleton.locator('.t-think-text').textContent(), 'Loading professor rankings…');
 const loop = await rankingSkeleton.locator('.sfu-rmp-skeleton-shape').first().evaluate(element => {
  const animation = element.getAnimations().find(item => item.animationName === 'sfu-rmp-shimmer');
  animation.pause();
  const duration = animation.effect.getTiming().duration;
  const style = getComputedStyle(element);
  const tile = parseFloat(style.backgroundSize) / 100;
  const offsets = [0.99, 1, 1.01, 1.99, 2, 2.01].map(cycle => {
   animation.currentTime = duration * cycle;
   return parseFloat(style.backgroundPositionX) / 100 * (1 - tile);
  });
  animation.play();
  return offsets.map(offset => Math.round(((offset / tile + 1) % 1) * 100));
 });
 assert.deepEqual(loop, [49, 50, 51, 49, 50, 51]);
 const prerequisiteSection = card.locator('.sfu-course-card-body > [data-course-card-section="prerequisites"]');
 await prerequisiteSection.getByRole('status', {name: 'Checking prerequisites'}).waitFor();
 const prerequisiteFrame = await prerequisiteSection.elementHandle();
 const plannerButton = await card.locator('.sfu-plan-row button').first().elementHandle();
 await plannerButton.evaluate(node => {
  node.focus({preventScroll:true});
  window.revealedSections = [];
  document.addEventListener('animationstart', event => {
   if (event.animationName === 'sfu-content-in' && event.target.closest('#sfu-course-hover-card')) {
    revealedSections.push(event.target.dataset.courseCardSection || event.target.className);
   }
  });
 });
 const frameStyle = () => prerequisiteSection.evaluate(element => {
  const {borderTopWidth, borderRadius, padding, backgroundColor} = getComputedStyle(element);
  return [borderTopWidth, borderRadius, padding, backgroundColor];
 });
 const loadingStyle = await frameStyle();
 assert.deepEqual(loadingStyle.slice(0, 3), ['1px', '14px', '9px 11px']);
 await page.evaluate(() => releaseRanking());
 const sections = card.locator('.sfu-course-hover-sections');
 const top = sections.locator('.sfu-course-hover-section').filter({hasText: 'Good-prof chance'});
 const bottom = sections.locator('.sfu-course-hover-section').filter({has: page.locator('.sfu-course-hover-section-title.worst')});
 const group = card.getByRole('group', {name: 'Rank professors by'});
 await bottom.waitFor();
 await page.waitForFunction(() => revealedSections.includes('rankings'),null,{timeout:3000});
 assert.ok(await plannerButton.evaluate(node=>node.isConnected && document.activeElement===node));
 assert.ok(await page.evaluate(()=>!revealedSections.some(name=>['prerequisites','planner'].includes(name) || name.includes('sfu-course-card-body'))));
 assert.equal(await card.locator('.sfu-course-hover-term').textContent(), 'Spring 2027');
 const selectedSemester = card.getByRole('button', {name: /^Spring 2027 · .*No score$/, pressed: true});
 assert.equal(await selectedSemester.count(), 1);
 assert.equal(await card.locator('.sfu-teaching-score-detail .sfu-course-hover-empty').textContent(), 'Instructor not recorded');
 const instructorSection = card.locator('[data-course-card-section="current"]');
 await instructorSection.getByText('Who might teach this section?', {exact: true}).waitFor();
 await instructorSection.getByText('CourSys History Teacher', {exact: true}).waitFor();
 assert.match(await instructorSection.innerText(), /3 of 3 recorded Spring terms/);
 assert.doesNotMatch(await instructorSection.innerText(), /%/);
 assert.equal(await card.locator('[data-course-card-section="forecast"]').count(), 0);
 assert.equal(await rankingSkeleton.count(), 0);
 assert.equal(await top.locator('.sfu-rmp-top-tag').count(), 0);
 assert.equal(await group.getByRole('button', {name: 'Overall', pressed: true}).count(), 1);
 const rankScope = card.locator('.sfu-course-card-body > [data-course-card-section="rankScope"]');
 assert.equal(await rankScope.getByRole('group', {name: 'Rank professors by'}).count(), 1);
 assert.equal(await rankScope.evaluate(element => element.nextElementSibling.dataset.courseCardSection), 'rankings');
 assert.equal(await card.locator('.sfu-course-card-body > :visible').first().getAttribute('data-course-card-section'), 'prerequisites');
 assert.match(await top.innerText(), /Top 3\s+Good-prof chance\s+40%\s+4\/10 past offerings/i);
 assert.match(await bottom.innerText(), /Bottom 3\s+Bad-risk chance\s+40%\s+4\/10 past offerings/i);
 assert.match(await bottom.locator('.sfu-course-hover-chance-item').getAttribute('title'), /60 or lower.*known score/);
 assert.equal(await bottom.locator('.sfu-course-hover-score').first().textContent(), '?');

 const link = card.locator('.sfu-prerequisite-sentence a');
 await prerequisiteSection.getByRole('status', {name: 'Checking prerequisites'}).waitFor();
 await page.evaluate(() => releasePrerequisites());
 await link.waitFor();
 assert.equal(await prerequisiteSection.evaluate((element, frame) => element === frame, prerequisiteFrame), true);
 assert.deepEqual(await frameStyle(), loadingStyle);
 assert.equal(await link.getAttribute('href'), calendarUrl);
 assert.equal((await link.textContent()).replace(/\u00a0/g, ' '), `${prerequisite} ↗`);
 assert.equal(await link.locator('[data-state]').count() > 1, true);
 const prerequisiteColors = () => link.evaluate(element => ['met', 'unmet'].map(state => {
  const condition = element.querySelector(`[data-state="${state}"]`);
  return getComputedStyle(condition).backgroundColor;
 }));
 const courseCardColors = () => card.evaluate(element =>
  ['[data-course-card-section="prerequisites"]', '.sfu-course-teaching-scores'].map(selector => {
   const style = getComputedStyle(element.querySelector(selector));
   return [style.backgroundColor, style.borderTopColor];
  })
 );
 assert.equal(await card.getAttribute('data-theme'), 'light');
 assert.deepEqual(await prerequisiteColors(), ['rgba(39, 136, 85, 0.1)', 'rgba(194, 60, 80, 0.1)']);
 const [lightCard, lightChart] = await courseCardColors();
 assert.deepEqual(lightChart, lightCard);
 await card.evaluate(element => { element.dataset.theme = 'dark'; });
 assert.deepEqual(await prerequisiteColors(), ['rgba(57, 174, 115, 0.15)', 'rgba(219, 81, 103, 0.16)']);
 const [darkCard, darkChart] = await courseCardColors();
 assert.deepEqual(darkChart, darkCard);
 await card.evaluate(element => { element.dataset.theme = 'light'; });
 await link.hover();
 assert.equal(await link.evaluate(element => getComputedStyle(element).textDecorationLine), 'none');
 await card.getByText('Difficulty', {exact: true}).waitFor();
 const history = card.locator('.sfu-course-full-history');
 const fiveVisible = list => list.evaluate(element => {
  const rows = [...element.children].filter(row => !row.hidden);
  const bounds = element.getBoundingClientRect();
  const card = element.closest('#sfu-course-hover-card').getBoundingClientRect();
  const panel = element.parentElement.getBoundingClientRect();
  return rows[0].getBoundingClientRect().top >= Math.max(card.top, panel.top, bounds.top) - 1 &&
   rows[4].getBoundingClientRect().bottom <= Math.min(card.bottom, panel.bottom, bounds.bottom) + 1 &&
   rows[5].getBoundingClientRect().top >= bounds.bottom && element.scrollHeight > element.clientHeight;
 });
 await card.locator('.sfu-course-history-total').click();
 await page.waitForFunction(() => document.querySelector('.sfu-course-full-history-list').style.maxHeight);
 assert.equal(await fiveVisible(history.locator('.sfu-course-full-history-list')), true);
 await card.locator('.sfu-course-history-total').click();
 const spring = card.locator('[data-sfu-course-season="spring"]');
 assert.equal(await card.locator('a.sfu-course-last-offered').getAttribute('href'), 'https://coursys.sfu.ca/browse/#!semester=1217&subject=CMPT&number=379');
 assert.match(await card.locator('a.sfu-course-next-offered').getAttribute('href'), /semester=1901&subject=CMPT&number=379/);
 await spring.click({timeout: 3000});
 assert.deepEqual(await history.locator('.sfu-course-full-history-row:visible a').allTextContents(), ['Spring 2090', 'Spring 2020']);
 await spring.click();
 assert.equal(await history.isVisible(), false);
 await page.addStyleTag({content: 'ul li:first-child {margin-top:12px;padding-left:15px} ul li::before {content:"•"}'});
 const distribution = card.getByRole('list', {name: 'Grade distribution'});
 assert.deepEqual(await distribution.getByRole('listitem').allTextContents()
  .then(rows => rows.map(row => row.replace(/\s+/g, ' ').trim())), ['F 10%', 'B 60%', 'A+ 30%']);
 assert.equal(await card.getByText('20 recorded grades').count(), 1);
 await page.setViewportSize({width: 390, height: 900});
 await page.waitForFunction(() => {
  const list = document.querySelector('.sfu-cd-distribution ul');
  const [low, high, mid] = [...list.querySelectorAll('.sfu-cd-grade-track > span')]
   .map(bar => bar.getBoundingClientRect());
  const chart = list.getBoundingClientRect();
  return low.left < high.left && high.left < mid.left
   && low.height < mid.height && mid.height < high.height
   && low.bottom === high.bottom && high.bottom === mid.bottom
   && chart.left >= 0 && chart.right <= innerWidth;
 }, null, {timeout: 5000});
 await page.setViewportSize({width: 1366, height: 900});
 assert.equal(await card.getByText('Community-reported course difficulty, workload and outcomes.').count(), 0);

 const pencil = card.getByRole('button', {name: 'Customize course card'});
 const editor = card.getByRole('region', {name: 'Customize course card'});
 await pencil.click();
 const counts = editor.getByRole('group',{name:'Top & Bottom'});
 await page.setViewportSize({width:320,height:900});
 assert.ok(await counts.evaluate(group => group.scrollWidth <= group.clientWidth &&
  [...group.querySelectorAll('button')].every(button => button.offsetWidth === 30 && button.offsetHeight === 24)));
 await page.setViewportSize({width:1366,height:900});
 for (const count of [1,3,5,3]) {
  await counts.getByRole('button',{name:String(count)}).click();
  assert.equal(await top.locator('.sfu-course-hover-prof-row:visible').count(), count);
  assert.equal(await top.locator('.sfu-course-hover-section-title').textContent(), 'Top '+count);
  assert.equal(await bottom.locator('.sfu-course-hover-prof-row:visible').count(), count);
  assert.equal(await bottom.locator('.sfu-course-hover-section-title').textContent(), 'Bottom '+count);
 }
 await pencil.click();
 assert.equal(await top.locator('.sfu-course-hover-prof-row:visible').count(), 3);
 await pencil.click();
 await counts.getByRole('button',{name:'5'}).click();
 await editor.getByRole('button',{name:'Save',exact:true}).click();
 await editor.waitFor({state:'detached'});
 await page.evaluate(key => chrome.storage.local.set({[key]: {courseRankHideUnrated: true}}), K + 'settings');
 await bottom.waitFor({state: 'detached'});
 const fullWidth = await sections.evaluate(element => element.firstElementChild.getBoundingClientRect().width === element.getBoundingClientRect().width);
 assert.equal(fullWidth, true);
 assert.equal(await top.locator('.sfu-course-hover-prof-row').count(), 5);
 await card.getByRole('button', {name: 'Show list'}).click();
 assert.equal(await card.locator('.sfu-course-hover-history-list .sfu-course-hover-prof-row').count(), 10);
 assert.equal(await fiveVisible(card.locator('.sfu-course-hover-history-list')), true);

 await page.evaluate(() => holdRanking('course'));
 const header = await card.locator('.sfu-course-hover-header').elementHandle();
 const toolbar = await group.elementHandle();
 const gradeChart = await distribution.elementHandle();
 await group.getByRole('button', {name: 'This course'}).click();
 const scopeSkeleton = card.locator('.sfu-rmp-scope-skeleton[data-sfu-rmp-skeleton]');
 await scopeSkeleton.waitFor();
 assert.equal(await group.getByRole('button', {name: 'This course', pressed: true}).count(), 1);
 assert.ok(await page.evaluate(nodes => nodes.every(node => node.isConnected), [header, toolbar, gradeChart]));
 await page.evaluate(() => releaseRanking());
 await card.getByText('No professors with a score to rank.').waitFor();
 assert.equal(await scopeSkeleton.count(), 0);
 assert.ok(await page.evaluate(nodes => nodes.every(node => node.isConnected), [header, toolbar, gradeChart]));
 assert.equal(await group.getByRole('button', {name: 'This course'}).evaluate(node => node === document.activeElement), true);

 const courseDiggers = card.locator('[data-course-card-section="coursediggers"]');
 const details = courseDiggers.locator('.sfu-course-insight-heading a');
 assert.equal(await details.innerText(), 'CourseDiggers ↗');
 assert.equal(await courseDiggers.locator('.sfu-cd-title img').evaluate(async img => {
  await img.decode();
  return img.naturalWidth > 0 && img.width === 18;
 }), true);
 assert.match(await details.getAttribute('href'), /^https:\/\/(www\.)?coursediggers\.com\//);
 assert.equal(await courseDiggers.getByText('View details ↗').count(), 0);
 const sectionOrder = () => card.locator('.sfu-course-card-body > div').evaluateAll(nodes => nodes.map(node => node.dataset.courseCardSection));
 const gapsBetween = locator => locator.evaluateAll(nodes => {
  const boxes = nodes.map(node => node.getBoundingClientRect());
  return boxes.slice(1).map((box, index) => box.top - boxes[index].bottom);
 });
 const visibleSections = card.locator('.sfu-course-card-body > :visible');
 assert.ok((await gapsBetween(visibleSections)).every(gap => gap === 10));
 await pencil.click();
 assert.deepEqual(await gapsBetween(editor.locator('ol > li')), Array(10).fill(4));
 const presets = editor.getByRole('group', {name: 'Layout presets'});
 const preset = name => presets.getByRole('button', {name});
 assert.equal(await presets.getByRole('button').count(), 3);
 assert.equal(await preset('Overview').getAttribute('aria-pressed'), 'true');
 await preset('Instructors').click();
 assert.deepEqual((await sectionOrder()).slice(0, 6), ['current','rankScope','rankings','teachingScores','teachers','coursediggers']);
 assert.equal(await prerequisiteSection.isVisible(), false);
 await preset('Planning').click();
 assert.deepEqual((await sectionOrder()).slice(0, 6), ['planner','prerequisites','prerequisiteTree','offerings','capacity','current']);
 assert.equal(await rankScope.isVisible(), false);
 await preset('Overview').click();
 assert.equal(await rankScope.isVisible(), true);
 await counts.getByRole('button',{name:'3'}).click();
 const treeToggle = editor.getByRole('checkbox', {name: 'Course Prerequisite Tree'});
 await treeToggle.uncheck();
 assert.equal(await presets.getByRole('button', {pressed:true}).count(), 0);
 await card.locator('.sfu-tree').waitFor({state:'hidden'});
 await treeToggle.check();
 await card.locator('.sfu-tree').waitFor();
 const capacityToggle = editor.getByRole('checkbox', {name: 'Seat capacity by semester'});
 const capacityPanel = card.locator('[data-course-card-section="capacity"]');
 await capacityToggle.uncheck();
 await capacityPanel.waitFor({state: 'hidden'});
 assert.equal(await card.locator('[data-course-card-section="offerings"]').isVisible(), true);
 await capacityToggle.check();
 await capacityPanel.waitFor();
 const dragged = editor.locator('[data-layout-section="rankScope"]');
 const first = editor.locator('[data-layout-section="prerequisites"]');
 const handle = await dragged.locator('.sfu-course-layout-handle').boundingBox();
 const from = await dragged.boundingBox();
 const to = await first.boundingBox();
 const pointerX = handle.x + 12;
 const startY = from.y + from.height / 2;
 const endY = to.y + 5;
 await page.mouse.move(pointerX, startY);
 await page.mouse.down();
 await page.mouse.move(pointerX, endY, {steps: 8});
 assert.ok(Math.abs((await dragged.boundingBox()).y - (from.y + endY - startY)) < 2, 'the full row follows the pointer before release');
 assert.equal(await editor.locator('ol > li').first().evaluate(row => row.classList.contains('sfu-course-layout-slot')), true);
 assert.ok((await first.boundingBox()).y > to.y, 'neighboring rows move before release');
 await page.mouse.up();
 assert.equal((await sectionOrder())[0], 'rankScope');
 await editor.getByRole('checkbox', {name: 'CourseDiggers'}).uncheck();
 await courseDiggers.waitFor({state: 'hidden'});
 assert.ok((await gapsBetween(visibleSections)).every(gap => gap === 10));
 await editor.getByRole('button', {name: 'Save', exact: true}).click();
 await editor.waitFor({state: 'detached'});
 assert.deepEqual(await page.evaluate(key => __store[key].hidden, K + 'course-card-layout'), ['coursediggers']);
 assert.equal(await page.evaluate(key => __store[key].order[0], K + 'course-card-layout'), 'rankScope');
 await card.getByRole('button', {name: 'Close course ranking'}).click();
 await page.locator('.sfu-course-r-pill').click();
 await pencil.click();
 assert.equal((await sectionOrder())[0], 'rankScope');
 assert.equal(await editor.getByRole('checkbox', {name: 'CourseDiggers'}).isChecked(), false);
 await editor.getByRole('button', {name: 'Reset layout'}).click();
 assert.equal((await sectionOrder())[0], 'prerequisites');
 await courseDiggers.waitFor();
 await editor.getByRole('button', {name: 'Cancel'}).click();
 assert.equal((await sectionOrder())[0], 'rankScope');
 await courseDiggers.waitFor({state: 'hidden'});

 await pencil.click();
 await editor.getByRole('button', {name: 'Move Rank professors by down'}).click();
 assert.equal((await sectionOrder())[0], 'prerequisites');
 await editor.getByRole('checkbox', {name: 'CourseDiggers'}).check();
 await courseDiggers.waitFor();
 await pencil.click();
 await editor.waitFor({state: 'detached'});
 assert.equal(await pencil.getAttribute('aria-expanded'), 'false');
 assert.equal((await sectionOrder())[0], 'rankScope');
 await courseDiggers.waitFor({state: 'hidden'});
 assert.equal(await page.evaluate(key => __store[key].order[0], K + 'course-card-layout'), 'rankScope');
 await pencil.click();
 await preset('Planning').click();
 await editor.getByRole('button', {name:'Save', exact:true}).click();
 await editor.waitFor({state:'detached'});
 await card.getByRole('button', {name:'Close course ranking'}).click();
 await page.locator('.sfu-course-r-pill').click();
 await pencil.click();
 assert.equal(await preset('Planning').getAttribute('aria-pressed'), 'true');
 await preset('Overview').click();
 assert.equal(await counts.getByRole('button',{name:'3'}).getAttribute('aria-pressed'), 'true');
 await preset('Planning').click();
 assert.equal((await sectionOrder())[0], 'planner');
 assert.equal(await rankScope.isVisible(), false);
 assert.deepEqual(errors, []);
 await page.close();
});

test('Settings saves the Hide unrated professors and AI Summary switches', async () => {
 const {page, errors} = await mockPage(browser, 'settings.html');
 const ai = page.getByRole('group',{name:'AI Summary'});
 await ai.getByRole('button',{name:'Off',pressed:true}).waitFor({timeout:3000});
 await ai.getByRole('button',{name:'On'}).click();
 await page.waitForFunction(key => __store[key]?.courseAiSummaryEnabled === true,K+'settings', {timeout:3000});
 const group = page.getByRole('group', {name: 'Hide unrated professors'});
 const on = group.getByRole('button', {name: 'On', exact: true});
 const off = group.getByRole('button', {name: 'Off', exact: true});
 await off.waitFor();
 assert.equal(await off.getAttribute('aria-pressed'), 'true');
 for (const width of [1366, 390]) {
  await page.setViewportSize({width, height: 900});
  assert.ok(await group.evaluate(node => {
   const control = node.getBoundingClientRect();
   const card = node.closest('.course-r-card').getBoundingClientRect();
   return control.left >= card.left && control.right <= card.right && card.right <= innerWidth;
  }));
 }
 await on.click();
 await page.waitForFunction(key => __store[key]?.courseRankHideUnrated === true, K + 'settings');
 await group.getByRole('button', {name: 'On', exact: true, pressed: true}).waitFor();
 await off.click();
 await page.waitForFunction(key => __store[key]?.courseRankHideUnrated === false, K + 'settings');
 await group.getByRole('button', {name: 'Off', exact: true, pressed: true}).waitFor();
 assert.deepEqual(errors, []);
 await page.close();
});

test('CourSys hides saved courses at the first paint and on native redraws before the main script loads',async()=>{
 const seed={[K+'settings']:{takenCourses:['CMPT120'],takenCourseSemesters:[{courseRecords:[{course:'CMPT125'}]}]}};
 const html='<html><body><table id="courses"><thead><tr><th>Semester</th><th>Course</th></tr></thead><tbody></tbody></table><a id="courses_next">Next</a></body></html>';
 const {page,errors}=await mockPage(browser,'browse/',seed,html,'https://coursys.sfu.ca');
 await page.evaluate(()=>{
  const get=chrome.storage.local.get;
  chrome.storage.local.get=key=>new Promise(resolve=>{
   window.finishRead=()=>{
    chrome.storage.local.get=get;
    return get(key).then(resolve);
   };
  });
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
 await page.waitForFunction(()=>!document.querySelector('[data-sfu-coursys-taken-early]'));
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
 const html='<html><head><style>#filterform ul {display:flex} #filterform label {display:block} #id_semester {font:inherit;height:2.25em;margin-top:.5em;border:1px solid #ddd;border-radius:4px}</style></head><body><form id="filterform"><ul><li><label for="id_semester">Semester</label><span class="field"><select id="id_semester"><option>all</option></select></span></li><li><label for="id_subject">Subject</label><span class="field"><select id="id_subject" name="subject"><option value="">All subjects</option><option value="MBB">Molecular Biology and Biochemistry</option><option value="CMPT">Computing Science</option><option value="MATH">Mathematics</option></select></span></li></ul></form><table id="courses"><thead><tr><th>Course</th><th>Instructor</th></tr></thead><tbody><tr><td>CMPT 201</td><td>TBA</td></tr><tr><td>MBB 222</td><td>TBA</td></tr></tbody></table></body></html>';
 const {page,errors}=await mockPage(browser,'browse/',seed,html,'https://coursys.sfu.ca');await modules(page,['data/coursediggers-map.js','modules/course-data.js','modules/course-insights.js','content.js']);
 await page.waitForSelector('.sfu-coursys-subject-search-input');assert.equal(await page.locator('#id_subject').inputValue(),'');
 const input=page.locator('.sfu-coursys-subject-search-input');await input.fill('MATH');await page.getByRole('button',{name:'Pin MATH',exact:true}).click();await page.waitForFunction(()=>__store['course-rmp-helper-v2:subject-preferences']?.pinnedSubjects.includes('MATH'));assert.equal(await page.locator('#id_subject').inputValue(),'','pinning does not filter');
 const list = page.getByRole('listbox', {name: 'CourSys subjects'});
 for (const query of ['смпт', 'сьзе', 'смп', 'сьз', 'cmp', 'computing', 'informatique', 'informática', '计算机', '電腦', 'ਕੰਪਿਊਟਰ', 'علوم الحاسوب', 'कंप्यूटर', 'agham pangkompyuter', 'informatica']) {
  await input.fill(query);
  await list.getByRole('option', {name: /^CMPT/}).waitFor();
  assert.equal(await list.locator('[aria-selected="true"]').getAttribute('data-value'), 'CMPT');
 }
 await input.press('Enter');
 assert.equal(await page.locator('#id_subject').inputValue(), 'CMPT');
 const browse = page.getByRole('button', {name: 'Browse all subjects'});
 assert.ok(await browse.evaluate(button => {
  const field = button.parentElement;
  const input = field.querySelector('input');
  const semester = document.getElementById('id_semester');
  return Math.abs(field.offsetHeight - semester.offsetHeight) <= 1 &&
   Math.abs(field.getBoundingClientRect().top - semester.getBoundingClientRect().top) <= 1 &&
   getComputedStyle(field).borderRadius === getComputedStyle(semester).borderRadius &&
   getComputedStyle(button).borderLeftWidth === '0px' && getComputedStyle(input).borderRightWidth === '0px' &&
   button.getBoundingClientRect().left >= input.getBoundingClientRect().right - 1;
 }));
 await browse.press('Enter');
 assert.equal(await browse.getAttribute('aria-expanded'), 'true');
 assert.equal(await list.getByRole('option').count(), 4);
 await input.press('End');
 await input.press('Enter');
 assert.equal(await page.locator('#id_subject').inputValue(), 'MATH');
 await browse.click();
 await list.getByRole('option', {name: /^CMPT/}).click();
 assert.equal(await page.locator('#id_subject').inputValue(), 'CMPT');
 assert.equal(await browse.getAttribute('aria-expanded'), 'false');
 await input.fill('MBB');await input.press('ArrowDown');await input.press('Enter');assert.equal(await page.locator('#id_subject').inputValue(),'MBB');
 assert.equal(await page.locator('tr:has-text("CMPT 201")').getAttribute('data-sfu-taken-course-hidden'),'true');
 await page.evaluate(()=>chrome.storage.local.set({'course-rmp-helper-v2:settings':{...__store['course-rmp-helper-v2:settings'],helperEnabled:false}}));await page.waitForFunction(()=>!document.querySelector('.sfu-coursys-subject-search'));assert.notEqual(await page.locator('#id_subject').evaluate(n=>getComputedStyle(n).display),'none');assert.deepEqual(errors,[]);await page.close();
});
test('Desktop settings search and mobile theme switches',async()=>{const {page,errors}=await mockPage(browser,'settings.html');await page.locator('#settings-search').fill('no-such-feature-xyz');await page.waitForFunction(()=>!document.getElementById('search-empty').hidden);await page.locator('#settings-search').fill('');await page.setViewportSize({width:390,height:844});await page.locator('[data-control="theme"] [data-value="dark"]').click();await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark');assert.deepEqual(errors,[]);await page.close();});
test('Program meter stream selection survives remount and history changes update green credits',async()=>{const html=fs.readFileSync(path.join(__dirname,'../fixtures/applied-mathematics-minor.html'),'utf8'),seed={[K+'settings']:{takenCourseSemesters:[{termId:'2026-fall',courseRecords:['MATH151','MATH152','MATH232','MATH251','MATH260','MATH322'].map(course=>({course,credits:3,grade:'A',status:'Taken'}))}]}};const {page,errors}=await mockPage(browser,'program.html',seed,html);await page.evaluate(()=>history.replaceState(null,'','/students/calendar/2026/fall/programs/applied-mathematics/minor.html'));await modules(page,baseModules);await page.evaluate(()=>SFUProgramProgress.mount());assert.equal(await page.locator('.sfu-units-headline strong').innerText(),'18 / 30 units');await page.selectOption('[aria-label="Stream"]','Biomathematics Stream');await page.evaluate(()=>SFUProgramProgress.mount());assert.equal(await page.locator('[aria-label="Stream"]').inputValue(),'Biomathematics Stream');await page.evaluate(()=>chrome.storage.local.set({'course-rmp-helper-v2:settings':{takenCourseSemesters:[]}}));await page.evaluate(()=>SFUProgramProgress.mount());assert.equal(await page.locator('.sfu-units-headline strong').innerText(),'0 / 30 units');await page.evaluate(()=>chrome.storage.local.set({'course-rmp-helper-v2:settings':{helperEnabled:false}}));await page.evaluate(()=>SFUProgramProgress.mount());assert.equal(await page.locator('#sfu-program-progress').count(),0);assert.deepEqual(errors,[]);await page.close();});

test('Course R shows independent two- and four-year season labels', async t => {
 const year = new Date().getFullYear();
 const terms = [0, 2, 4].map(gap => `Spring ${year-gap}`)
  .concat([1, 5, 9].map(gap => `Fall ${year-gap}`));
 const seed = {
  [K + 'course-professor-rankings-v19-instructor-forecast:CMPT379:overall']: {
   savedAt: Date.now(), data: {fullData: true, rankingScope: 'overall', source: 'test',
    professors: [{name: 'Instructor Example', score: 80, terms}]}
  }
 };
 const html = '<!doctype html><div class="course_box"><h4 class="course_title">CMPT 379</h4></div>';
 const {page, errors} = await mockPage(browser, 'term.html', seed, html, 'https://myschedule.erp.sfu.ca');
 t.after(() => page.close());
 await page.addStyleTag({path: path.join(ROOT, 'course-insights.css')});
 await modules(page, ['modules/course-data.js', 'modules/course-insights.js', 'modules/prerequisites.js', 'content.js']);
 await page.locator('.sfu-course-r-pill').click();
 const history = page.locator('.sfu-course-teaching-history');
 await history.waitFor({timeout: 5000});
 assert.deepEqual(await history.locator('.sfu-course-season-status').allTextContents(),
  ['Every 2 years', 'No past record', 'Every 4 years']);
 assert.match(await history.locator('.sfu-course-next-offered').innerText(), new RegExp(`Spring ${year+2}`));
 assert.deepEqual(errors, []);
});

test('Skeleton reveal cross-fades visible placeholders only and cleans up both layers', async t => {
 const page = await browser.newPage();
 t.after(() => page.close());
 await page.addStyleTag({path: path.join(ROOT, 'ui/skeleton.css')});
 await page.addScriptTag({path: path.join(ROOT, 'ui/skeleton.js')});
 await page.evaluate(() => document.body.innerHTML = '<div id="slot"></div>');
 const swap = delayed => page.evaluate(async delayed => {
   const slot = document.querySelector('#slot');
   slot.innerHTML = '<span class="sfu-skeleton-value sfu-skeleton-deferred"><i class="sfu-rmp-skeleton-shape"></i></span>';
   if (delayed) await new Promise(resolve => slot.firstChild.addEventListener('animationstart', event => { if (event.target === slot.firstChild) resolve(); }));
   slot.textContent = 'Ready';
   await Promise.resolve();
   const layers = [...document.querySelectorAll('.sfu-skeleton-transition')];
   const directions = layers.map(el => getComputedStyle(el).animationDirection);
   await Promise.all(document.getAnimations().map(animation => animation.finished));
   return directions;
 }, delayed);
 assert.deepEqual(await swap(false), []);
 assert.deepEqual(await swap(true), ['normal', 'reverse']);
 assert.equal(await page.locator('.sfu-skeleton-transition').count(), 0);
 await page.emulateMedia({reducedMotion: 'reduce'});
 assert.deepEqual(await swap(true), []);
});

test('Planner reserves each semester and advances the loading status during storage writes', async t => {
 const html = fs.readFileSync(path.join(ROOT, 'taken-courses.html'), 'utf8').replace(
  '<script src="ui/taken-courses.js">', `<script>
    localStorage.setItem("sfu-planner-semester-count", "4");
    const readGate = Promise.withResolvers(), writeGate = Promise.withResolvers();
    const storage = SFUSettingsStorage;
    window.SFUSettingsStorage = {...storage,
      get: async key => { await readGate.promise; return storage.get(key); },
      set: async data => { await writeGate.promise; return storage.set(data); }
    };
   </script><script src="ui/taken-courses.js">`);
 const {page,errors} = await mockPage(browser, 'taken-courses.html', {[K+'settings']: history}, html);
 t.after(() => page.close());
 const cards = page.locator('.sfu-semester-placeholder');
 assert.equal(await cards.count(), 4);
 await page.waitForSelector('.sfu-planner-stage [data-text="Loading semesters…"]', {timeout:3000});
 await page.evaluate(() => readGate.resolve());
 await page.waitForSelector('.sfu-planner-stage [data-text="Updating credits and GPA…"]', {timeout:3000});
 const count = await cards.count();
 assert.ok(count >= 3);
 await page.evaluate(() => writeGate.resolve());
 await page.waitForSelector('.semester-card', {timeout:3000});
 assert.equal(await page.locator('.semester-card').count(), count);
 assert.equal(await cards.count(), 0);
 assert.deepEqual(errors, []);
});

test('Course R adds the displayed course to a future semester in Course Planner', async t => {
 const {worker,extensionSender}=require('../helpers/worker.cjs');
 const backend=worker();
 const {key,upcomingTerms}=backend.c.SFUSettingsStorage;
 const [first,second]=upcomingTerms();
 const read=()=>backend.send({type:'SFU_STORAGE_GET',keys:[key]},extensionSender);
 await backend.send({type:'SFU_STORAGE_SET',revision:(await read()).revision,data:{[key]:{
  takenCourseSemesters:[{termId:first,courseRecords:[{course:'MATH152',status:'Planned'}]}]
 }}},extensionSender);
 const seed={[K+'course-professor-rankings-v19-instructor-forecast:CMPT379:overall']:{
  savedAt:Date.now(),data:{professors:[],fullData:true,rankingScope:'overall'}
 }};
 const html='<div id="flip_area"><div class="course_box"><h4 class="course_title">CMPT 379</h4></div></div>';
 const {page,errors}=await mockPage(browser,'term.html',seed,html,'https://myschedule.erp.sfu.ca');
 t.after(()=>page.close());
 page.setDefaultTimeout(5000);
 await page.exposeFunction('plannerMessage',message=>backend.send(message));
 await page.evaluate(()=>{
  const send=chrome.runtime.sendMessage;
  chrome.runtime.sendMessage=(message,cb)=>['SFU_STORAGE_GET','SFU_PLAN_COURSE','SFU_WATCH_COURSE'].includes(message.type)
   ? plannerMessage(message) : send(message,cb);
 });
 await page.addStyleTag({path:path.join(ROOT,'course-insights.css')});
 await modules(page,['modules/course-data.js','modules/course-insights.js','modules/prerequisites.js','ui/snapshot-frame.js','content.js']);
 await page.locator('.sfu-course-r-pill').click();
 const panel=page.locator('[data-course-card-section="planner"]');
 await panel.waitFor();
 const watch=panel.getByRole('button',{name:'Save CMPT 379 to Course Watchlist'});
 await watch.click();
 const unwatch=panel.getByRole('button',{name:'Remove CMPT 379 from Course Watchlist'});
 await unwatch.waitFor();
 assert.equal(await unwatch.getAttribute('aria-pressed'),'true');
 assert.ok(!(await read()).data[key].takenCourses.includes('CMPT379'));
 const rows=panel.locator('.sfu-plan-row');
 assert.equal(await rows.count(),3);
 assert.ok(await rows.evaluateAll(nodes=>{
  const [a,b,c]=nodes.map(node=>node.getBoundingClientRect());
  return a.left<b.left && b.left<c.left && a.top===b.top && b.top===c.top;
 }));
 await panel.getByRole('link',{name:/Course Planner/i}).click();
 assert.ok(await page.evaluate(()=>__messages.some(m=>m.type==='SFU_HELPER_OPEN_EXTENSION_PAGE' && m.page==='taken-courses.html')));
 assert.match(await rows.first().innerText(),/MATH\s152/);
 await rows.nth(1).getByRole('button',{name:/Add CMPT 379/}).click();
 const remove=rows.nth(1).getByRole('button',{name:/Remove CMPT 379/});
 await remove.waitFor();
 assert.match(await rows.nth(1).locator('span').innerText(),/^CMPT\s379$/);
 const stored=(await read()).data[key];
 assert.equal(stored.takenCourseSemesters.find(s=>s.termId===second).courseRecords[0].status,'Planned');
 await page.setViewportSize({width:320,height:800});
 assert.ok(await panel.evaluate(node=>node.scrollWidth<=node.clientWidth));
 const planner=await mockPage(browser,'taken-courses.html',{[key]:stored});
 t.after(()=>planner.page.close());
 await planner.page.exposeFunction('watchMessage',message=>backend.send(message,extensionSender));
 await planner.page.evaluate(()=>{
  const send=chrome.runtime.sendMessage;
  chrome.runtime.sendMessage=(message,cb)=>['SFU_STORAGE_GET','SFU_WATCH_COURSE'].includes(message.type)
   ? watchMessage(message) : send(message,cb);
 });
 planner.page.setDefaultTimeout(4000);
 const list=planner.page.getByRole('region',{name:/Course Watchlist/});
 await list.getByRole('link',{name:/CMPT 379/}).waitFor();
 const input=list.getByRole('textbox').or(list.getByRole('combobox'));
 await input.fill('math154');
 await input.press('Enter');
 const math=list.getByRole('link',{name:/MATH 154/});
 assert.match(await math.getAttribute('href'),/subject=MATH&number=154/);
 await input.fill('MATH 154');
 await list.getByRole('button',{name:'Save course'}).click();
 assert.match(await list.getByRole('status').innerText(),/already/);
 await list.getByRole('button',{name:/Remove CMPT 379/}).click();
 await list.getByRole('link',{name:/CMPT 379/}).waitFor({state:'hidden'});
 assert.deepEqual(Array.from((await read()).data[key].courseWatchlist),['MATH154']);
 assert.ok(!(await read()).data[key].takenCourses.includes('MATH154'));
 const row=planner.page.locator('.course-record-row[data-course="CMPT379"]');
 assert.equal(await row.locator('.status-input').inputValue({timeout:4000}),'Planned');
 await remove.click();
 await rows.nth(1).getByRole('button',{name:/Add CMPT 379/}).waitFor();
 const after=(await read()).data[key];
 assert.equal(after.takenCourseSemesters.find(s=>s.termId===second).courseRecords.length,0);
 assert.ok(!after.takenCourses.includes('CMPT379'));
 assert.ok(after.takenCourses.includes('MATH152'));
 assert.deepEqual([...errors,...planner.errors],[]);
});

test('CourSys restores rows when startup settings stall and applies a late filter',async t=>{
 const html='<table id="courses"><thead><tr><th>Course</th></tr></thead><tbody><tr><td>CMPT 120</td></tr><tr><td>CMPT 225</td></tr></tbody></table>';
 const {page,errors}=await mockPage(browser,'browse/',{},html,'https://coursys.sfu.ca');
 t.after(()=>page.close());
 await page.addStyleTag({path:path.join(ROOT,'sites/coursys-taken-start.css')});
 await modules(page,[]);
 await page.evaluate(()=>{
  SFUSettingsStorage.readTakenCodes=()=>new Promise(resolve=>window.resolveFilter=resolve);
 });
 await modules(page,['sites/coursys-taken-start.js']);
 const first=page.locator('#courses tbody tr').first();
 assert.equal(await first.isVisible(),false);
 await first.waitFor({state:'visible',timeout:2500});
 await page.evaluate(()=>resolveFilter({takenCourses:['CMPT120']}));
 await first.waitFor({state:'hidden',timeout:1500});
 assert.ok(await page.locator('#courses tbody tr').last().isVisible());
 assert.deepEqual(errors,[]);
});

test('R menu prerequisite tree pages, filters and refocuses without changing the ranking', async t => {
 const html = '<div id="flip_area"><div class="course_box"><h4 class="course_title">CMPT 225</h4></div></div>';
 const seed = {[K+'course-professor-rankings-v19-instructor-forecast:CMPT225:overall']:{
  savedAt:Date.now(),data:{professors:[],fullData:true,rankingScope:'overall'}
 }};
 seed[K+'settings'] = {takenCourseSemesters:[{termId:'2026-fall',courseRecords:[
  {course:'CMPT125',grade:'A'}, {course:'CMPT225',grade:'B'}, {course:'CMPT129',grade:'F'},
  {course:'CMPT135',grade:'IP'}, {course:'CMPT275',status:'Transfer'}, {course:'CMPT276',status:'Planned'}
 ]}]};
 const {page,errors} = await mockPage(browser,'term.html',seed,html,'https://myschedule.erp.sfu.ca');
 t.after(()=>page.close());
 page.setDefaultTimeout(5000);
 await page.evaluate(()=>{
  const send = chrome.runtime.sendMessage;
  chrome.runtime.sendMessage = (message, callback) => {
   const number = message.url?.match(/\/courses\/cmpt\/(\d+)\.html$/)?.[1];
   const rule = {129:'CMPT 120',213:'CMPT 225 with a minimum grade of C-',276:'CMPT 225 with a minimum grade of A'}[number];
   if (!rule) return send(message,callback);
   const response = {status:200,responseText:'<main><h1>CMPT '+number+'</h1><p>Prerequisite: '+rule+'</p></main>'};
   callback?.(response);
   return Promise.resolve(response);
  };
 });
 await page.addStyleTag({path:path.join(ROOT,'course-insights.css')});
 await modules(page,['modules/course-data.js','modules/course-insights.js','modules/prerequisites.js',
  'data/prerequisite-tree.js','modules/prerequisite-tree.js','ui/snapshot-frame.js','content.js']);
 await page.locator('.sfu-course-r-pill').click();
 const tree = page.locator('.sfu-tree');
 assert.equal(await tree.locator('summary').count(), 0);
 await tree.getByRole('heading', {name:'Course Prerequisite Tree'}).click();
 await tree.locator('.tree-center').waitFor();
 assert.equal(await tree.locator('.tree-right .tree-node').count(),3);
 assert.equal(await tree.locator('.tree-left .tree-node').count(),3);
 await tree.locator('.tree-status[data-state="met"]').first().waitFor();
 const status = code => tree.locator('[data-tree-course="'+code+'"] .tree-status');
 await status('CMPT276').filter({hasText:'Not yet'}).waitFor();
 assert.equal(await status('CMPT213').textContent(),'Can take');
 assert.equal(await status('CMPT276').textContent(),'Not yet');
 assert.equal(await status('CMPT225').textContent(),'Passed');
 assert.equal(await status('CMPT135').textContent(),'In progress');
 assert.equal(await tree.locator('a').count(),0);
 const search = await tree.getByRole('searchbox').boundingBox();
 assert.ok(search.width <= 220 && search.height <= 24);
 const passed = () => tree.locator('.tree-passed strong').allTextContents();
 assert.deepEqual(await passed(),['CMPT 125','CMPT 225','CMPT 275']);
 assert.equal(await tree.locator('.tree-stack path').count(),6);
 await tree.getByRole('button',{name:'Next Leads to'}).click();
 assert.equal(await tree.locator('.tree-right .tree-pager span').textContent(),'4–6');
 await tree.getByRole('searchbox').fill('cmpt 379');
 assert.equal(await tree.locator('.tree-stack path').count(),1);
 await status('CMPT379').filter({hasText:'Review'}).waitFor();
 await tree.locator('.tree-right .tree-node').click();
 assert.equal(await tree.locator('.tree-center strong').textContent(),'CMPT 379');
 await tree.getByRole('button',{name:'Back to CMPT 225'}).click();
 assert.equal(await tree.locator('.tree-center strong').textContent(),'CMPT 225');
 assert.deepEqual(await passed(),['CMPT 125','CMPT 225','CMPT 275']);
 await page.setViewportSize({width:360,height:740});
 await tree.getByRole('searchbox').fill('CMPT 12');
 assert.equal(await tree.locator('.tree-left path').count(),2);
 assert.ok(await tree.evaluate(node=>node.scrollWidth<=node.clientWidth));
 assert.deepEqual(errors,[]);
});
