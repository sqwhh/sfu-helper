"use strict";
(() => {
  const clean = value => String(value ?? "").replace(/\s+/g, " ").trim();
  const code = value => { const m = clean(value?.course || value?.code || value).match(/\b([A-Z]{2,5})[ ._-]*(\d{3}[A-Z]?|X99)\b/i); return m ? (m[1] + m[2]).toUpperCase() : ""; };
  const codes = value => [...clean(value).matchAll(/\b([A-Z]{2,5})[ ._-]*(\d{3}[A-Z]?|X99)\b/gi)].map(m => (m[1] + m[2]).toUpperCase()).filter(c => !/^(?:OR|AND|THE)\d/.test(c));
  function references(value) {
    const found = [...codes(value)];
    for (const match of clean(value).matchAll(/\b([A-Z]{2,5})\s+((?:\d{3}[A-Z]?|X99)(?:(?:,\s*(?:(?:or|and)\s+)?|\s+(?:or|and)\s+)(?:\d{3}[A-Z]?))*)/g)) {
      for (const number of match[2].match(/\d{3}[A-Z]?|X99/g) || []) found.push(match[1] + number);
    }
    return [...new Set(found)];
  }
  const pretty = value => code(value).replace(/^([A-Z]{2,5})(\d{3}[A-Z]?|X99)$/, "$1 $2");
  const units = value => value === "" || value == null || !Number.isFinite(Number(value)) || Number(value) < 0 ? null : Number(value);
  function designations(value) {
    const text=clean(Array.isArray(value)?value.join('/'):value), flags=[];
    if(/\b(?:W|Writing)\b/i.test(text))flags.push('W');
    if(/\b(?:Q|Quantitative)\b/i.test(text))flags.push('Q');
    const breadth=text.replace(/Social Sci(?:ences)?/gi,'Soc');
    if(/\b(?:B[- ]|Breadth[- ])/i.test(breadth))for(const [pattern,flag] of [[/\b(?:Hum|Humanities)\b/i,'B-Hum'],[/\b(?:Soc|Social)\b/i,'B-Soc'],[/\b(?:Sci|Sciences?)\b/i,'B-Sci']])if(pattern.test(breadth))flags.push(flag);
    return flags;
  }
  function calendarDesignation(text) {
    return clean(text).match(/(?:^|[.!?]\s+)((?:Writing|Quantitative|Breadth-(?:Humanities|Social Sci(?:ences)?|Sciences?))(?:\/(?:Writing|Quantitative|(?:Breadth-)?(?:Humanities|Social Sci(?:ences)?|Sciences?)))*)\.?$/i)?.[1] || '';
  }
  function status(record) {
    const grade = clean(record?.grade).toUpperCase();
    const state = clean(record?.status).toLowerCase();
    if (/^(F|FD|N|NC|WD|WE|W|AU|DE|GN)$/.test(grade)) return "not-completed";
    if (/progress|enrolled|current/.test(state) || grade === "IP") return "in-progress";
    if (/planned|future/.test(state)) return "planned";
    if (/transfer/.test(state)) return "completed";
    if (/^(A[+-]?|B[+-]?|C[+-]?|D|P|CR|S|AEG)$/.test(grade)) return "completed";
    // A bare code or an ungraded Taken record does not prove successful credit.
    return "unknown";
  }
  function collect(settings = {}) {
    const list = [];
    for (const semester of settings.takenCourseSemesters || []) {
      const map = new Map((semester.courseRecords || []).map(record => [code(record), record]));
      for (const course of semester.courses || []) if (!map.has(code(course))) map.set(code(course), { course });
      for (const [course, record] of map) if (course) list.push({
        ...(settings.takenCourseDetails?.[course] || {}), ...record, course,
        wqbSource:record.wqbSource || (Array.isArray(record.wqb)?record.source || 'saved-course-record':settings.takenCourseDetails?.[course]?.wqbSource || 'course-details'),
        credits: units(record.credits ?? settings.takenCourseCreditCatalog?.[course]),
        catalogCredits: units(settings.takenCourseDetails?.[course]?.credits),
        termId: semester.termId, termLabel: semester.label || semester.termId,
        completion: status(record)
      });
    }
    const seen = new Set(list.map(r => r.course));
    for (const value of settings.takenCourses || []) {
      const course = code(value);
      if (course && !seen.has(course)) list.push({ ...(settings.takenCourseDetails?.[course] || {}), course, status: "", completion: "unknown", termId: "", grade: "", credits: units(settings.takenCourseCreditCatalog?.[course]) });
    }
    return list;
  }
  function courseState(course, records) {
    const matches = records.filter(r => r.course === code(course));
    for (const state of ["completed", "in-progress", "planned", "unknown", "not-completed"]) {
      const record = matches.find(r => r.completion === state);
      if (record) return { state, record };
    }
    return { state: "remaining", record: null };
  }
  function parseCoursePage(doc, course, url) {
    const root = doc.querySelector('.main, main, #main_content') || doc.body;
    root.querySelectorAll('script,style').forEach(n => n.remove());
    const h1 = root.querySelector('h1');
    if (!h1 || code(h1.querySelector('.course_number')?.textContent || h1.textContent) !== code(course)) return null;
    const text = clean(root.textContent);
    if (!text.includes(pretty(course)) && !text.includes(code(course))) return null;
    const titleNode = h1.cloneNode(true); titleNode.querySelectorAll('small').forEach(n => n.remove());
    const title = clean(root.querySelector('.course-title')?.textContent || titleNode.textContent);
    const creditText = root.querySelector('.units')?.textContent || h1.textContent.match(/\((\d+(?:\.\d+)?)\)/)?.[1];
    const paragraphs = [...root.children].filter(n => n.tagName === 'P').map(p => clean(p.textContent)).filter(Boolean);
    const catalogText = paragraphs.join('\n');
    const prerequisites = catalogText.match(/(?:Prerequisite|Corequisite)[\s\S]*/i)?.[0] || '';
    const designation=calendarDesignation(catalogText),wqb=designations(designation);
    const sections = [...root.querySelectorAll('.course-sections tr.main-section')].map(row => {
      const cells = [...row.querySelectorAll('td')].map(c => clean(c.textContent));
      return { section: cells[0], instructors: cells[1], schedule: cells[2], location: cells[3] };
    });
    const period=url.match(/calendar\/(\d{4})\/(spring|summer|fall)\//);
    return { course: code(course), title, credits: units(String(creditText || '').replace(/[^\d.]/g, '')), description: catalogText, prerequisites, wqb, designation, wqbSource:'sfu-calendar', sections, calendarUrl: url, catalogYear: period?.[1] || '2026', catalogTerm: period?.[2] || 'fall', fetchedAt: new Date().toISOString() };
  }
  async function enrich(settings, onProgress = () => {}) {
    const records = collect(settings);
    const courses = [...new Set(records.map(r => r.course))];
    const details = Object.fromEntries(courses.filter(course => settings.takenCourseDetails?.[course]).map(course => [course, settings.takenCourseDetails[course]]));
    let index = 0, finished = 0;
    await Promise.all(Array.from({ length: Math.min(4, courses.length) }, async () => {
      while (index < courses.length) {
        const course = courses[index++];
        if (!details[course]?.description && !/X99$/.test(course)) {
          const parts = course.match(/^([A-Z]+)(\d{3}[A-Z]?)$/);
          const url = `https://www.sfu.ca/students/calendar/2026/fall/courses/${parts[1].toLowerCase()}/${parts[2].toLowerCase()}.html`;
          try {
            const response = await fetch(url, { signal: AbortSignal.timeout(9000), credentials: 'omit' });
            if (response.ok) {
              const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
              const found = parseCoursePage(doc, course, url);
              if (found) details[course] = { ...details[course], ...found };
            }
          } catch { /* Historical or retired courses retain the imported metadata. */ }
        }
        finished++; onProgress(finished, courses.length);
      }
    }));
    const next = { ...settings, takenCourseDetails: details };
    return { settings: next, records: collect(next), missingCatalogDetails: courses.filter(course => !details[course]?.description) };
  }
  window.SFUCourseData = Object.freeze({ clean, code, codes, references, pretty, units, status, collect, courseState, parseCoursePage, designations, calendarDesignation, enrich });
})();
