"use strict";
(() => {
  const D=window.SFUCourseData;if(!D)return;
  const KEY='course-rmp-helper-v2:wqb-course-data';
  const RULES='https://www.sfu.ca/students/calendar/2026/fall/fees-and-regulations/enrolment/WQB.html';
  const gradeValue=g=>({'A+':4.33,A:4,'A-':3.67,'B+':3.33,B:3,'B-':2.67,'C+':2.33,C:2,'C-':1.67,D:1,F:0}[D.clean(g).toUpperCase()]);
  const subject=c=>D.code(c).match(/^[A-Z]+/)?.[0] || '';
  const level=c=>Number(D.code(c).match(/\d{3}/)?.[0] || 0);
  function period(record){const text=D.clean(record.termId+' '+record.termLabel).toLowerCase(),year=text.match(/20\d{2}/)?.[0],term=text.match(/spring|winter|summer|fall/)?.[0];return year&&term?`${year}/${term==='winter'?'spring':term}`:'';}
  const section=record=>D.clean(record.section || record.sectionCode).toLowerCase().match(/^[a-z]\d{3}$/)?.[0] || '';
  const key=record=>`${period(record)}|${D.code(record)}|${section(record)}`;
  const attempt=record=>`${period(record) || D.clean(record.termId)}|${D.code(record)}`;
  function explicit(record){return record.wqbVerified || record.wqbVerified!==false&&record.source==='academic-requirements-import'&&Array.isArray(record.wqb) || D.designations(record.wqb).length&&!['sfu-calendar','sfu-course-outlines','course-details'].includes(record.wqbSource);}
  function facts(record,cache={}){
    if(explicit(record))return {wqb:D.designations(record.wqb),credits:record.credits,verified:true,source:record.wqbSource || 'saved-course-record',url:record.wqbUrl || '',period:period(record)};
    const saved=cache[key(record)] || record.wqbDetails;
    if(saved?.verified||saved?.source==='section-dependent')return saved;
    const current=window.SFUWqbCatalog?.courses?.[record.course];
    if(current)return {wqb:current.wqb,credits:current.credits,verified:period(record)===`${current.calendarYear}/${current.calendarTerm}`,source:'sfu-calendar',url:current.calendarUrl,period:`${current.calendarYear}/${current.calendarTerm}`,estimated:period(record)!==`${current.calendarYear}/${current.calendarTerm}`};
    return {wqb:D.designations(record.wqb),credits:record.credits,verified:false,source:'unavailable',estimated:true};
  }
  async function get(url,json=true){try{const response=await fetch(url,{credentials:'omit',signal:AbortSignal.timeout(7000)});return response.ok?(json?await response.json():await response.text()):null;}catch{return null;}}
  async function fetchFacts(record){
    const term=period(record),parts=D.code(record).match(/^([A-Z]+)(\d{3}[A-Z]?)$/);if(!term||!parts)return null;
    const base=`https://www.sfu.ca/bin/wcm/course-outlines?${term}/${parts[1].toLowerCase()}/${parts[2].toLowerCase()}`;
    let sections=section(record)?[{value:section(record)}]:await get(base);
    sections=Array.isArray(sections)?sections.filter(s=>!s.classType||s.classType==='e'):[];
    const outlines=[];
    if(sections.length<=12)for(const s of sections){
      const data=await get(`${base}/${s.value}`),info=data?.info;
      if(info&&D.code(`${info.dept} ${info.number}`)===record.course&&Object.prototype.hasOwnProperty.call(info,'designation'))outlines.push({wqb:D.designations(info.designation),credits:D.units(info.units),url:`${base}/${s.value}`,section:info.section,designation:info.designation});
    }
    if(outlines.length){
      const signatures=new Set(outlines.map(o=>JSON.stringify([o.wqb,o.credits])));
      if(signatures.size===1&&outlines.length===sections.length)return {...outlines[0],verified:true,source:'sfu-course-outlines',period:term,fetchedAt:new Date().toISOString()};
      if(signatures.size>1)return {verified:false,source:'section-dependent',wqb:[],period:term,fetchedAt:new Date().toISOString(),sectionOptions:outlines};
    }
    const url=`https://www.sfu.ca/students/calendar/${term}/courses/${parts[1].toLowerCase()}/${parts[2].toLowerCase()}.html`,html=await get(url,false);
    const parsed=html&&D.parseCoursePage(new DOMParser().parseFromString(html,'text/html'),record.course,url);
    if(parsed)return {wqb:parsed.wqb,credits:parsed.credits,designation:parsed.designation,verified:true,source:'sfu-calendar',period:term,url,fetchedAt:new Date().toISOString()};
    return {verified:false,source:'unavailable',wqb:[],period:term,fetchedAt:new Date().toISOString()};
  }
  async function hydrate(settings,cache={},onProgress=()=>{}){
    const next={...cache},records=D.collect(settings),jobs=[...new Map(records.filter(r=>!explicit(r)&&period(r)&&!/[XY]99$/.test(r.course)).map(r=>[key(r),r])).values()];let index=0,done=0;
    await Promise.all(Array.from({length:Math.min(3,jobs.length)},async()=>{while(index<jobs.length){const record=jobs[index++],id=key(record),old=next[id],age=Date.now()-Date.parse(old?.fetchedAt || 0),historical=Number(period(record).slice(0,4))<new Date().getFullYear();if(!(old?.verified&&(historical||age<7*864e5))&&!(old&&!old.verified&&age<864e5)){const found=await fetchFacts(record);if(found)next[id]=found;}onProgress(++done,jobs.length);}}));
    return {cache:next,records:records.map(r=>({...r,wqbDetails:facts(r,next)}))};
  }
  function context(model,snapshot){
    const title=D.clean(model.title).toLowerCase(),normal=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'');
    const subjects=(window.SFUWqbCatalog?.subjects || []).filter(s=>title.includes(s.name.toLowerCase())||normal(title).includes(normal(s.name))).map(s=>s.code);
    const programPath=model.root?.ownerDocument?.location?.pathname?.split('/programs/')[1];
    subjects.push(...(window.SFUWqbCatalog?.programSubjects?.[programPath]?.subjects || []));
    const aliases=[[/\b(?:film|dance|music|theatre|visual art)/i,'CA'],[/\blinguistics\b/i,'LING'],[/\bgeographic/i,'GEOG'],[/\bsustainable energy engineering/i,'SEE']];
    for(const [pattern,code] of aliases)if(pattern.test(title))subjects.push(code);
    const upperWriting=[...new Set((model.groups || []).filter(g=>!g.reference&&(g.mode==='all'||/writing/i.test(g.instruction || ''))).flatMap(g=>g.slots.flatMap(s=>s.map(o=>o.course))).filter(c=>level(c)>=300&&/W$/.test(c)))];
    const matching=window.SFUCourseEquivalents?.applies(model,snapshot);
    return {subjects:[...new Set(subjects.filter(Boolean))],upperWriting,matching,combined:/joint|double major|double minor|two extended minors|extended minor and.*minor/i.test(title),secondDegree:/second degree/i.test(title)};
  }
  function reportRules(model,snapshot){
    if(!window.SFUCourseEquivalents?.applies(model,snapshot))return {};
    const patterns={upperW:/upper division writing.*(?:major|within)/i,lowerW:/(?:lower or upper|lower) division writing/i,Q:/^\d*\.?\s*Quantitative course/i,'B-Hum':/breadth\s*[-–:]\s*humanities/i,'B-Soc':/breadth\s*[-–:]\s*social/i,'B-Sci':/breadth\s*[-–:]\s*science/i,additional:/breadth\s*[-–:]\s*(?:undesignated|additional)/i};
    return Object.fromEntries(Object.entries(patterns).flatMap(([id,pattern])=>{const rule=snapshot.requirements?.find(r=>pattern.test(r.title));return rule?[[id,rule]]:[];}));
  }
  function eligible(record,info,approved=false){
    if((record.completion || D.status(record))!=='completed'||/[XY]99$/.test(record.course))return false;
    const grade=gradeValue(record.grade);if(grade!=null)return grade>=1.67;
    return Boolean((approved||/transfer/i.test(record.status))&&info.verified&&D.designations(info.wqb).length);
  }
  function evaluate(model,records,snapshot,cache={}){
    const ctx=context(model,snapshot),reports=reportRules(model,snapshot),approved=new Set(Object.values(reports).flatMap(r=>(r.appliedCourses || []).map(attempt)));
    // Transfer designations belong to the student's actual attempt. A public
    // outline of the nominal SFU course can have different (even empty) flags.
    const official=new Map((snapshot?.courses || []).filter(r=>D.code(r.course)&&period(r)).map(r=>[attempt(r),r]));
    const attempts=new Map([...official].map(([id,r])=>[id,{...r,completion:D.status(r)}]));
    for(const record of records){
      const id=attempt(record),source=official.get(id),merged={...source,...record};
      if(source&&(source.wqbVerified||D.designations(source.wqb).length))Object.assign(merged,{wqb:D.designations(source.wqb),wqbVerified:true,wqbSource:'academic-requirements-import'});
      if(merged.credits==null&&source?.credits!=null)merged.credits=source.credits;
      if(source&&(record.completion || D.status(record))==='unknown')Object.assign(merged,{grade:source.grade,status:source.status,completion:D.status(source)});
      attempts.set(id,merged);
    }
    const candidates=[...attempts.values()].map(r=>{const info=facts(r,cache),wqb=D.designations(info.wqb).filter(flag=>flag!=='W'||!/transfer/i.test(r.status+' '+r.reportStatusLabel+' '+r.title)||explicit(r));return {...r,wqb,wqbInfo:info,credits:D.units(r.credits ?? info.credits),eligible:eligible(r,info,approved.has(attempt(r))),estimated:!info.verified};});
    const passed=[...new Map(candidates.filter(r=>r.eligible).sort((a,b)=>Number(b.wqbInfo.verified)-Number(a.wqbInfo.verified)||(gradeValue(b.grade)||0)-(gradeValue(a.grade)||0)).map(r=>[r.course,r]).reverse()).values()];
    function make(id,list,target=6,minCourses=2,forceReview=false){
      const credits=list.reduce((sum,r)=>sum+(r.credits || 0),0),complete=credits>=target&&list.length>=minCourses;
      return {id,target,minCourses,credits,courses:list,state:target===0?'completed':complete?(forceReview||list.some(r=>r.estimated||r.credits==null)?'review':'completed'):'remaining',estimated:list.some(r=>r.estimated),needed:Math.max(0,target-credits)};
    }
    const writing=passed.filter(r=>r.wqb.includes('W')&&r.credits>=3),upper=writing.filter(r=>level(r.course)>=300&&!/transfer/i.test(r.status+' '+r.reportStatusLabel+' '+r.title)&&(ctx.upperWriting.includes(r.course)||ctx.subjects.includes(subject(r.course))));
    const upperPick=upper.slice(0,1),lower=writing.filter(r=>!upperPick.includes(r)).sort((a,b)=>(level(a.course)>=300)-(level(b.course)>=300)).slice(0,1);
    const result={lowerW:make('lowerW',lower,ctx.secondDegree?0:3,ctx.secondDegree?0:1),upperW:make('upperW',upperPick,3,1),Q:make('Q',passed.filter(r=>r.wqb.includes('Q')),ctx.secondDegree?3:6,ctx.secondDegree?1:2)};
    const outside=passed.filter(r=>ctx.combined||!ctx.subjects.includes(subject(r.course)));
    // Honor the saved official allocation before assigning multi-designated B
    // courses. Each physical course can occupy only one breadth category.
    const used=new Set(),breadthIds=['B-Hum','B-Soc','B-Sci','additional'],assigned=Object.fromEntries(breadthIds.map(id=>[id,[]]));
    for(const id of breadthIds){const rule=reports[id];if(!rule)continue;for(const source of rule.appliedCourses || []){const r=passed.find(r=>attempt(r)===attempt(source));if(r&&!used.has(r.course)){assigned[id].push(r);used.add(r.course);}}}
    // Dynamic programming finds an allocation meeting the most requirements,
    // instead of greedily spending a Hum/Soc course on an already filled side.
    const pool=outside.filter(r=>!used.has(r.course)),ids=breadthIds;
    let states=new Map([['',assigned]]);
    const signature=a=>ids.map(id=>`${Math.min(6,a[id].reduce((n,r)=>n+(r.credits||0),0))}:${Math.min(2,a[id].length)}`).join('|');
    for(const r of pool){const next=new Map(states);for(const a of states.values())for(const id of ids){if(id!=='additional'&&!r.wqb.includes(id))continue;if(a[id].length>=2&&a[id].reduce((n,x)=>n+(x.credits||0),0)>=6)continue;const b={...a,[id]:[...a[id],r]};next.set(signature(b),b);}states=next;}
    const score=a=>ids.reduce((n,id)=>{const credits=a[id].reduce((sum,r)=>sum+(r.credits||0),0);return n+(credits>=6&&a[id].length>=2?100:0)+Math.min(6,credits)+Math.min(2,a[id].length);},0);
    const allocation=[...states.values()].sort((a,b)=>score(b)-score(a))[0] || assigned;
    for(const id of breadthIds)result[id]=make(id,allocation[id],ctx.secondDegree?0:6,ctx.secondDegree?0:2,!ctx.subjects.length&&!ctx.combined);
    for(const [id,rule] of Object.entries(reports)){
      const applied=breadthIds.includes(id)?assigned[id]:(rule.appliedCourses || []).map(source=>passed.find(r=>attempt(r)===attempt(source))).filter(Boolean);
      const target=rule.metric?.type==='units'?rule.metric.required:result[id].target;
      // Never copy APR's "Satisfied" total: the report may include IP courses.
      const reported=make(id,applied,target,id==='upperW'||id==='lowerW'?target===0?0:1:target<=3?1:2);
      if(reported.state==='completed'||result[id].state!=='completed'||result[id].credits<target||result[id].courses.length<reported.minCourses)result[id]=reported;
      else result[id]={...result[id],target,minCourses:reported.minCourses,needed:Math.max(0,target-result[id].credits)};
      result[id].reportTitle=rule.title;
    }
    const all=Object.values(result);return {requirements:result,context:ctx,courses:candidates,state:all.every(r=>r.state==='completed')?'completed':all.some(r=>r.state==='review')?'review':'remaining',source:RULES};
  }
  const node=(text,state,title)=>{const span=document.createElement('span');span.className='sfu-wqb-status';span.textContent=text;span.dataset.state=state;span.title=title;return span;};
  function annotate(model,records,snapshot,cache={}){
    model.root.querySelectorAll('.sfu-wqb-status,.sfu-wqb-designations').forEach(n=>n.remove());
    const progress=evaluate(model,records,snapshot,cache),r=progress.requirements;
    const describe=rule=>`${rule.courses.map(c=>`${D.pretty(c.course)} (${c.credits ?? '?'} units)`).join(', ') || 'No eligible completed courses yet'}. Minimum C−; ${rule.minCourses} course(s), ${rule.target} units.${rule.reportTitle?' Official Academic Requirements: '+rule.reportTitle+'.':''}${rule.state==='review'?' Verify historical designations or the major subject in Academic Requirements.':''}`;
    const label=rule=>rule.target===0?'Exempt':`${rule.state==='completed'?'✓ ':''}${Math.min(rule.credits,rule.target)}/${rule.target} units${rule.minCourses>1&&rule.courses.length<rule.minCourses?` · ${rule.courses.length}/${rule.minCourses} courses`:''}${rule.state==='review'?' · verify':''}`;
    for(const table of model.root.querySelectorAll('table')){
      if(!/W\s*[-–]\s*Writing/.test(table.textContent)||!/Q\s*[-–]\s*Quantitative/.test(table.textContent))continue;
      for(const tr of table.querySelectorAll('tr')){
        const cells=[...tr.children],text=D.clean(tr.textContent);if(!cells.length)continue;
        if(/^W\s*[-–]\s*Writing/.test(text)){const cell=cells[cells.length-1];cell.append(node(`Lower / other W: ${label(r.lowerW)}`,r.lowerW.state,describe(r.lowerW)),node(`Upper W in major: ${label(r.upperW)}`,r.upperW.state,'Upper W must be taken at SFU: '+describe(r.upperW)));}
        else if(/^Q\s*[-–]\s*Quantitative/.test(text))cells[cells.length-1]?.append(node(label(r.Q),r.Q.state,describe(r.Q)));
        else if(/Designated Breadth/.test(text)&&!/Additional Breadth/.test(text)){const cell=cells[cells.length-1];for(const id of ['B-Soc','B-Hum','B-Sci'])cell.append(node(`${id}: ${label(r[id])}`,r[id].state,describe(r[id])));}
        else if(/Additional Breadth/.test(text))cells[cells.length-1]?.append(node(label(r.additional),r.additional.state,describe(r.additional)));
      }
    }
    for(const heading of model.root.querySelectorAll('h2,h3'))if(/^(?:Writing, Quantitative, and Breadth Requirements|WQB Graduation Requirements)$/.test(D.clean(heading.textContent)))heading.append(node(progress.state==='completed'?'✓ Completed':`${Object.values(r).filter(x=>x.state==='completed').length}/7 requirements completed`,progress.state,'Writing, Quantitative and Breadth progress from your actual course attempts. '+RULES));
    for(const course of model.root.querySelectorAll('.course')){
      const link=course.querySelector('.course-link'),code=D.code(link?.textContent),info=window.SFUWqbCatalog?.courses?.[code],description=course.querySelector('.course-description');
      const flags=description?D.designations(D.calendarDesignation(description.textContent)):info?.wqb || [];if(!flags.length)continue;
      const span=node(flags.join(' · '),'designation',`Official course designations from ${description?'this calendar page':window.SFUWqbCatalog.calendar}. ${link?.href || info?.calendarUrl || ''}`);span.className='sfu-wqb-designations';course.append(span);
    }
    return progress;
  }
  window.SFUWqb=Object.freeze({KEY,RULES,designations:D.designations,period,key,facts,fetchFacts,hydrate,evaluate,annotate,context});
})();
