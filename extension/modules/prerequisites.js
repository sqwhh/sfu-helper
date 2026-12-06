'use strict';
(() => {
 const D=window.SFUCourseData;
 const grade=g=>({'A+':4.33,A:4,'A-':3.67,'B+':3.33,B:3,'B-':2.67,'C+':2.33,C:2,'C-':1.67,D:1,F:0}[String(g||'').toUpperCase()]);
 const combine=(op,items)=>({state:op==='or'?(items.some(x=>x.state==='met')?'met':items.every(x=>x.state==='unmet')?'unmet':'unknown'):(items.some(x=>x.state==='unmet')?'unmet':items.every(x=>x.state==='met')?'met':'unknown'),label:op.toUpperCase(),children:items});
 function evaluateCore(text,settings={},inheritedGrade,substitutions={}) {
  const records=D.collect(settings), known=records.length>0;
  const completed=[...new Map(records.filter(r=>r.completion==='completed').sort((a,b)=>(grade(a.grade)||0)-(grade(b.grade)||0)).map(r=>[r.course,r])).values()];
  const checks=[]; const atom=x=>{checks.push(x);return ` @${checks.length-1} `;};
  let source=D.clean(text).replace(/[−–]/g,'-').replace(/^Prerequisites?\s*:\s*/i,'');
  const designation=D.calendarDesignation(source);
  if(designation)source=source.replace(new RegExp(designation.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\.?$','i'),'').trim();
  if(!source)return {state:'unknown',label:'Prerequisite information unavailable',children:[]};
  if(/^(?:none|no prerequisites?)\.?$/i.test(source))return {state:'met',label:'No prerequisites',children:[]};
  source=source.replace(/\b([A-Z]{2,5})\s+(\d{3}[A-Z]?)((?:(?:,\s*(?:(?:and|or)\s+)?|\s+(?:and|or)\s+)\d{3}[A-Z]?)+)/g,(_,s,n,tail)=>`${s} ${n}${tail.replace(/\b(\d{3}[A-Z]?)\b/g,`${s} $1`)}`);
  // A comma-separated series ending in OR is a list of alternatives.
  source=source.replace(/\b[A-Z]{2,5}\s*\d{3}[A-Z]?(?:(?:,\s*(?:or\s+)?|\s+or\s+)[A-Z]{2,5}\s*\d{3}[A-Z]?)+/g,list=>/\bor\b/i.test(list)?list.replace(/,\s*(?:or\s+)?/g,' or '):list);
  // Split complete clauses before reading their grade qualifiers: a B in one
  // alternative must not become the minimum for an earlier C- alternative.
  const andParts=source.split(/;(?!\s*or\b)\s*(?:and\b\s*)?/i);
  if(andParts.length>1)return {...combine('and',andParts.filter(Boolean).map(t=>evaluateCore(t,settings,inheritedGrade,substitutions))),text};
  const orParts=source.split(/;\s*or\b\s*/i);
  if(orParts.length>1)return {...combine('or',orParts.map(t=>evaluateCore(t,settings,inheritedGrade,substitutions))),text};
  // A comma before a final grade qualifier makes it a shared qualifier.
  source=source.replace(/,\s*with\s+(?:a\s+)?(?:minimum\s+)?grade\s+(?:of\s+)?(?:at least\s+)?([ABCD][+-]?)[.]?$/i,', all with a minimum grade of $1');
  // Apply postfix grades to the balanced group they follow, preserving local grades.
  // This covers (MACM 201 or CMPT 210) with a minimum grade of C-.
  const groupedGrade=/\)\s*,?\s*with\s+(?:a\s+)?(?:minimum\s+)?grade\s+(?:of\s+)?(?:at least\s+)?([ABCD][+-]?)/i;
  for(let match; (match=groupedGrade.exec(source));){
   let start=match.index,depth=1;
   while(start>0&&depth){start--;if(source[start]===')')depth++;else if(source[start]==='(')depth--;}
   if(depth)break;
   const group=source.slice(start+1,match.index).replace(/\b([A-Z]{2,5})\s*(\d{3}[A-Z]?|X99)(\s*,?\s*with\s+(?:a\s+)?(?:minimum\s+)?grade\s+(?:of\s+)?(?:at least\s+)?[ABCD][+-]?)?/g,(raw,subject,number,qualifier)=>{const existing=qualifier?.match(/[ABCD][+-]?$/)?.[0];return existing&&grade(existing)>=grade(match[1])?raw:`${subject} ${number} with a grade of ${match[1]}`;});
   source=source.slice(0,start+1)+group+')'+source.slice(match.index+match[0].length);
  }
  const allGrade=source.match(/\b(?:all|both|each)\s+(?:with\s+)?(?:a\s+)?(?:minimum\s+)?grade\s+(?:of\s+)?(?:at least\s+)?([ABCD][+-]?)/i)?.[1] || inheritedGrade;
  source=source.replace(/,?\s*(?:all|both|each)\s+(?:with\s+)?(?:a\s+)?(?:minimum\s+)?grade\s+(?:of\s+)?(?:at least\s+)?[ABCD][+-]?\.?/gi,'');
  source=source.replace(/\bor,\s*(?:in exceptional cases,\s*)?/gi,' or ');
  const conjuncts=source.split(/,\s*and\s+/i);
  if(conjuncts.length>1 && conjuncts.every(p=>(p.match(/\(/g)||[]).length===(p.match(/\)/g)||[]).length))return {...combine('and',conjuncts.map(t=>evaluateCore(t,settings,allGrade,substitutions))),text};
  const exclusionState=(raw,list)=>{
   const courses=D.references(list),matches=records.filter(r=>courses.includes(r.course));
   return atom({state:matches.some(r=>r.completion==='completed')?'unmet':!known||matches.some(r=>['unknown','in-progress'].includes(r.completion))?'unknown':'met',label:raw,kind:'exclusion'});
  };
  source=source.replace(/Students with credit for ([^.]+?) (?:may not|cannot|can not) (?:take|complete|receive credit for) (?:this course|[A-Z]{2,5}\s*\d{3}[A-Z]?)[^.]*/gi,exclusionState);
  source=source.replace(/Students who have taken ([^.]+?) (?:first\s+)?(?:may not|cannot|can not) (?:then\s+)?(?:take|complete|receive credit for) (?:this course|[A-Z]{2,5}\s*\d{3}[A-Z]?)[^.]*/gi,exclusionState);
  // Non-course conditions retain uncertainty rather than becoming course requirements.
  source=source.replace(/(?:Corequisites?\s*:[^.]+|Students with credit[^.]+|Students who have taken[^.]+|Students may not[^.]+)/gi,clause=>atom({state:'unknown',label:clause}));
  source=source.replace(/\bcomputing experience\b/gi,raw=>{
   const evidence=completed.filter(r=>/^CMPT\d{3}$/.test(r.course));
   return atom({state:evidence.length?'met':'unknown',label:raw,kind:'experience',evidence:evidence.map(r=>r.course)});
  });
  // A trailing grade on a list qualifies every alternative in that list.
  source=source.replace(/((?:[A-Z]{2,5}\s*\d{3}[A-Z]?)(?:\s*(?:or|,)\s*[A-Z]{2,5}\s*\d{3}[A-Z]?)+)\s*,?\s*with\s+(?:a\s+)?(?:minimum\s+)?grade\s+(?:of\s+)?(?:at least\s+)?([ABCD][+-]?)/g,(_,list,g)=>list.replace(/\b[A-Z]{2,5}\s*\d{3}[A-Z]?/g,c=>`${c} with a grade of ${g}`));
  source=source.replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|thirty|forty-five)\s+(units|credits)\b/gi,(_,n,u)=>`${{one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,twelve:12,fifteen:15,thirty:30,'forty-five':45}[n.toLowerCase()]} ${u.toLowerCase()}`);
  for(const [name,subject] of Object.entries(SUBJECTS).sort((a,b)=>b[0].length-a[0].length))source=source.replace(new RegExp('\\b'+name+'\\b','gi'),subject);
  source=source.replace(/(\d+)\s+(units|credits)\s+in\s+([A-Z]{2,5})\s+(upper[ -]division|lower[ -]division)\s+courses?/g,'$1 $4 $2 in $3');
  source=source.replace(/(\d+)\s+(units|credits)\s+(?:of|in)\s+(upper[ -]division|lower[ -]division)\s+([A-Z]{2,5})\s+courses?/g,'$1 $3 $2 in $4');
  source=source.replace(/\b(?:one|a|1)\s+(?:(lower[ -]division|upper[ -]division)\s+)?W(?:riting)?\s+course\b/gi,(raw,division)=>{
   const candidates=completed.filter(r=>!division||(division.startsWith('lower')?Number(r.course.match(/\d{3}/)?.[0])<300:Number(r.course.match(/\d{3}/)?.[0])>=300&&Number(r.course.match(/\d{3}/)?.[0])<500));
   const verified=candidates.filter(r=>(D.designations(r.wqb).includes('W')||/W$/.test(r.course))&&(!/transfer/i.test(r.status||'')||r.wqbVerified));
   const state=verified.some(r=>!allGrade||grade(r.grade)>=grade(allGrade))?'met':!known||verified.some(r=>allGrade&&grade(r.grade)==null)||candidates.some(r=>!r.wqbVerified&&!Array.isArray(r.wqb))?'unknown':'unmet';
   return atom({state,label:raw,kind:'writing'});
  });
  source=source.replace(/\b(?:a minimum of\s+|at least\s+|completion of\s+)?(\d+(?:\.\d+)?)\s+(?:(upper[ -]division|lower[ -]division)\s+)?(?:units|credits)(?:\s+(?:in|of)\s+([A-Z]{2,5})(?:\s+courses?)?)?/g,(raw,n,division,subject)=>{
   const applicable=completed.filter(r=>(!division||(division.startsWith('upper')?(Number(r.course.match(/\d{3}/)?.[0])>=300&&Number(r.course.match(/\d{3}/)?.[0])<500):Number(r.course.match(/\d{3}/)?.[0])<300))&&(!subject||r.course.startsWith(subject)));
   const total=applicable.reduce((sum,r)=>sum+(Number(r.credits??r.catalogCredits)||0),0), missing=applicable.some(r=>r.credits==null&&r.catalogCredits==null);
   return atom({state:total>=Number(n)?'met':!known||missing?'unknown':'unmet',label:`${raw}: ${total}/${n} units`,kind:'units'});
  });
  source=source.replace(/\b([A-Z]{2,5})\s*(\d{3}[A-Z]?|X99)(?:\s*,?\s*with\s+(?:a\s+)?(?:minimum\s+)?grade\s+(?:of\s+)?(?:at least\s+)?([ABCD][+-]?))?/g,(raw,s,n,min)=>{
   const course=s+n,threshold=min&&allGrade?(grade(min)>=grade(allGrade)?min:allGrade):min||allGrade,identical=window.SFUCourseRelations?.identical||{};
   const allowed=[course,...(identical[course]||[]),...Object.keys(identical).filter(c=>identical[c].includes(course))];
   const matches=records.filter(r=>allowed.includes(r.course)),passed=matches.filter(r=>r.completion==='completed');
   let state=passed.some(r=>!threshold||grade(r.grade)>=grade(threshold))?'met':!known||matches.some(r=>['unknown','in-progress','planned'].includes(r.completion))||passed.some(r=>threshold&&grade(r.grade)==null)?'unknown':'unmet';
   if(substitutions[course]) { const alternative=substitutions[course]; state=combine('or',[{state},alternative]).state; }
   return atom({state,course,minimum:threshold,raw,label:`${D.pretty(course)}${threshold?` ≥ ${threshold}`:''}${passed.length?` (saved: ${passed.map(r=>r.grade||'credit').join(', ')})`:''}`});
  });
  source=source.replace(/\bone of\s+([^;()]+?)(?=\s+and\b|;|\)|$)/gi,(_,list)=>`(${list.replace(/,\s*(?:or\s+)?|\s+or\s+/gi,' or ')})`);
  source=source.replace(/\bone of\b/gi,'');
  source=source.replace(/;\s*or\b/gi,' or ').replace(/;\s*and\b/gi,' and ').replace(/[;,.]/g,' and ');
  const tokens=source.match(/@\d+|\(|\)|\b(?:and|or)\b|(?:(?!@\d+|[()]|\b(?:and|or)\b).)+/gi)||[],stream=[];
  for(let t of tokens){t=t.trim();if(!t)continue;if(/^@\d+$/.test(t))stream.push(checks[+t.slice(1)]);else if(/^(and|or|\(|\))$/i.test(t))stream.push(t.toLowerCase());else if(!/^(?:the|a|completion of|completed|successful completion of|prior completion of|including|courses?|of|at least)$/i.test(t))stream.push({state:'unknown',label:t});}
  let i=0;
  function primary(){if(stream[i]==='('){i++;const v=expression();if(stream[i]===')')i++;return v;}const t=stream[i++];return typeof t==='object'?t:{state:'unknown',label:'Unrecognized prerequisite structure'};}
  function conjunction(){const parts=[];while(i<stream.length&&stream[i]!==')'&&stream[i]!=='or'){if(stream[i]==='and'){i++;continue;}parts.push(primary());}return parts.length===1?parts[0]:parts.length?combine('and',parts):{state:'unknown',label:'Incomplete condition'};}
  function expression(){const parts=[conjunction()];while(stream[i]==='or'){i++;parts.push(conjunction());}return parts.length===1?parts[0]:combine('or',parts);}
  const result=expression();
  if(i<stream.length || (source.match(/\(/g)||[]).length!==(source.match(/\)/g)||[]).length)return {state:'unknown',label:'Verify prerequisite grouping',children:[result],text,checks};
  return {...result,text,checks};
 }
 const SUBJECTS={'computing science':'CMPT','mathematics':'MATH','statistics':'STAT','molecular biology and biochemistry':'MBB','engineering science':'ENSC','applied sciences':'APSC','biological sciences':'BISC','biomedical physiology':'BPK','biomedical physiology and kinesiology':'BPK','chemistry':'CHEM','physics':'PHYS','economics':'ECON','business administration':'BUS','business':'BUS','psychology':'PSYC','sociology and anthropology':'SA','criminology':'CRIM','communication':'CMNS','english':'ENGL','history':'HIST','philosophy':'PHIL','linguistics':'LING','political science':'POL','health sciences':'HSCI','environmental science':'EVSC','earth sciences':'EASC','geography':'GEOG','education':'EDUC','interactive arts and technology':'IAT','sustainable energy engineering':'SEE','mechatronic systems engineering':'MSE','french':'FREN','world literature':'WL','contemporary arts':'CA','archaeology':'ARCH','data science':'DATA','actuarial science':'ACMA'};
 function sentences(text){
  const out=[];let start=0;
  for(const m of text.matchAll(/[.!?](?:\s+|$)/g)){const end=m.index+1;out.push({text:text.slice(start,end),start,end});start=m.index+m[0].length;}
  if(start<text.length)out.push({text:text.slice(start),start,end:text.length});
  return out;
 }
 function leaves(node){if(node.children?.length)return node.children.flatMap(leaves);if(node.checks?.length)return node.checks;return [node];}
 function evaluate(text,settings={}){
  text=D.clean(text);const parts=sentences(text),substitutions={},required=[],evaluated=[];
  // Substitutions are alternatives to the named prerequisites, not extra requirements.
  for(const part of parts){
   const match=part.text.match(/^(.+?)\s+with\s+(?:at least\s+(?:a\s+)?|(?:a\s+)?(?:minimum\s+)?grade\s+(?:of\s+)?(?:at least\s+)?)([ABCD][+-]?)\s+may be substituted for\s+(.+?)[.]?$/i);
   if(!match)continue;
   const source=match[1].replace(/\b([A-Z]{2,5})\s*(\d{3}[A-Z]?)/g,'$1 $2');
   const sources=D.references(source),targets=D.references(match[3]);
   const alternative=evaluateCore(`${source}, all with a minimum grade of ${match[2]}`,settings);
   if(!sources.length||!targets.length)continue;
   for(const target of targets)substitutions[target]=alternative;
   part.substitution=alternative;
  }
  for(const part of parts){
   let result,optional=false;
   if(part.substitution){result=part.substitution;optional=true;}
   else if(/^Recommended\s*:|^Students are (?:strongly )?(?:advised|recommended)|^It is recommended/i.test(part.text)||/^[^;]+\s+(?:is|are)\s+(?:strongly\s+)?recommended[.]?$/i.test(part.text)){
    const recommendation=part.text.replace(/^Recommended\s*:\s*/i,'').replace(/\s+(?:is|are)\s+(?:strongly\s+)?recommended[.]?$/i,'');
    result=evaluateCore(recommendation,settings);optional=true;
   }else if(/^(?:Writing|Quantitative|Breadth[- /]|Writing\/Quantitative)/i.test(part.text)&&D.calendarDesignation(part.text)){
    result={state:'neutral',label:part.text};optional=true;
   }else {result=evaluateCore(part.text,settings,undefined,substitutions);required.push(result);}
   evaluated.push({...part,result,optional});
  }
  const result=required.length?combine('and',required):text?{state:'met',label:'No mandatory prerequisites'}:{state:'unknown',label:'Prerequisite information unavailable'};
  const states=Array.from(text,()=>({state:'neutral',note:''})),courseChecks=[];
  const paint=(a,b,state,note='')=>{for(let i=a;i<b;i++)states[i]={state,note};};
  for(const part of evaluated){
   paint(part.start,part.end,part.result.state,part.optional?'Recommended or alternative pathway':part.result.label);
   if(part.substitution)continue;
   const checks=leaves(part.result);let subject='',previousEnd=-1;
   for(const match of part.text.matchAll(/\b([A-Z]{2,5})\s*(\d{3}[A-Z]?|X99)\b|\b(\d{3}[A-Z]?)\b/g)){
    if(match[1])subject=match[1];
    else if(!subject||!/^\s*(?:,\s*(?:(?:or|and)\s+)?|(?:or|and)\s+)$/i.test(part.text.slice(previousEnd,match.index)))continue;
    const course=subject+(match[2]||match[3]),check=checks.find(c=>c.course===course);
    previousEnd=match.index+match[0].length;
    if(!check)continue;
    let end=previousEnd;const suffix=part.text.slice(end).match(/^\s*,?\s*with\s+(?:a\s+)?(?:minimum\s+)?grade\s+(?:of\s+)?(?:at least\s+)?[ABCD][+-]?/i);if(suffix)end+=suffix[0].length;
    courseChecks.push({course,start:part.start+match.index,end:part.start+end,state:check.state,minimum:check.minimum});
    paint(part.start+match.index,part.start+end,check.state,check.label);
   }
   const unitPrefix=part.text.match(/^(?:Completion of\s+|At least\s+|A minimum of\s+)?(?:one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|thirty|forty-five|\d+(?:\.\d+)?)\s+(?:(?:upper[ -]division|lower[ -]division)\s+)?(?:units|credits)\b[^;.]*/i);
   if(unitPrefix){
    const raw=unitPrefix[0].split(/\s+(?:or|and)\b/i)[0];
    const unitResult=evaluateCore(raw,settings);
    paint(part.start,part.start+raw.length,unitResult.state,leaves(unitResult).map(c=>c.label).join('; '));
   }
   // Non-course conditions keep their original words, with their own result colour.
   for(const check of checks.filter(c=>!c.course)){
    const exact=part.text.toLowerCase().indexOf(String(check.label||'').toLowerCase());
    if(exact>=0&&check.label)paint(part.start+exact,part.start+exact+check.label.length,check.state,check.label);
   }
  }
  const segments=[];
  for(let i=0;i<text.length;){let end=i+1;while(end<text.length&&states[end].state===states[i].state&&states[end].note===states[i].note)end++;segments.push({text:text.slice(i,end),...states[i]});i=end;}
  return {...result,text,segments,courseChecks,children:required};
 }
 window.SFUPrerequisites=Object.freeze({evaluate,grade});

})();
