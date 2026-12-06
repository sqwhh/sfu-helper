"use strict";
(() => {
  const D=window.SFUCourseData,P=window.SFUProgramProgress;
  if(!D||!P)return;
  const PREFS='course-rmp-helper-v2:program-progress-preferences';
  const WORDS={zero:0,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12,thirteen:13,fourteen:14,fifteen:15,sixteen:16,seventeen:17,eighteen:18,nineteen:19,twenty:20,thirty:30,forty:40,fifty:50,sixty:60,seventy:70,eighty:80,ninety:90};
  const NUM='(?:\\d+(?:\\.\\d+)?|(?:one hundred(?: and)? )?(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?|one hundred(?: and (?:one|two|three|four|five|six|seven|eight|nine|ten|twenty))?|'+Object.keys(WORDS).join('|')+')';
  const clean=node=>P.calendarText(node),level=c=>Number(c.match(/\d{3}/)?.[0] || 0),subject=c=>c.match(/^[A-Z]+/)?.[0] || '';
  const fmt=n=>Number.isInteger(n)?String(n):String(Math.round(n*100)/100);
  function number(s){if(/^\d/.test(s))return Number(s);let n=0;for(const w of s.toLowerCase().split(/[ -]+/)){if(w==='hundred')n*=100;else n+=WORDS[w] || 0;}return n;}
  const terminal=t=>/^(?:Writing,? Quantitative|WQB|Residency|Co-operative|Cooperative|Admission|Continuation|Prerequisite|Grade Requirements|Minimum Grad|Upper Division Enrollment|Upper Division Enrolment|Fees|Learning Outcomes)/i.test(t);
  const reference=t=>/^(?:Areas? of Concentration|Table\b|Other Courses Per Department|Recommended)/i.test(t);
  const sources=r=>r?.programSources || [r?.course].filter(Boolean);
  function unique(records){
    const byCode=new Map();
    for(const r of records){const prior=byCode.get(r.course);if(!prior || (r.credits ?? -1)>(prior.credits ?? -1))byCode.set(r.course,r);}
    const seen=new Set(),R=window.SFUCourseRelations || {},out=[];
    for(const r of byCode.values()){
      const identical=[r.course,...(R.identical?.[r.course] || []),...Object.keys(R.identical || {}).filter(c=>R.identical[c].includes(r.course))];
      if(identical.some(c=>seen.has(c)))continue;
      identical.forEach(c=>seen.add(c));out.push(r);
    }
    return out;
  }
  function unitRules(text,path,knownSubjects){
    if(!/complete|must|requir|minimum|at least|total of|additional/i.test(text)||/^(?:recommended|students (?:may|are encouraged)|it is recommended)/i.test(text))return [];
    const rules=[];
    const re=new RegExp(`\\b(${NUM})\\s+((?:(?:additional|upper[- ]division|lower[- ]division|upper|lower|division|elective|semester|credit|of|[A-Z]{2,5}|or|and)\\s+){0,8})units?\\b`,'gi');
    for(const m of text.matchAll(re)){
      // "12 of the 15 units" is a subset, not a second 15-unit requirement.
      const before=text.slice(0,m.index),after=text.slice(m.index+m[0].length),clause=before.split(/[.;:]/).pop()+' '+m[0]+' '+after.split(/[.;:]/)[0];
      if(/of (?:the|these|those)\s*$/i.test(before)||/\b(?:GPA|CGPA|admission|transfer average)\b/i.test(clause)||/^\s+each\b/i.test(after)||/\b(?:last|first|each worth a minimum of)\s*$/i.test(before)||/\bcourse\b[^,.;]{0,35}\bat least\s*$/i.test(before))continue;
      const target=number(m[1]);if(!target||target>300)continue;
      const qualifier=m[2];
      const division=/upper|lower/i.test(qualifier)?qualifier:path.join(' / ');
      let minLevel=/upper/i.test(division)?300:0,maxLevel=/lower/i.test(division)?299:Infinity;
      const numericLevel=clause.match(/\b(300|400)[ -](?:level|division)|numbered\s+[A-Z]{2,5}\s+(300|400)/i);
      if(numericLevel)minLevel=Number(numericLevel[1]||numericLevel[2]);
      const qualifiedSubjects=[...qualifier.matchAll(/\b[A-Z]{2,5}\b/g)].map(m=>m[0]).filter(s=>knownSubjects.has(s));
      const trailingSubjects=after.match(/^\s+(?:in|of|from)\s+((?:[A-Z]{2,5}(?:\s+(?:or|and)\s+|,\s*)?)+)(?=\s|$)/)?.[1] || '';
      const subjects=[...new Set([...qualifiedSubjects,...trailingSubjects.match(/\b[A-Z]{2,5}\b/g)||[]])].filter(s=>knownSubjects.has(s));
      const listBound=/\b(?:selected|chosen)\s+from\b|\bfrom (?:the )?(?:following|list|table|these)\b|^\s+from [^.;]{0,100}(?:list|courses)/i.test(after);
      const exclusions=D.references(clause.match(/exclud(?:ing|es?)([^.;]*)/i)?.[1] || '');
      const overall=target>=90&&minLevel===0&&maxLevel===Infinity&&!subjects.length;
      rules.push({overall,additional:/additional/i.test(qualifier),target,minLevel,maxLevel,subjects,listBound,exclusions,text,selection:P.selectionFor(path),path:path.join(' / '),scope:overall||path.length===1||target>=90&&/\b(?:total|provide|degree|bachelor)\b/i.test(clause)?'program':/^(?:Upper|Lower) Division Requirements$/i.test(path.at(-1))?'division':'section',label:subjects.length?`${subjects.join(' / ')} ${minLevel>=300?'upper-division ':''}units`:minLevel>=300?'Upper-division units':maxLevel===299?'Lower-division units':'Program units'});
    }
    return rules;
  }
  function parse(model){
    const knownSubjects=new Set(Object.keys(window.SFUWqbCatalog?.courses || {}).map(subject));
    for(const g of model.groups)for(const o of g.slots.flat())knownSubjects.add(subject(o.course));
    const rules=[],notes=[],headings=[];
    let active=false,table=false;
    for(const node of model.root.children){
      if(node.id==='sfu-program-progress')continue;
      const text=clean(node);if(!text)continue;
      if(/^H[2-6]$/.test(node.tagName)){
        const depth=Number(node.tagName[1]);while(headings.length&&headings.at(-1).depth>=depth)headings.pop();headings.push({depth,text});
        if(depth===2){active=/Requirements|Required Courses|Elective Courses/i.test(text)&&!terminal(text);table=reference(text);}
        else if(terminal(text))active=false;
        else if(/Lower Division Requirements|Upper Division Requirements/i.test(text)){active=true;table=false;}
        else if(reference(text))table=true;
        continue;
      }
      if(!active||table||!node.matches('p,ul,ol')||node.matches('.footnote'))continue;
      const path=headings.map(h=>h.text),parsed=unitRules(text,path,knownSubjects);
      rules.push(...parsed.map(r=>({...r,node})));
      if(/\b(?:must|complete|required|at least|minimum)\b/i.test(text))notes.push({text,path:path.join(' / '),node,selection:P.selectionFor(path)});
    }
    const rawGroups=model.groups.filter(g=>g.selection?.family!=='Concentration'&&!g.reference&&!terminal(g.heading || '')&&!/Areas? of Concentration|Table [IVX]+|Writing,? Quantitative|WQB|Residency/i.test(g.path)).map(g=>window.SFUProgramPathways?.normalize(g) || g);
    for(const note of notes){
      if(rawGroups.some(g=>g.introNode===note.node)||rules.some(r=>r.node===note.node))continue;
      const count=note.text.match(new RegExp(`\\b(${NUM})\\s+additional\\b[^.;]{0,90}?\\bcourse\\b`,'i'));
      if(!count)continue;
      const withoutExclusions=note.text.replace(/\(excluding[^)]*\)/gi,'');
      const acceptedCodes=D.references(withoutExclusions);
      const credits=acceptedCodes.map(c=>window.SFUWqbCatalog?.courses?.[c]?.credits).filter(n=>Number.isFinite(n)&&n>0);
      if(!credits.length)continue;
      const subjects=[...count[0].matchAll(/\b[A-Z]{2,5}\b/g)].map(m=>m[0]).filter(s=>knownSubjects.has(s));
      rules.push({target:number(count[1])*Math.min(...credits),minLevel:/lower|100-? or 200/i.test(note.text+' '+note.path)?100:/upper/i.test(note.text+' '+note.path)?300:0,maxLevel:/lower|100-? or 200/i.test(note.text+' '+note.path)?299:Infinity,subjects,acceptedCodes,listBound:false,exclusions:D.references(note.text.match(/excluding([^)]*)/i)?.[1]||''),text:note.text,selection:note.selection,path:note.path,scope:'section',label:'Additional course units (minimum)',node:note.node,inferred:true,additional:true});
    }
    const groups=[];
    for(const g of rawGroups){
      const previous=groups.at(-1);
      if(previous&&previous.path===g.path&&/^or\s+(?:all|both) of/i.test(g.instruction)){
        const branches=previous.branches || [{...previous}];branches.push(g);
        previous.branches=branches;previous.slots=branches.flatMap(b=>b.slots);
        previous.instruction='Complete one alternative course bundle';
      }else groups.push({...g});
    }
    // Program-specific menus are derived from the page, never from a whitelist
    // of degrees, faculties, majors or course prefixes.
    for(const node of model.root.querySelectorAll('.description p')){
      const text=clean(node);
      for(const r of unitRules(text,['Program Requirements'],knownSubjects).filter(r=>r.target>=90&&!r.subjects.length&&r.minLevel===0&&r.maxLevel===Infinity))rules.push({...r,node});
    }
    const choices=new Map();
    for(const selection of [...model.groups.map(g=>g.selection),...rules.map(r=>r.selection)]){
      if(!selection||selection.family==='Concentration')continue;
      if(!choices.has(selection.family))choices.set(selection.family,new Map());
      choices.get(selection.family).set(selection.key,selection);
    }
    return {model,groups,rules,notes,choices:[...choices].map(([family,options])=>({family,options:[...options.values()]}))};
  }
  function active(selection,selected){return !selection || selection.family==='Concentration' || Boolean(selected[selection.key])&&(selection.requires || []).every(k=>selected[k]);}
  function defaults(parsed,saved={}){
    const selected={};
    for(const choice of [...parsed.choices].sort((a,b)=>(a.family==='Credential'?-1:0)-(b.family==='Credential'?-1:0))){
      const available=choice.options.filter(o=>(o.requires || []).every(k=>selected[k]));
      const picked=available.find(o=>saved[o.key])||available[0];if(picked)selected[picked.key]=true;
    }
    return selected;
  }
  function cost(group){
    if(group.branches)return Math.min(...group.branches.map(cost));
    if(group.mode==='units')return group.target;
    const costs=group.slots.map(slot=>Math.min(...slot.map(o=>o.credits).filter(n=>n!=null))).sort((a,b)=>a-b);
    return costs.slice(0,group.mode==='choose'?group.target:costs.length).reduce((n,c)=>n+c,0);
  }
  function evaluateCourses(group,records){
    if(!group.branches)return P.evaluateGroup(group,records,null);
    return group.branches.map(b=>({branch:b,result:P.evaluateGroup(b,records,null)})).sort((a,b)=>Number(b.result.state==='completed')-Number(a.result.state==='completed')||b.result.completed/b.result.target-a.result.completed/a.result.target||cost(a.branch)-cost(b.branch))[0].result;
  }
  function matches(rule,course){return level(course)>=rule.minLevel&&level(course)<=rule.maxLevel&&(!rule.subjects.length||rule.subjects.includes(subject(course))||rule.acceptedCodes?.includes(course))&&!rule.exclusions.includes(course);}
  function inScope(a,b){return a.scope==='program'||b.path===a.path||b.path.startsWith(a.path+' / ')||a.scope==='division'&&a.minLevel>=300&&b.minLevel>=300||a.scope==='division'&&a.maxLevel===299&&b.maxLevel===299;}
  function subsumes(a,b){if(a.overall)return !b.overall||a.target>=b.target;return a.target>=b.target&&!a.additional&&inScope(a,b)&&!a.listBound&&a.minLevel<=b.minLevel&&a.maxLevel>=b.maxLevel&&(!a.subjects.length||b.subjects.length&&b.subjects.every(s=>a.subjects.includes(s)))&&a.exclusions.every(c=>b.exclusions.includes(c));}
  function evaluate(parsed,records,snapshot,selected={}){
    const E=window.SFUCourseEquivalents,projected=window.SFUProgramPathways?.resolveRecords?.(parsed.model,records,snapshot) || project(parsed.model,records,snapshot);
    const groups=parsed.groups.filter(g=>active(g.selection,selected)),rules=parsed.rules.filter(r=>active(r.selection,selected));
    const review=new Set(),components=[],used=new Set(),missing=new Set();
    const isUsed=r=>sources(r).some(c=>used.has(c));
    const countRecords=(rows,cap=Infinity)=>{
      let n=0;for(const r of unique(rows)){if(isUsed(r))continue;if(r.credits==null){missing.add(r.course);continue;}const amount=Math.min(r.credits,cap-n);if(amount<=0)break;n+=amount;sources(r).forEach(c=>used.add(c));}return n;
    };
    // Broader totals absorb their nested minima. In particular 45 UD units
    // include depth/breadth course lists; those lists are not another 45 units.
    const pools=rules.filter((r,i)=>!rules.some((other,j)=>j!==i&&subsumes(other,r)&&(!subsumes(r,other)||other.target>r.target||other.target===r.target&&j<i)));
    const coveredByPool=(pool,group)=>{if(pool.additional)return false;const options=group.slots.flat();return inScope(pool,{path:group.path,minLevel:Math.min(...options.map(o=>level(o.course))),maxLevel:Math.max(...options.map(o=>level(o.course)))})&&group.slots.every(slot=>slot.some(o=>matches(pool,o.course)&&(!pool.listBound||group.path===pool.path||group.path.startsWith(pool.path+' / '))))};
    const reserved=new Set();
    for(const g of groups.filter(g=>!pools.some(pool=>coveredByPool(pool,g))))for(const item of evaluateCourses(g,projected).matched)sources(item.record).forEach(c=>reserved.add(c));
    for(const pool of pools){
      pool.codes=new Set(groups.filter(g=>g.introNode===pool.node || g.path===pool.path || g.path.startsWith(pool.path+' / ')).flatMap(g=>g.slots.flat().map(o=>o.course)));
      if(pool.listBound&&!pool.codes.size)review.add('A unit selection list is linked or needs review; its units are not automatically credited.');
      const allowed=r=>matches(pool,r.course)&&(!(pool.listBound||pool.scope==='section'&&!pool.subjects.length&&pool.minLevel===0&&pool.maxLevel===Infinity)||pool.codes.has(r.course));
      const rows=projected.filter(r=>r.completion==='completed'&&allowed(r)&&!sources(r).some(c=>reserved.has(c))); 
      const completed=countRecords(rows,pool.target);
      const ongoing=unique(records.filter(r=>r.completion==='in-progress'&&allowed(r)&&!isUsed(r)&&!records.some(p=>p.course===r.course&&p.completion==='completed'))).reduce((n,r)=>n+(r.credits||0),0);
      components.push({label:pool.label,target:pool.target,completed,inProgress:Math.min(Math.max(0,pool.target-completed),ongoing),text:pool.text,pool});
      if(/approval|permission|GPA|\bgrade\b|of which|including|must include/i.test(pool.text))review.add('Unit totals include nested course, grade or approval conditions; check the marked requirements below.');
    }
    for(const group of groups){
      const options=group.slots.flat();
      const covered=pools.some(pool=>coveredByPool(pool,group));
      if(covered)continue;
      const available=projected.filter(r=>!isUsed(r));
      const result=evaluateCourses(group,available);
      let target=cost(group);
      if(!Number.isFinite(target)){review.add('Some required courses do not publish fixed units.');continue;}
      let completed=0,inProgress=0;
      for(const item of result.matched){
        if(isUsed(item.record)||item.minimumGradeUnverified)continue;
        if(item.record?.credits==null){missing.add(item.option.course);continue;}
        // A substitution with 6 source units replacing a 3-unit course fills
        // this 3-unit slot once, rather than adding six program units.
        const amount=Math.min(item.option.credits ?? item.record.credits,item.record.credits);
        completed+=amount;sources(item.record).forEach(c=>used.add(c));
      }
      for(const item of result.progressing){if(!isUsed(item.record))inProgress+=Math.min(item.option.credits ?? item.credits ?? 0,item.credits ?? 0);}
      if(completed>target)target=completed;
      completed=Math.min(completed,target);inProgress=Math.min(inProgress,Math.max(0,target-completed));
      components.push({label:group.heading || 'Required courses',target,completed,inProgress,text:group.instruction,group});
      if(result.conditional||result.state==='review'||group.notes?.length)review.add('Some course choices require a grade, approval or footnote check.');
    }
    // Prose-only rules, external options and whole tables cannot silently turn
    // a partial course sum into an exact graduation requirement.
    for(const note of parsed.notes.filter(n=>active(n.selection,selected))){
      if(groups.some(g=>g.introNode===note.node)||rules.some(r=>r.node===note.node))continue;
      if(/GPA|CGPA|residen|permission|approval|additional|courses? (?:chosen|selected)|from (?:Table|the list)|five courses|concentration|either|stream/i.test(note.text))review.add('Additional prose or pathway conditions remain; see the Calendar requirements below.');
    }
    for(const link of parsed.model.root.querySelectorAll('a[href*="/programs/"]')){
      if(/requirement|complete|option|stream/i.test(clean(link.parentElement)) && !link.closest('.course'))review.add('This program also refers to linked program requirements.');
    }
    const target=components.reduce((n,c)=>n+c.target,0),completed=components.reduce((n,c)=>n+c.completed,0),inProgress=components.reduce((n,c)=>n+c.inProgress,0);
    if(missing.size)review.add(`Completed courses missing saved units: ${[...missing].map(D.pretty).join(', ')}. Import course history with grades and units.`);
    const inferred=components.some(c=>c.group||c.pool?.inferred);
    if(inferred)review.add('The unit target is a minimum calculated from the listed course choices; choices with different units can change it.');
    return {target,completed,inProgress,remaining:Math.max(0,target-completed),percent:target?Math.min(100,100*completed/target):0,components,review:[...review],inferred,partial:review.size>0,missing:[...missing]};
  }
  function project(model,records,snapshot){
    const E=window.SFUCourseEquivalents,mappings=E?.approvedMappings(model,snapshot)||{},out=[...records];
    for(const c of new Set(model.groups.flatMap(g=>g.slots.flat().map(o=>o.course)))){
      const r=E?.resolve(c,records,mappings);if(!r?.equivalent)continue;
      const rows=r.equivalentRecords||[r.record];
      const grades=rows.map(r=>r?.grade),gradeRank=g=>({'A+':4.33,A:4,'A-':3.67,'B+':3.33,B:3,'B-':2.67,'C+':2.33,C:2,'C-':1.67,D:1,F:0}[g]);
      const grade=grades.every(g=>gradeRank(g)!=null)?grades.sort((a,b)=>gradeRank(a)-gradeRank(b))[0]:'';
      out.push({...r.record,course:c,grade,completion:r.state,credits:rows.every(r=>r?.credits!=null)?rows.reduce((n,r)=>n+r.credits,0):null,programEquivalent:true,programSources:r.equivalents||[r.equivalent]});
    }
    return out;
  }
  function element(tag,text,cls){const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;}
  function mount(model,records,snapshot,prefs={}){
    document.getElementById('sfu-program-progress')?.remove();
    const parsed=parse(model),key=location.pathname.replace(/\/calendar\/[^/]+\/[^/]+\//,'/calendar/');
    let selected=defaults(parsed,prefs[key] || {});
    const panel=element('section',null,'sfu-program-panel sfu-program-units');panel.id='sfu-program-progress';panel.dataset.sfuHelperUi='true';panel.setAttribute('aria-label','Program credit progress');
    const draw=()=>{
      panel.replaceChildren();
      const result=evaluate(parsed,records,snapshot,selected);
      panel.append(element('div','YOUR PROGRAM PROGRESS','sfu-program-kicker'));
      // The native h1 already names the program; keep the meter compact.
      for(const choice of parsed.choices){
        const options=choice.options.filter(o=>(o.requires || []).every(k=>selected[k]));if(options.length<2)continue;
        const label=element('label',choice.family+' ','sfu-units-choice'),select=element('select');select.setAttribute('aria-label',choice.family);
        for(const option of options){const n=element('option',option.label);n.value=option.key;n.selected=Boolean(selected[option.key]);select.append(n);}
        select.addEventListener('change',async()=>{
          const previous={...selected};choice.options.forEach(o=>delete previous[o.key]);previous[select.value]=true;selected=defaults(parsed,previous);draw();
          const stored=await chrome.storage.local.get(PREFS);await chrome.storage.local.set({[PREFS]:{...(stored[PREFS] || {}),[key]:selected}});
        });label.append(select);panel.append(label);
      }
      const line=element('div',null,'sfu-units-headline');
      line.append(element('strong',result.target?`${fmt(result.completed)} / ${fmt(result.target)} units`:`${fmt(result.completed)} units identified`));
      if(result.target)line.append(element('span',`${Math.floor(result.percent)}%`));panel.append(line);
      const bar=element('div',null,'sfu-units-track');bar.setAttribute('role','progressbar');bar.setAttribute('aria-label','Completed program units');bar.setAttribute('aria-valuemin','0');bar.setAttribute('aria-valuemax',String(result.target||1));bar.setAttribute('aria-valuenow',String(result.completed));
      bar.setAttribute('aria-valuetext',result.target?`${fmt(result.completed)} of ${fmt(result.target)} units completed${result.partial?'; check remaining conditions':''}`:'The full unit target is not published on this page');
      const fill=element('div',null,'sfu-units-fill');fill.style.width=result.target?`${result.percent}%`:'0%';bar.append(fill);panel.append(bar);
      panel.append(element('p',result.target?`${fmt(result.remaining)} units remaining${result.inProgress?` · ${fmt(result.inProgress)} units in progress`:''}`:'Open the linked requirements to identify the full unit target.','sfu-units-remaining'));
      panel.append(element('p',result.target?`${result.inferred?'Minimum from listed requirements':'Calendar unit target'}${result.partial?' · Check conditions':''}. Completed courses only; current/planned courses are excluded.`:'No complete unit total can be calculated from this page.','sfu-program-fineprint'));
      if(result.components.length){
        const detail=element('details',null,'sfu-units-breakdown');detail.append(element('summary','Units breakdown'));
        for(const c of result.components){const row=element('div',null,'sfu-units-row');row.append(element('span',c.label),element('strong',`${fmt(c.completed)} / ${fmt(c.target)}`));row.title=c.text;detail.append(row);}panel.append(detail);
      }
      const note=element('p','Unit progress tracks the requirements identified on this page. GPA, required course choices, WQB, residency and approvals still apply. It is not a graduation clearance.','sfu-program-fineprint');// Put the explanation inside the collapsed conditions, alongside rule-specific notes.
      result.review.unshift(note.textContent);
      if(result.review.length){const more=element('details',null,'sfu-units-notes');more.append(element('summary','What still needs checking'));const list=element('ul');for(const text of result.review)list.append(element('li',text));more.append(list);panel.append(more);}
    };
    draw();
    const heading=[...model.root.querySelectorAll('h2')].find(n=>/Program Requirements|Degree Requirements|Honours Requirements|Lower Division/i.test(clean(n)));
    if(heading)heading.before(panel);else model.root.querySelector('h1')?.after(panel);
    return panel;
  }
  window.SFUProgramUnits=Object.freeze({number,unitRules,parse,defaults,evaluate,mount,unique});
  if(typeof chrome!=='undefined'&&chrome.storage?.local&&/(?:^|\.)sfu\.ca$/.test(location.hostname))P.mount().catch(()=>{});
})();
