"use strict";
(() => {
  const D=window.SFUCourseData,P=window.SFUProgramProgress;if(!D||!P)return;
  const NUM='(?:one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|sixteen|eighteen|twenty|thirty|forty|\\d{1,2})';
  const number=s=>({one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,twelve:12,fifteen:15,sixteen:16,eighteen:18,twenty:20,thirty:30,forty:40}[String(s).toLowerCase()] || Number(s));
  const level=c=>Number(c.match(/\d{3}/)?.[0] || 0),subject=c=>c.match(/^[A-Z]+/)?.[0] || '';
  const grade=g=>({'A+':4.33,A:4,'A-':3.67,'B+':3.33,B:3,'B-':2.67,'C+':2.33,C:2,'C-':1.67,D:1,F:0}[D.clean(g).toUpperCase()]);
  function constraints(text){
    const found=[];
    const lead=`\\b(${NUM})\\s+(?:(?:of (?:which|these)|(?:additional )?(?:[A-Z]{2,5} )?(?:stream )?(?:elective )?courses?)\\s+)?(?:must\\s+)?(?:be\\s+)?(?:taken\\s+)?(?:at\\s+)?(?:the\\s+)?`;
    for(const m of text.matchAll(new RegExp(lead+'(300|400)[ -](?:level|division)','gi')))found.push({kind:'level',minimumLevel:Number(m[2]),target:number(m[1]),label:`${m[2]}-level courses`});
    for(const m of text.matchAll(new RegExp(`\\b(${NUM})\\s+(?:(?:[A-Z]{2,5}\\s+)?(?:stream\\s+)?(?:elective\\s+)?(?:courses?|electives?)|of the courses)\\s+(?:used to satisfy [^.!?]{0,70}?\\s+)?must be (?:at (?:the )?)?(300|400)[ -](?:level|division)`,'g')))found.push({kind:'level',minimumLevel:Number(m[2]),target:number(m[1]),label:`${m[2]}-level courses`});
    for(const m of text.matchAll(new RegExp(`\\b(${NUM})\\s+(?:of (?:which|these)\\s+)?(?:must\\s+be\\s+)([A-Z]{2,5})\\s+courses?`,'g')))found.push({kind:'subject',subjects:[m[2]],target:number(m[1]),label:`${m[2]} courses`});
    for(const m of text.matchAll(new RegExp(`\\bat least\\s+(${NUM})\\s+(?:must\\s+be\\s+)([A-Z]{2,5})\\s+courses?`,'g')))found.push({kind:'subject',subjects:[m[2]],target:number(m[1]),label:`${m[2]} courses`});
    return [...new Map(found.map(c=>[JSON.stringify(c),c])).values()];
  }
  function ancestorText(group){
    const parts=[];
    for(const heading of group.headingNodes || []){let n=heading.nextElementSibling;while(n&&!/^H[2345]$/.test(n.tagName)){if(n.matches('p,ul,ol')&&!n.querySelector('.sfu-program-path-status'))parts.push(D.clean(n.textContent));n=n.nextElementSibling;}}
    return parts.filter(Boolean).join(' ');
  }
  function normalize(group){
    const inherited=ancestorText(group),own=group.instruction || '',copy={...group,slots:group.slots.map(s=>[...s]),constraints:constraints(own)};
    // A shared table rule belongs to each named area, not to every course in
    // the table. This handles CS without hard-coding subjects or course IDs.
    if(group.reference&&group.selection?.family==='Concentration'){
      const m=inherited.match(new RegExp(`including\\s+(${NUM})\\s+courses?\\s+in (?:the )?(?:corresponding )?[Aa]rea`,'i'));
      if(m){copy.reference=false;copy.mode='choose';copy.target=number(m[1]);copy.constraints=constraints(inherited);copy.instruction=inherited;}
    }
    if(copy.mode==='all'){
      const m=own.match(new RegExp(`\\b(?:choose|select)\\s+(?:at least\\s+)?(${NUM})\\b`,'i'));
      if(m){copy.mode='choose';copy.target=number(m[1]);}
    }
    return copy;
  }
  function parse(model){
    const paths=new Map();
    for(const raw of model.groups || []){
      const selection=raw.selection;if(!selection||selection.family==='Credential')continue;
      const group=normalize(raw),key=selection.family+'|'+selection.key;
      if(!paths.has(key))paths.set(key,{key,label:selection.label,family:selection.family,groups:[],headings:new Set(),notes:[]});
      const path=paths.get(key);path.groups.push(group);
      for(const h of group.headingNodes || [])if(D.clean(h.textContent)===selection.label)path.headings.add(h);
      if(!path.headings.size){const h=(group.headingNodes || []).find(h=>/stream|concentration|speciali[sz]ation|option|track/i.test(h.textContent)&&!/^Areas? |^Table/i.test(h.textContent));if(h)path.headings.add(h);}
    }
    for(const path of paths.values()){
      for(const heading of path.headings){const end=Number(heading.tagName[1]);let n=heading.nextElementSibling;while(n&&!(new RegExp(`^H[2-${end}]$`)).test(n.tagName)){if(n.matches('p,ul,ol')&&!n.closest('.course')){const text=D.clean(n.textContent);if(text)path.notes.push({node:n,text});}n=n.nextElementSibling;}}
      const unique=new Map(path.notes.map(n=>[n.text,n]));path.notes=[...unique.values()];
    }
    if(!paths.size&&/concentration|\bstream\b|speciali[sz]ation|\boption\b|\btrack\b/i.test(model.title)){
      const groups=(model.groups || []).filter(g=>!g.reference).map(normalize);
      if(groups.length)paths.set(model.title,{key:model.title,label:model.title,family:'Pathway',groups,headings:new Set([model.root?.querySelector('h1')].filter(Boolean)),notes:[]});
    }
    return [...paths.values()];
  }
  function resolveRecords(model,records,snapshot){
    const E=window.SFUCourseEquivalents,mappings=E?.approvedMappings(model,snapshot) || {},projected=[...records];
    for(const course of new Set(model.groups.flatMap(g=>g.slots.flatMap(s=>s.map(o=>o.course))))){
      const r=E?.resolve(course,records,mappings);if(!r?.equivalent||!['completed','in-progress','planned'].includes(r.state))continue;
      const sources=r.equivalentRecords || [r.record],grades=sources.map(r=>grade(r?.grade)),weakest=grades.some(g=>g==null)?'':sources.reduce((a,b)=>grade(a.grade)<grade(b.grade)?a:b).grade;
      projected.push({...r.record,course,grade:weakest,completion:r.state,programEquivalent:true,programSources:r.equivalents || [r.equivalent],credits:sources.every(r=>r?.credits!=null)?sources.reduce((n,r)=>n+r.credits,0):null});
    }
    return projected;
  }
  const sources=r=>r.programSources || [r.course];
  function evaluateGroup(group,records,used=new Set()){
    const allowed=records.filter(r=>!sources(r).some(c=>used.has(c))),restrictions=group.constraints || [];
    const priority=course=>restrictions.reduce((n,c)=>n+(c.kind==='level'?level(course)>=c.minimumLevel:c.subjects.includes(subject(course))),0);
    const sorted={...group,slots:[...group.slots].sort((a,b)=>Math.max(...b.map(o=>priority(o.course)))-Math.max(...a.map(o=>priority(o.course))))};
    const result=P.evaluateGroup(sorted,allowed,null);
    const options=new Set(group.slots.flatMap(s=>s.map(o=>o.course))),unique=new Set(),passed=[];
    for(const r of allowed.filter(r=>r.completion==='completed'&&options.has(r.course))){if(sources(r).some(c=>unique.has(c)))continue;if(group.minimumGrade&&!(grade(r.grade)>=grade(group.minimumGrade)))continue;passed.push(r);sources(r).forEach(c=>unique.add(c));}
    result.constraints=restrictions.map(c=>({...c,completed:passed.filter(r=>c.kind==='level'?level(r.course)>=c.minimumLevel:c.subjects.includes(subject(r.course))).length}));
    if(result.state==='completed'&&result.constraints.some(c=>c.completed<c.target))result.state='remaining';
    if(group.reference)result.state='review';
    return result;
  }
  function evaluate(path,records){
    const used=new Set(),groups=[];
    for(const group of path.groups){const result=evaluateGroup(group,records,used);groups.push({group,result});for(const item of result.matched || [])sources(item.record || {course:item.option.course}).forEach(c=>used.add(c));}
    const allCodes=new Set(path.groups.flatMap(g=>g.slots.flatMap(s=>s.map(o=>o.course))));
    const passed=records.filter(r=>r.completion==='completed'&&allCodes.has(r.course));
    const notes=[],manual=[];
    for(const note of path.notes){
      const isIntro=note.isIntro ?? Boolean(note.node&&path.groups.some(g=>g.introNode===note.node));
      // These statements cover the full pathway, rather than a following list.
      if(!isIntro)for(const c of constraints(note.text)){const matches=[...new Map(passed.filter(r=>c.kind==='level'?level(r.course)>=c.minimumLevel:c.subjects.includes(subject(r.course))).map(r=>[sources(r).join('+'),r])).values()];notes.push({...c,completed:matches.length,node:note.node});}
      const globalUnits=note.text.match(new RegExp(`(?:complete(?:s)?|completing)\\s+(?:a\\s+)?(?:minimum(?:\\s+total)?(?:\\s+of)?|total of)\\s+(${NUM})\\s+units`,'i'));
      if(globalUnits){const credits=[...new Map(passed.map(r=>[sources(r).join('+'),r])).values()].reduce((n,r)=>n+(r.credits || 0),0);notes.push({kind:'units',label:'pathway units',target:number(globalUnits[1]),completed:credits,node:note.node});}
      if(/(?:must|students complete|^any other|and (?:an?|at least|a minimum|one|two|three|four|five|six|seven|eight|nine|\d+))[^.]*\b(?:additional|lab courses|approval|internship|GPA|CGPA|residen|courses? from the full list)/i.test(note.text)&&!isIntro)manual.push(note.text);
    }
    const completed=groups.filter(g=>g.result.state==='completed').length,conditionsMet=notes.every(c=>c.completed>=c.target);
    const state=completed===groups.length&&conditionsMet?manual.length||groups.some(g=>g.group.reference)?'review':'completed':groups.some(g=>g.result.state==='review')?'review':'remaining';
    return {state,groups,completed,target:groups.length,conditions:notes,manual,equivalent:groups.some(g=>g.result.equivalent),path};
  }
  function badge(text,state,title,equivalent=false){const n=document.createElement('span');n.className='sfu-program-path-status';n.textContent=text;n.dataset.state=state;if(equivalent&&state==='completed')n.dataset.equivalent='true';n.title=title;return n;}
  function annotate(model,records,snapshot){
    model.root.querySelectorAll('.sfu-program-path-status').forEach(n=>n.remove());
    const projected=resolveRecords(model,records,snapshot),results=parse(model).map(path=>evaluate(path,projected));
    for(const result of results){
      const detail=result.groups.map(({group,result:r})=>`${group.instruction}: ${Math.min(r.completed,r.target)}/${r.target} ${group.mode==='units'?'units':'courses'}${r.constraints.map(c=>`, ${Math.min(c.completed,c.target)}/${c.target} ${c.label}`).join('')}`).join('\n');
      const single=result.groups.length===1?result.groups[0]:null;
      const counts=single?`${Math.min(single.result.completed,single.result.target)}/${single.result.target} ${single.group.mode==='units'?'units':'courses'}${single.result.constraints.map(c=>` · ${Math.min(c.completed,c.target)}/${c.target} ${c.label}`).join('')}`:`${result.completed}/${result.target} course groups`;
      const text=result.state==='completed'?'✓ Course requirements met':result.state==='review'?`${counts} · check conditions`:counts;
      const title=`${result.path.family}: ${result.path.label}. This tracks this pathway's course requirements; the full major, GPA and residency requirements still apply.\n${detail}${result.conditions.map(c=>`\n${c.label}: ${c.completed}/${c.target}`).join('')}${result.manual.length?'\nCheck: '+result.manual.join('\n'):''}`;
      for(const h of result.path.headings)h.append(badge(text,result.state,title,result.equivalent));
      for(const {group,result:r} of result.groups){if(!group.introNode||group.reference)continue;group.introNode.querySelectorAll('.sfu-program-group-status').forEach(n=>n.remove());group.introNode.append(badge(`${r.state==='completed'?'✓ ':''}${Math.min(r.completed,r.target)}/${r.target} ${group.mode==='units'?'units':'courses'}${r.constraints.map(c=>` · ${Math.min(c.completed,c.target)}/${c.target} ${c.label}`).join('')}`,r.state,title,r.equivalent));}
      for(const c of result.conditions)c.node.append(badge(`${Math.min(c.completed,c.target)}/${c.target} ${c.label}`,c.completed>=c.target?'completed':'remaining',title));
    }
    // Some programs publish pathway requirements on a linked page. Keep that
    // reference visible with an explicit link-state instead of claiming done.
    for(const h of model.root.querySelectorAll('h2,h3,h4')){
      if(!/concentration|\bstream\b|speciali[sz]ation|\boption\b|\btrack\b/i.test(h.textContent)||h.querySelector('.sfu-program-path-status')||/^Admission|^Minimum Grade/i.test(D.clean(h.textContent)))continue;
      let n=h.nextElementSibling,link=null,text='';while(n&&!/^H[234]$/.test(n.tagName)){link ||= n.querySelector('a[href*="/programs/"]');text+=' '+D.clean(n.textContent);n=n.nextElementSibling;}
      const catalog=window.SFUProgramPathwayCatalog,reference=link?[link.href.split('/programs/')[1],catalog?.pages?.[link.href.split('/programs/')[1]]]:Object.entries(catalog?.pages || {}).filter(([key,p])=>p.paths.length&&p.title!==model.title&&text.toLowerCase().includes(p.title.toLowerCase())).sort((a,b)=>b[1].title.length-a[1].title.length)[0];
      if(link||reference){
        const remote=reference?.[1],paths=remote?.paths || [],targetUrl=link?.href || `https://www.sfu.ca/students/calendar/${catalog.calendar}/programs/${reference[0]}`;
        const remoteRecords=paths.length?resolveRecords({title:remote.title,groups:paths.flatMap(p=>p.groups)},records,snapshot):projected;
        const progress=paths.map(path=>evaluate(path,remoteRecords)),closed=progress.filter(p=>p.state==='completed');
        const label=progress.length?`${closed.length}/${progress.length} linked options: courses met`:'See linked requirements';
        const sameCalendar=(link?.href || model.root.ownerDocument.location?.pathname || '').includes(`/calendar/${catalog?.calendar}/`);
        h.append(badge(label,closed.length&&sameCalendar?'completed':'review',`Linked calendar requirements: ${targetUrl}. ${remote?'Bundled '+catalog.calendar+' rules.\n'+progress.map(p=>p.path.label+': '+p.completed+'/'+p.target+' course groups').join('\n'):''}`,closed.some(p=>p.equivalent)));
      }
    }
    return results;
  }
  window.SFUProgramPathways=Object.freeze({constraints,normalize,parse,evaluateGroup,evaluate,annotate});
  if(typeof chrome!=='undefined'&&chrome.storage?.local&&/(?:^|\.)sfu\.ca$/.test(location.hostname))P.mount().catch(()=>{});
})();
