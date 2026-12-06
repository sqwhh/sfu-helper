"use strict";
(() => {
  const D = window.SFUCourseData;
  if (!D) return;
  const SETTINGS = 'course-rmp-helper-v2:settings';
  const PREFS = 'course-rmp-helper-v2:program-progress-preferences';
  const LABELS = { completed: 'Completed', 'in-progress': 'In progress', planned: 'Planned', unknown: 'Grade/status missing', 'not-completed': 'Not passed', remaining: 'Remaining', review: 'Review condition' };
  const number = value => ({ one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15 }[String(value).toLowerCase()] || Number(value));
  const gradeValue = grade => ({ 'A+': 4.33, A: 4, 'A-': 3.67, 'B+': 3.33, B: 3, 'B-': 2.67, 'C+': 2.33, C: 2, 'C-': 1.67, D: 1, F: 0 }[D.clean(grade).toUpperCase()]);
  // Saved SingleFile pages can already contain helper annotations. Never feed
  // those badges back into calendar headings, stream keys or instructions.
  function calendarText(node) {
    const copy = node.cloneNode(true);
    copy.querySelectorAll('[data-sfu-helper-ui],.sfu-program-course-status,.sfu-program-group-status,.sfu-program-section-status,.sfu-program-path-status,.sfu-wqb-status,.sfu-wqb-designations').forEach(n => n.remove());
    return D.clean(copy.textContent);
  }
  function courseOptions(node) {
    const links = [...node.querySelectorAll('a.course-link')];
    const elements = links.length ? links : [node];
    const seen = new Set();
    return elements.flatMap(element => D.codes(element.textContent).map(course => {
      if (seen.has(course)) return null; seen.add(course);
      const title = D.clean(element.querySelector('.course-title')?.textContent);
      const credits = D.units(D.clean(element.querySelector('.units')?.textContent).replace(/[()]/g, ''));
      const header = node.cloneNode(true); header.querySelectorAll('.course-description,.sfu-program-course-status,.sfu-wqb-designations').forEach(n => n.remove());
      const conditional = /\*|\^/.test(header.textContent) || Boolean(node.querySelector('[title*="approval"], [title*="completed at"]'));
      return { course, title, credits, conditional };
    })).filter(Boolean);
  }
  function selectionFor(path) {
    const credential = path.find(t => /\b(?:BA|BSc|BEd|BFA|BASc) Credential/i.test(t));
    const streamHeading = [...path].reverse().find(t => /\bStream\b/i.test(t));
    const stream = streamHeading?.replace(/^Additional\s+(?:Lower|Upper)\s+Division\s+Requirements\s+for\s+/i,'').replace(/\s+(?:Lower|Upper) Division Requirements.*$/i, '').trim();
    const areaIndex = path.findIndex(t => /^(?:Areas? of Concentration|Concentrations|Concentration Requirements)$/i.test(t));
    const areaChild=areaIndex>=0?path[areaIndex+1]:null;
    const concentration = areaIndex >= 0 ? /Concentrations/i.test(areaChild || '') ? path[areaIndex+2] : /^Table\b|^Other Courses|Approval|Permission/i.test(areaChild || '') ? null : areaChild : [...path].reverse().find(t => /\bConcentration$|^Concentration in\b/i.test(t) && !/^Area/.test(t));
    if (concentration) return { family: 'Concentration', key: stream ? `${stream} / ${concentration}` : concentration, label: concentration, requires: [credential, stream].filter(Boolean) };
    if (stream) return { family: 'Stream', key: stream, label: stream, requires: [credential].filter(Boolean) };
    const general=[...path].reverse().find(t=>/\bGeneral Program$/i.test(t));
    if(general)return {family:'Stream',key:general,label:general};
    const named=[...path].reverse().find(t=>/\b(?:Speciali[sz]ation|Option|Track)\b/i.test(t)&&!/^Admission|^Minimum Grade/i.test(t));
    if(named)return {family:/option/i.test(named)?'Option':/track/i.test(named)?'Track':'Specialization',key:named,label:named,requires:[credential].filter(Boolean)};
    if (credential) return { family: 'Credential', key: credential, label: credential };
    return null;
  }
  function selectionActive(selection, selections) {
    return !selection || Boolean(selections[selection.key]) && (selection.requires || []).every(key => selections[key]);
  }
  function parseProgram(doc) {
    const root = doc.querySelector('.main, main');
    const titleNode = root?.querySelector('h1');
    const title = titleNode ? calendarText(titleNode) : '';
    if (!root || !title) return null;
    const groups = [], checks = [], headings = [];
    let active = false, intro = '', introNode = null, group = null, mergeNext = false;
    const pushGroup = () => {
      if (group?.slots.length) {
        if(group.mode === 'choose' && group.target > group.slots.length) {
          if(/\bincluding\b/i.test(group.instruction)) {group.mode='all';group.target=null;}
          else {group.reference=true;group.notes.push('This list is incomplete for automatic counting. Verify its full selection rule in the calendar.');}
        }
        groups.push(group);
      }
      group = null;
    };
    const children = [...root.children];
    for (const node of children) {
      if (node.id === 'sfu-program-progress') continue;
      const text = calendarText(node);
      if (/^H[234]$/.test(node.tagName)) {
        pushGroup(); const level = Number(node.tagName[1]);
        while (headings.length && headings[headings.length - 1].level >= level) headings.pop();
        headings.push({ level, text, node }); intro = ''; introNode = null; mergeNext = false;
        if (/Program Requirements|^Degree Requirements|^Honours Requirements|(?:Lower|Upper) Division Requirements/i.test(text)) active = true;
        continue;
      }
      if (!active && text && node.matches('p,ul') && /Grade|Graduation|Continu|Co-operative|Residency/i.test(headings.map(h=>h.text).join(' '))) {
        checks.push({ path: headings.map(h=>h.text).join(' / '), text });
      }
      if (!active || !text || node.matches('script,style,.above-main,.below-main,.back-to-top')) continue;
      const path = headings.map(h => h.text);
      if (node.matches('.course')) {
        const options = courseOptions(node);
        if (!options.length) continue;
        if (!group) {
          if(!intro&&/\b(?:choose|select)\b/i.test(path[path.length-1] || ''))intro=path[path.length-1];
          const choiceIntro=intro.replace(/students who choose .{0,160}?(?:will\s+)?complete\s*/i,'');
          const count = intro.match(/\b(one|two|three|four|five|six|seven|eight|nine|ten|\d+)\*?\s+(?:\([^)]+\)\s+)?(?:additional\s+)?(?:(?:upper division|lower division|core|stream|techniques|organismal|applied)\s+)?(?:of|(?:courses?|electives?)(?:\s+(?:selected|chosen))?\s+(?:from|below))/i) || intro.match(/\b(?:choose|select)\s+(?:at least\s+)?(one|two|three|four|five|six|seven|eight|nine|ten|\d+)\b/i);
          const unitMatch = intro.match(/\b(one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|\d+)\s+(?:upper division\s+)?units?\s+(?:(?:selected|chosen)\s+)?(?:from|of)/i);
          const ambiguous = /\b(?:select|choose|chosen|selected)\b/i.test(choiceIntro) && !count && !unitMatch && !/all of|both of/i.test(intro);
          const reference = ambiguous || /Table [IVX]+|Areas of Concentration/i.test(path.join(' / ')) || /recommended|may (?:select|choose|complete)|following courses are recommended/i.test(intro);
          group = { id: `group-${groups.length}`, path: path.join(' / '), heading: path[path.length - 1], instruction: intro || 'Complete the listed courses', mode: unitMatch ? 'units' : count ? 'choose' : 'all', target: unitMatch ? number(unitMatch[1]) : count ? number(count[1]) : null, reference,
            selection: selectionFor(path), introNode, headingNodes: headings.map(h=>h.node), slots: [], notes: [] };
        }
        if (mergeNext && group.slots.length) group.slots[group.slots.length - 1].push(...options);
        else group.slots.push(options);
        mergeNext = false;
        continue;
      }
      if (node.matches('.footnote')) { if (group) group.notes.push(text); continue; }
      if (node.tagName === 'P' && /^or\s*$/i.test(text)) { mergeNext = true; continue; }
      if (!node.matches('p,ul,ol,table,.alternate')) continue;
      pushGroup();intro = text; introNode = node;
      // Compound unit/residency/GPA rules stay visible and cannot turn green
      // just because a nearby list of course codes was matched.
      const simple = /^(?:(?:students\s+)?(?:must\s+)?complete\s+|and\s+|plus\s+)?(?:(?:at least\s+)?(?:one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s+of|all of|both of)\W*$/i.test(text);
      if (!simple && /must|required|requirement|minimum|at least|complete|permission|approval|GPA|residen|breadth|WQB/i.test(text) &&
          !/^students complete all of$/i.test(text)) checks.push({ path: path.join(' / '), text, selection: selectionFor(path) });
    }
    pushGroup();
    const constraints = [...root.querySelectorAll('p')].filter(p=>!p.closest('.admission-requirements')).map(p=>D.clean(p.textContent)).flatMap(text=>{
      const match = text.match(/(?:minimum\s+(?:grade\s+(?:of\s+)?)?|grade\s+of\s+)(A[+-]?|B[+-]?|C[+-]?|D)(?=[\s.,(])/i);
      if(!match || !/required courses|lower division requirement|core course/i.test(text)) return [];
      return [{ minimum: match[1].toUpperCase(), lowerOrCore: /lower division|core course/i.test(text), text }];
    });
    for(const group of groups){const applicable=constraints.filter(c=>!c.lowerOrCore || /Lower Division|Core Course/i.test(group.path));if(applicable.length)group.minimumGrade=applicable.sort((a,b)=>gradeValue(b.minimum)-gradeValue(a.minimum))[0].minimum;}
    if (!groups.length && !checks.length) checks.push({ path: title, text: 'This page does not publish a standalone requirement list. Follow its linked program/option pages and consult the saved official report; no course completion is inferred.' });
    return { title, credential: D.clean(root.querySelector('.credential')?.textContent), calendar: D.clean(root.querySelector('.program-header')?.textContent), groups, checks, root };
  }
  function evaluateGroup(group, records, snapshot) {
    const target = group.mode === 'all' ? group.slots.length : group.target;
    const matched = [], progressing = [], planned = [], unknown = [], remaining = [];
    let conditional = false, creditMissing = false;
    const used = new Set();
    const slots=group.slots.map(options=>options.map(option => {
        const result = { option, ...D.courseState(option.course, records) };
        if(group.minimumGrade && result.state === 'completed') {
          const eligible = records.find(r=>r.course===option.course && r.completion==='completed' && gradeValue(r.grade)>=gradeValue(group.minimumGrade));
          if(eligible) result.record=eligible;
          else if(gradeValue(result.record?.grade) != null) result.state='not-completed';
          else result.minimumGradeUnverified=true;
        }
        return result;
      }));
    // Prefer a directly passed, unconditional choice over a substitution. Once
    // a choice is satisfied, unused alternatives cannot add review conditions.
    const preference=s=>s.state!=='completed'?10:(s.option.conditional||s.minimumGradeUnverified?4:0)+(s.record?.programEquivalent?1:0);
    if(group.mode!=='all')slots.sort((a,b)=>Math.min(...a.map(preference))-Math.min(...b.map(preference)));
    for (const states of slots) {
      const sources = item => item.record?.programSources || [item.option.course];
      const selected = ['completed', 'in-progress', 'planned', 'unknown', 'not-completed', 'remaining'].flatMap(state => states.filter(s => s.state === state && !sources(s).some(c=>used.has(c))))[0];
      if (!selected) continue;
      const item = { ...selected, credits: selected.record?.credits ?? selected.option.credits };
      if (group.mode === 'units' && item.state === 'completed' && item.record?.credits == null) creditMissing = true;
      if (item.state === 'completed') { matched.push(item);sources(item).forEach(c=>used.add(c));conditional ||= item.option.conditional || item.minimumGradeUnverified; }
      else if (item.state === 'in-progress') progressing.push(item);
      else if (item.state === 'planned') planned.push(item);
      else if (item.state === 'unknown') unknown.push(item);
      else remaining.push(item);
      if(group.mode!=='all' && (group.mode==='units'?matched.reduce((sum,r)=>sum+(r.credits||0),0):matched.length)>=target)break;
    }
    const quantity = items => group.mode === 'units' ? items.reduce((sum,item) => {if (item.credits == null) creditMissing = true;return sum + (item.credits || 0);},0) : items.length;
    let completed = quantity(matched), inProgress = quantity(progressing);
    const plannedCount = quantity(planned);
    let state = completed >= target ? conditional || creditMissing ? 'review' : 'completed' : completed + inProgress >= target ? 'in-progress' : 'remaining';
    const required = [...new Set(group.slots.flatMap(options => options.map(o => o.course)))].sort();
    const official = snapshot?.requirements?.find(r => r.metric?.type === 'courses' && r.metric.required === target && r.requiredCourses?.length === required.length && [...r.requiredCourses].sort().every((c,i) => c === required[i]));
    if (official?.reportedStatus === 'reported-satisfied') {
      completed = Math.max(completed, Math.min(target, new Set((official.appliedCourses || []).filter(r => D.status(r) === 'completed').map(r => r.course)).size));
      inProgress = Math.max(inProgress, Math.min(Math.max(0,target-completed), new Set((official.appliedCourses || []).filter(r => D.status(r) === 'in-progress').map(r => r.course)).size));
      if (official.status === 'in-progress') state = 'in-progress';
      else if (official.appliedCourses?.length && official.appliedCourses.every(r => D.status(r) === 'completed')) state = 'completed';
    }
    return { state, target, completed, inProgress, planned: plannedCount, needed: Math.max(0,target-completed), matched, progressing, unknown, remaining, conditional, official, equivalent:matched.some(item=>item.record?.programEquivalent) };
  }
  function el(tag, text, className) { const node = document.createElement(tag);if (text != null) node.textContent = text;if(className) node.className=className;return node; }
  function activeGroup(group, selections) { return !group.reference && selectionActive(group.selection, selections); }
  function uniqueCredits(records, state) {
    const byCode = new Map(); for(const record of records.filter(r => r.completion === state)) byCode.set(record.course, Math.max(byCode.get(record.course) || 0, record.credits || 0));
    return [...byCode.values()].reduce((a,b) => a+b,0);
  }
  function annotate(model, records, snapshot) {
    const E=window.SFUCourseEquivalents;
    const mappings=E?.approvedMappings(model,snapshot) || {};
    for (const node of model.root.querySelectorAll('.course')) {
      node.classList.remove('sfu-taken-course-hidden');delete node.dataset.sfuTakenCourseHidden;
      delete node.dataset.sfuProgramEquivalent;
      node.querySelectorAll('.sfu-program-course-status').forEach(n=>n.remove());
      const options=courseOptions(node);
      const rank=['completed','in-progress','planned','review','unknown','not-completed','remaining'];
      const states=options.map(o=>({...E.resolve(o.course,records,mappings),option:o})).sort((a,b)=>rank.indexOf(a.state)-rank.indexOf(b.state));
      const best=states[0];if(!best)continue;
      const minimum=model.groups.find(g=>g.minimumGrade&&g.slots.some(slot=>slot.some(o=>o.course===best.option.course)))?.minimumGrade;
      if(best.state==='completed'&&minimum){const grades=(best.equivalentRecords || [best.record]).map(r=>gradeValue(r?.grade));if(grades.some(g=>g==null))best.state='review';else if(Math.min(...grades)<gradeValue(minimum))best.state='not-completed';}
      node.dataset.sfuProgramState=best.state;
      const via=best.equivalent ? `equiv. ${(best.equivalents || [best.equivalent]).map(D.pretty).join(' + ')}` : '';
      const text=[options.length>1&&best.state==='completed'?'Option completed':LABELS[best.state],via,best.equivalent?'':best.record?.grade,best.equivalent?'':best.record?.termLabel].filter(Boolean).join(' · ');
      const badge=el('span',text,'sfu-program-course-status');badge.dataset.state=best.state;
      if(best.equivalent&&best.state==='completed'){node.dataset.sfuProgramEquivalent='true';badge.dataset.equivalent='true';}
      badge.title=[best.evidence || 'Status from your saved course history',best.record?.grade,best.record?.termLabel].filter(Boolean).join(' · ');
      node.append(badge);
    }
    // Completing one permitted alternative satisfies the choice, not every course.
    for(const group of model.groups.filter(g=>g.mode==='choose')){
      const candidates=group.slots.flatMap(s=>s).filter(o=>!o.conditional).map(o=>E.resolve(o.course,records,mappings)).filter(r=>!group.minimumGrade || (r.equivalentRecords || [r.record]).every(record=>gradeValue(record?.grade)>=gradeValue(group.minimumGrade)));
      if(new Set(candidates.filter(r=>r.state==='completed').map(r=>r.record?.course)).size<group.target)continue;
      for(const node of model.root.querySelectorAll('.course')){
        if(!['remaining','review'].includes(node.dataset.sfuProgramState))continue;
        const options=courseOptions(node);if(!options.some(o=>group.slots.some(s=>s.some(p=>p.course===o.course))))continue;
        const badge=node.querySelector('.sfu-program-course-status');badge.textContent='Choice already satisfied';badge.title='The required number of alternatives in this course list is already completed. This course itself has not been taken.';badge.dataset.state='alternative';node.dataset.sfuProgramState='alternative';
      }
    }
  }
  function annotateSections(model, records, snapshot) {
    const E=window.SFUCourseEquivalents, mappings=E.approvedMappings(model,snapshot);
    const projected=[...records];
    for(const course of new Set(model.groups.flatMap(g=>g.slots.flatMap(slot=>slot.map(o=>o.course))))){
      const resolved=E.resolve(course,records,mappings);
      if(resolved.equivalent && ['completed','in-progress','planned'].includes(resolved.state)) {
        const grades=(resolved.equivalentRecords || [resolved.record]).map(r=>gradeValue(r?.grade));
        const weakest=grades.some(g=>g==null)?'':(resolved.equivalentRecords || [resolved.record]).reduce((a,b)=>gradeValue(a.grade)<gradeValue(b.grade)?a:b).grade;
        const sourceRecords=resolved.equivalentRecords || [resolved.record];
        const credits=sourceRecords.every(r=>r?.credits!=null)?sourceRecords.reduce((sum,r)=>sum+r.credits,0):null;
        projected.push({...resolved.record,course,grade:weakest,credits,completion:resolved.state,programEquivalent:true,programSources:resolved.equivalents || [resolved.equivalent]});
      }
    }
    const results=model.groups.filter(g=>!g.reference).map(group=>({group,result:evaluateGroup(group,projected,null)}));
    const add=(node,result,section=false)=>{
      if(!node)return;
      const badge=el('span',result.state==='completed'?'✓ Completed':result.state==='in-progress'?'In progress':result.state==='review'?'Review condition':`${Math.min(result.completed,result.target)}/${result.target} ${section?'groups ':''}completed`,section?'sfu-program-section-status':'sfu-program-group-status');
      badge.dataset.state=result.state;
      if(result.equivalent&&result.state==='completed')badge.dataset.equivalent='true';
      badge.title=(result.equivalent?'Includes completed equivalents; yellow marks a course substitution. ':'')+(section?'Status of the listed course requirements in this section; separate GPA, residency and other conditions still apply.':'Status of this course-choice or required-course group. Planned and in-progress courses are not completed.');
      node.append(document.createTextNode(' '),badge);
    };
    for(const {group,result} of results)if(group.introNode?.tagName==='P')add(group.introNode,result);
    const headingSet=new Set(results.flatMap(r=>r.group.headingNodes || []));
    for(const heading of headingSet){
      // Program Requirements can contain mutually exclusive streams/credentials;
      // only annotate concrete section headings, not the whole degree.
      if(heading.tagName==='H2')continue;
      const children=results.filter(r=>r.group.headingNodes?.includes(heading));
      if(!children.length || children.some(r=>r.group.selection))continue;
      const target=children.length,completed=children.filter(r=>r.result.state==='completed').length;
      const state=children.every(r=>r.result.state==='completed')?'completed':children.some(r=>r.result.state==='review')?'review':children.some(r=>r.result.inProgress)?'in-progress':'remaining';
      add(heading,{state,target,completed,equivalent:children.some(r=>r.result.equivalent)},true);
    }
  }
  let mountVersion=0;
  async function mount() {
    const version=++mountVersion;
    document.getElementById('sfu-program-progress')?.remove();
    if(!/\/students\/calendar\/.*\/programs\//.test(location.pathname))return;
    const W=window.SFUWqb,stored=await chrome.storage.local.get([SETTINGS,PREFS,window.SFUAcademicRequirements.KEY,...(W?[W.KEY]:[])]);
    if(version!==mountVersion)return;
    if(stored[SETTINGS]?.helperEnabled===false){document.querySelectorAll('.sfu-program-course-status,.sfu-program-group-status,.sfu-program-section-status,.sfu-program-path-status,.sfu-wqb-status,.sfu-wqb-designations').forEach(n=>n.remove());document.querySelectorAll('[data-sfu-program-state]').forEach(n=>{delete n.dataset.sfuProgramState;delete n.dataset.sfuProgramEquivalent;});return;}
    document.querySelectorAll('.sfu-program-group-status,.sfu-program-section-status,.sfu-program-path-status,.sfu-wqb-status,.sfu-wqb-designations').forEach(n=>n.remove());
    const model=parseProgram(document);if(!model)return;
    const records=D.collect(stored[SETTINGS]||{}),snapshot=stored[window.SFUAcademicRequirements.KEY];
    annotate(model,records,snapshot);
    annotateSections(model,records,snapshot);
    window.SFUProgramUnits?.mount(model,records,snapshot,stored[PREFS] || {});
    window.SFUProgramPathways?.annotate(model,records,snapshot);
    W?.annotate(model,records,snapshot,stored[W.KEY] || {});
    if(W&&typeof fetch==='function'&&chrome.storage.local.set){
      const hydrated=await W.hydrate(stored[SETTINGS] || {},stored[W.KEY] || {});
      if(version!==mountVersion)return;
      W.annotate(model,records,snapshot,hydrated.cache);
      if(JSON.stringify(hydrated.cache)!==JSON.stringify(stored[W.KEY] || {}))await chrome.storage.local.set({[W.KEY]:hydrated.cache});
    }
  }
  window.SFUProgramProgress=Object.freeze({parseProgram,evaluateGroup,courseOptions,selectionFor,activeGroup,annotateSections,mount,uniqueCredits,calendarText});
  if(typeof chrome!=='undefined' && chrome.storage?.local && /(?:^|\.)sfu\.ca$/.test(location.hostname)){
    mount().catch(()=>{});
    chrome.storage.onChanged?.addListener(changes=>{if(changes[SETTINGS]||changes[window.SFUAcademicRequirements.KEY]||window.SFUWqb&&changes[window.SFUWqb.KEY]){document.getElementById('sfu-program-progress')?.remove();mount().catch(()=>{});}});
  }
})();
