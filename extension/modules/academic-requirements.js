"use strict";
(() => {
  const D = window.SFUCourseData;
  if (!D) return;
  const KEY = 'course-rmp-helper-v2:academic-requirements';
  const SETTINGS = 'course-rmp-helper-v2:settings';
  const PAUSED = 'course-rmp-helper-v2:academic-auto-sync-paused';
  function parseDocument(doc) {
    const requirements = [];
    for (const block of doc.querySelectorAll('[id^="win0divDERIVED_SAA_DPR_GROUPBOX3$"]')) {
      const title = D.clean(block.querySelector('[id^="win0divDERIVED_SAA_DPR_GROUPBOX3GP$"]')?.textContent);
      if (!title) continue;
      const description = D.clean(block.querySelector('[id^="win0divDERIVED_SAA_DPR_SAA_DESCRLONG_05$"]')?.textContent);
      const text = D.clean(block.textContent);
      const metrics = text.match(/(Units|Courses):\s*([\d.]+)\s*required,\s*([\d.]+)\s*taken,\s*([\d.]+)\s*needed/i);
      const applied = parseCourses(block);
      requirements.push({ title, description, requiredCourses: D.references(title + ' ' + description), reportedStatus: /^Not Satisfied/i.test(description) ? 'remaining' : /^Satisfied/i.test(description) ? 'reported-satisfied' : 'review',
        status: /^Not Satisfied/i.test(description) ? 'remaining' : applied.some(r => D.status(r) === 'in-progress') ? 'in-progress' : /^Satisfied/i.test(description) ? 'reported-satisfied' : 'review',
        metric: metrics ? { type: metrics[1].toLowerCase(), required: Number(metrics[2]), applied: Number(metrics[3]), remaining: Number(metrics[4]) } : null,
        appliedCourses: applied });
    }
    const courses = parseCourses(doc);
    const programTitles = [...doc.querySelectorAll('[id^="win0divDERIVED_SAA_DPR_GROUPBOX1GP$"]')].map(e => D.clean(e.textContent)).filter(t => /major|minor|honours|degree|bachelor/i.test(t));
    return { schemaVersion: 'sfu-academic-requirements/v1', importedAt: new Date().toISOString(), generatedAt: D.clean(doc.querySelector('[id="SAA_ADB_REPORT_SAA_RPT_DTTM_STAMP"]')?.textContent), programTitles,
      requirements, courses, note: 'Official report snapshot. SFU may include in-progress courses in its satisfied/applied totals. Only expanded, loaded rows are captured.' };
  }
  function parseCourses(root) {
    const records = new Map();
    for (const el of root.querySelectorAll('[id^="CRSE_NAME$"]')) {
      const row = el.closest('tr');
      if (!row) continue;
      const rawCourse = D.clean(el.textContent);
      const course = D.code(rawCourse) || rawCourse;
      const termText = D.clean(row.querySelector('[id^="CRSE_WHEN$"], [id^="CRSE_TERM$"]')?.textContent);
      const term = termText.match(/(20\d{2})\s*(Spring|Summer|Fall)/i);
      if (!course || !term) continue; // Candidate course lists are not completed credit.
      const grade = D.clean(row.querySelector('[id^="SAA_ACRSE_AVLVW_CRSE_GRADE_OFF$"], [id*="SSR_GRADE_LONG$"]')?.textContent).toUpperCase();
      const alt = [...row.querySelectorAll('img[alt]')].map(e => e.alt).join(' ');
      const status = /transfer/i.test(alt) ? 'Transfer' : /plan/i.test(alt) ? 'Planned' : /progress|enrolled/i.test(alt) ? 'In Progress' : grade || /taken|graded/i.test(alt) ? 'Taken' : 'In Progress';
      const title = D.clean(row.querySelector('[id^="CRSE_DESCR$"]')?.textContent);
      const credits = D.units(D.clean(row.querySelector('[id^="CRSE_UNITS$"]')?.textContent));
      const wqbNode=row.querySelector('[id^="SFU_DERIVED_AA_SFU_WQB_DESCR$"]');
      const wqb = D.designations(wqbNode?.textContent);
      const record = { course, rawCourse, title, credits, grade, status, wqb, wqbVerified:Boolean(wqbNode),wqbSource:'academic-requirements-import', reportStatusLabel: alt, termId: `${term[1]}-${term[2].toLowerCase()}`, termLabel: `${term[2]} ${term[1]}`, source: 'academic-requirements-import' };
      records.set(`${record.termId}|${course}`, record);
    }
    return [...records.values()];
  }
  function parseHtml(html) {
    const outer = new DOMParser().parseFromString(html, 'text/html');
    const inner = outer.querySelector('iframe[srcdoc]');
    return parseDocument(inner ? new DOMParser().parseFromString(inner.getAttribute('srcdoc'), 'text/html') : outer);
  }
  function mergeSnapshots(previous,incoming){
    const titles=s=>[...(s?.programTitles || [])].map(t=>D.clean(t).toLowerCase()).sort().join('|');
    if(!previous||!titles(incoming)||titles(previous)!==titles(incoming))return incoming;
    const requirements=new Map((previous.requirements || []).map(r=>[r.title,r]));
    for(const r of incoming.requirements || [])if(r.description||r.metric||r.appliedCourses?.length||!requirements.has(r.title))requirements.set(r.title,r);
    const courses=new Map((previous.courses || []).map(r=>[`${r.termId}|${r.course}`,r]));
    for(const r of incoming.courses || []){const id=`${r.termId}|${r.course}`,old=courses.get(id),next={...old,...r};if(old?.wqbVerified&&!r.wqbVerified){next.wqb=old.wqb;next.wqbVerified=true;next.wqbSource=old.wqbSource;}if(old?.grade&&!r.grade){next.grade=old.grade;next.status=old.status;}if(r.credits==null&&old?.credits!=null)next.credits=old.credits;courses.set(id,next);}
    return {...incoming,requirements:[...requirements.values()],courses:[...courses.values()]};
  }
  function fingerprint(snapshot){return JSON.stringify({...snapshot,importedAt:undefined});}
  async function sync(snapshot){
    if(!snapshot?.courses?.length||!snapshot.programTitles?.length)return;
    const stored=await SFUSettingsStorage.get([SETTINGS,KEY]);if(stored[SETTINGS]?.helperEnabled===false)return;
    const merged=mergeSnapshots(stored[KEY],snapshot),settings=stored[SETTINGS] || {},byAttempt=new Map(merged.courses.filter(r=>r.wqbVerified).map(r=>[`${r.termId}|${r.course}`,r]));
    const semesters=(settings.takenCourseSemesters || []).map(s=>({...s,courseRecords:(s.courseRecords || []).map(r=>{const official=byAttempt.get(`${s.termId}|${D.code(r)}`);return official?{...r,wqb:official.wqb,wqbVerified:true,wqbSource:'academic-requirements-import'}:r;})}));
    const writes={};if(fingerprint(merged)!==fingerprint(stored[KEY]))writes[KEY]=merged;
    if(JSON.stringify(semesters)!==JSON.stringify(settings.takenCourseSemesters || []))writes[SETTINGS]={...settings,takenCourseSemesters:semesters};
    if(Object.keys(writes).length)await SFUSettingsStorage.set(writes, { automatic: true });
    return merged;
  }
  async function save(snapshot) {
    if (!snapshot?.requirements?.length) throw new Error('No loaded Academic Requirements found. Expand the report sections and save the page again.');
    const stored = await SFUSettingsStorage.get([SETTINGS,KEY]);
    snapshot=mergeSnapshots(stored[KEY],snapshot);
    const settings = { ...(stored[SETTINGS] || {}) };
    const semesters = [...(settings.takenCourseSemesters || [])].map(s => ({ ...s, courses: [...(s.courses || [])], courseRecords: [...(s.courseRecords || [])] }));
    const details = { ...(settings.takenCourseDetails || {}) }, credits = { ...(settings.takenCourseCreditCatalog || {}) };
    for (const record of snapshot.courses) {
      details[record.course] = { ...details[record.course], title: record.title, wqb: record.wqb };
      if (record.credits > 0) credits[record.course] = record.credits;
      if (/X99$/.test(record.course) || !D.code(record.course)) continue; // Foundations are retained in the snapshot, not normal GPA credit.
      let semester = semesters.find(s => s.termId === record.termId);
      if (!semester) { semester = { termId: record.termId, label: record.termLabel, courses: [], courseRecords: [] }; semesters.push(semester); }
      semester.courses = [...new Set([...semester.courses, record.course])];
      const old = semester.courseRecords.find(r => D.code(r) === record.course);
      const next = { ...old, ...record, updatedAt: snapshot.importedAt };
      // An older APR snapshot must not erase an already recorded final grade.
      if (old?.grade && !record.grade) { next.grade = old.grade; next.status = old.status; }
      semester.courseRecords = [...semester.courseRecords.filter(r => D.code(r) !== record.course), next];
    }
    settings.takenCourseSemesters = semesters;
    settings.takenCourseDetails = details; settings.takenCourseCreditCatalog = credits;
    settings.takenCourses = [...new Set([...(settings.takenCourses || []), ...snapshot.courses.filter(r => !/X99$/.test(r.course) && D.code(r.course)).map(r => r.course)])];
    await SFUSettingsStorage.set({ [SETTINGS]: settings, [KEY]: snapshot });
    return snapshot;
  }
  async function mount() {
    if (!document.querySelector('[id^="win0divDERIVED_SAA_DPR_GROUPBOX3$"]')) return;
    const current = await SFUSettingsStorage.get(SETTINGS);
    if (current[SETTINGS]?.helperEnabled === false) return;
    if (!(await chrome.storage.local.get(PAUSED))[PAUSED]) await sync(parseDocument(document));
    if(document.getElementById('sfu-save-apr'))return;
    const box = document.createElement('aside');box.id = 'sfu-save-apr';box.className = 'sfu-program-panel';box.dataset.sfuHelperUi = 'true';
    const title = document.createElement('strong');title.textContent = 'Use this report in your program tracker';
    const note = document.createElement('p');note.textContent = 'Expanded report rows automatically sync official WQB designations and requirement allocations. Use the button to import all loaded course attempts. Existing planner grades are preserved during WQB sync.';
    const button = document.createElement('button');button.type = 'button';button.textContent = 'Save report & import courses';
    const status = document.createElement('span');status.setAttribute('role','status');
    button.onclick = async () => { button.disabled = true; try {const snapshot = await save(parseDocument(document));await chrome.storage.local.remove(PAUSED);status.textContent = `Saved ${snapshot.requirements.length} checks and ${snapshot.courses.length} course attempts.`;} catch(e){status.textContent = e.message;} finally{button.disabled = false;} };
    box.append(title,note,button,status);document.body.prepend(box);
  }
  window.SFUAcademicRequirements = Object.freeze({ KEY, parseDocument, parseCourses, parseHtml, mergeSnapshots, sync, save, mount });
  if (typeof chrome !== 'undefined' && chrome.storage?.local && /(?:sims\.erp|go)\.sfu\.ca$/.test(location.hostname)) {
    mount().catch(()=>{});let timer;new MutationObserver(() => {clearTimeout(timer);timer = setTimeout(()=>mount().catch(()=>{}),300);}).observe(document.body,{childList:true,subtree:true});
    chrome.storage.onChanged?.addListener(changes=>{if(changes[SETTINGS]){document.getElementById('sfu-save-apr')?.remove();mount().catch(()=>{});}});
  }
})();
