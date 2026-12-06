"use strict";
(() => {
  const D=window.SFUCourseData;
  function applies(model,snapshot){const title=D.clean(model?.title).toLowerCase().replace(/[^a-z0-9 ]/g,'');return Boolean(title&&snapshot?.programTitles?.some(t=>D.clean(t).toLowerCase().replace(/[^a-z0-9 ]/g,'').includes(title)));}
  function approvedMappings(model,snapshot){
    const mappings={};if(!applies(model,snapshot))return mappings;
    const R=window.SFUCourseRelations || {};
    for(const group of model.groups){
      if(group.mode!=='all'||group.slots.some(s=>s.length!==1))continue;
      const expected=group.slots.map(s=>s[0].course),sorted=[...new Set(expected)].sort();
      const report=snapshot.requirements?.find(r=>r.reportedStatus==='reported-satisfied'&&r.metric?.type==='courses'&&r.metric.required===expected.length&&r.metric.applied>=expected.length&&r.requiredCourses?.length===sorted.length&&[...r.requiredCourses].sort().every((c,i)=>c===sorted[i]));
      if(!report)continue;
      const applied=[...new Set((report.appliedCourses||[]).map(r=>D.code(r.course)).filter(Boolean))];
      const missing=expected.filter(c=>!applied.includes(c)),extra=applied.filter(c=>!expected.includes(c));
      if(missing.length===1&&extra.length){mappings[missing[0]]={source:extra[0],sources:extra,reason:'Approved course combination in saved Academic Requirements for this program',reportTitle:report.title};continue;}
      if(missing.length!==extra.length)continue;
      for(const required of missing){
        const candidates=extra.filter(c=>(R.excluded?.[required]||[]).includes(c)&&(R.excluded?.[c]||[]).includes(required));
        const source=missing.length===1&&extra.length===1?extra[0]:candidates.length===1&&missing.filter(c=>(R.excluded?.[c]||[]).includes(candidates[0])&&(R.excluded?.[candidates[0]]||[]).includes(c)).length===1?candidates[0]:null;
        if(source)mappings[required]={source,reason:'Approved in saved Academic Requirements for this program',reportTitle:report.title};
      }
    }
    return mappings;
  }
  function resolve(course,records,mappings={}){
    const direct=D.courseState(course,records);if(direct.state==='completed')return direct;
    const R=window.SFUCourseRelations||{};
    const candidates=[];
    if(mappings[course])candidates.push(mappings[course]);
    for(const other of [...(R.identical?.[course]||[]),...Object.keys(R.identical||{}).filter(c=>R.identical[c].includes(course))])candidates.push({source:other,reason:'Official calendar: identical course'});
    for(const evidence of candidates){
      const sources=evidence.sources || [evidence.source],results=sources.map(source=>D.courseState(source,records));
      if(results.every(r=>['completed','in-progress','planned'].includes(r.state))){
        const state=results.every(r=>r.state==='completed')?'completed':results.some(r=>r.state==='planned')?'planned':'in-progress';
        return {...results[0],state,equivalent:evidence.source,equivalents:sources,equivalentRecords:results.map(r=>r.record),evidence:evidence.reason};
      }
    }
    // An approved combination must be completed in full; one overlapping part
    // cannot replace that combination via the calendar fallback.
    if(mappings[course])return direct;
    const possible=(R.excluded?.[course]||[]).filter(c=>(R.excluded?.[c]||[]).includes(course)).map(c=>({course:c,...D.courseState(c,records)})).find(r=>r.state==='completed');
    if(possible)return {state:'completed',record:possible.record,equivalent:possible.course,equivalents:[possible.course],equivalentRecords:[possible.record],calendarEquivalent:true,evidence:'Counted via the reciprocal credit relationship in the course calendar. Program-specific approval has not been verified in Academic Requirements.'};
    return direct;
  }
  window.SFUCourseEquivalents=Object.freeze({applies,approvedMappings,resolve});
})();
