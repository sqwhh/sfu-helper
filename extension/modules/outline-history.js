"use strict";
(() => {
  const API = 'https://www.sfu.ca/bin/wcm/course-outlines?';
  const WEB = 'https://www.sfu.ca/outlines.html?';
  const KEY = 'course-rmp-helper-v2:outline-history-v2:';
  const seasons = ['spring', 'summer', 'fall'];
  const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();
  const text = value => {const d=new DOMParser().parseFromString(String(value || ''),'text/html');return clean(d.body.textContent);};
  const termIndex = c => c.year * 3 + seasons.indexOf(c.season);
  const termLabel = c => `${c.season[0].toUpperCase()+c.season.slice(1)} ${c.year}`;
  const path = c => `${c.year}/${c.season}/${c.subject.toLowerCase()}/${c.number.toLowerCase()}${c.section?'/'+c.section.toLowerCase():''}`;
  function nameKey(value) {
    let name=clean(value).replace(/\([^)]*\)/g,'').replace(/^(professor|prof\.?|dr\.?)\s+/i,'');
    if(name.includes(',')){const [last,...first]=name.split(',');name=first.join(' ')+' '+last;}
    return name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  }
  const assigned = name => Boolean(nameKey(name))&&!/\b(stan sessional|sessional|tba|tbd|unassigned|staff|instructor not assigned)\b/i.test(name);
  function instructorNames(data) {
    return (Array.isArray(data?.instructor)?data.instructor:[]).map(i=>({name:clean(i.name || `${i.commonName || i.firstName || ''} ${i.lastName || ''}`),keys:[i.name,`${i.firstName || ''} ${i.lastName || ''}`,`${i.commonName || i.firstName || ''} ${i.lastName || ''}`].map(nameKey).filter(Boolean)}));
  }
  function sameInstructors(data,names) {
    const people=instructorNames(data);
    return names.length>0&&names.every(n=>people.some(p=>p.keys.includes(nameKey(n))));
  }
  function readContext(doc=document) {
    const a=doc.querySelector('#outlinenote a[href*="outlines"]');
    const match=a?.getAttribute('href')?.match(/\?(\d{4})\/(spring|summer|fall)\/([a-z]{2,6})\/(\d{3}[a-z]?)\/([a-z]\d{3})/i);
    if(!match||!doc.querySelector('#outlineinfo'))return null;
    const row=Array.from(doc.querySelectorAll('#courseinfo tr')).find(r=>/^instructors?$/i.test(clean(r.querySelector('th')?.textContent)));
    const cell=row?.querySelector('td');
    const wrappers=Array.from(cell?.querySelectorAll('.sfu-rmp-prof-wrapper') || []);
    const names=wrappers.length?wrappers.map(n=>n.dataset.sfuRmpRawName || n.querySelector('.sfu-rmp-name')?.textContent):[cell?.dataset.sfuRmpOriginalText ?? cell?.innerText ?? cell?.textContent ?? ''];
    return {year:Number(match[1]),season:match[2].toLowerCase(),subject:match[3].toUpperCase(),number:match[4].toUpperCase(),section:match[5].toUpperCase(),names:names.flatMap(n=>String(n || '').split(/\n|;|\s+and\s+/)).map(clean).filter(assigned)};
  }
  function substantive(value) {return Boolean(text(value))&&!/^(n\/?a|none|tba|tbd|not (?:yet )?available|to be announced|coming soon|not yet published|outline (?:is )?(?:not (?:yet )?available|forthcoming)|see (?:the )?(?:course )?outline)[.!]?$/i.test(text(value));}
  function hasOutline(data) {
    const info=data?.info || {};
    // Catalogue credit exclusions, default notes, books and materials can be present
    // before the instructor publishes an outline. They are supporting data, not proof.
    const details=substantive(info.courseDetails)&&text(info.courseDetails)!==text(info.description);
    const grading=Array.isArray(data?.grades)&&data.grades.some(g=>substantive(g.description)&&substantive(g.weight)&&!/^0(?:\.0+)?\s*%?$/.test(clean(g.weight)));
    return Boolean(details||grading);
  }
  function validOutline(data,c) {
    const info=data?.info;
    if(!info||clean(info.dept).toUpperCase()!==c.subject||clean(info.number).toUpperCase()!==c.number||clean(info.section).toUpperCase()!==c.section.toUpperCase())return false;
    if(info.outlinePath&&clean(info.outlinePath).toLowerCase()!==path(c))return false;
    if(info.term){const t=window.SFUCourseInsights?.parseTerm(info.term);if(t?.season&&(t.year!==c.year||t.season!==c.season))return false;}
    return hasOutline(data);
  }
  // Rebuild rich text using a formatting allowlist; never copy executable outline markup.
  function rich(value) {
    const source=new DOMParser().parseFromString(String(value || ''),'text/html');
    source.querySelectorAll('script,style,iframe,object,embed,svg,math,form,input,button,template').forEach(n=>n.remove());
    const fragment=document.createDocumentFragment();
    const allowed=new Set(['P','DIV','SPAN','BR','STRONG','B','EM','I','U','UL','OL','LI','H2','H3','H4','TABLE','THEAD','TBODY','TR','TH','TD','BLOCKQUOTE','A','SUP','SUB']);
    function copy(node,parent){
      if(node.nodeType===3){parent.append(document.createTextNode(node.textContent));return;}
      if(node.nodeType!==1)return;
      let out=parent;
      if(allowed.has(node.tagName)){
        out=document.createElement(node.tagName.toLowerCase());
        if(node.tagName==='A')try{const url=new URL(node.getAttribute('href'),WEB);if(['https:','http:'].includes(url.protocol)){out.href=url.href;out.rel='noopener noreferrer';}}catch{}
        parent.append(out);
      }
      Array.from(node.childNodes).forEach(child=>copy(child,out));
    }
    Array.from(source.body.childNodes).forEach(n=>copy(n,fragment));return fragment;
  }
  function category(description) {
    const label=text(description);
    const s=label.toLowerCase()
      .replace(/\b(?:assig(?:n)?ments?|assignements?|asssignments?)\b/g,'assignments')
      .replace(/\b(?:honmework|homwork|home\s+work)\b/g,'homework')
      .replace(/\b(?:quizes?|quizzess?)\b/g,'quizzes');
    const groups=[];
    if(/\b(assignments?|homeworks?|exercises?|problem\s*sets?|quizz?(?:es)?|online questions?)\b/.test(s))groups.push('Assignments & quizzes');
    const nonFinal=s.replace(/\bfinal\s+(?:exams?|examinations?|tests?)\b/g,'');
    if(/\b(mid[ -]?terms?|tests?|exams?|examinations?)\b/.test(nonFinal))groups.push('Tests & midterms');
    if(/\bprojects?\b/.test(s))groups.push('Projects');
    if(/\b(labs?|laborator\w*)\b/.test(s))groups.push('Labs');
    if(/\b(participation|attendance|clickers?|interactive sessions?)\b/.test(s))groups.push('Participation');
    if(/\bpresentations?\b/.test(s))groups.push('Presentations');
    if(/\b(essays?|papers?|reports?)\b/.test(s))groups.push('Papers & reports');
    // "Final Project" and "Final Presentation" retain their activity type.
    if(/\bfinal\s+(?:exams?|examinations?|tests?)\b/.test(s)||/\bfinal\s*(?:$|[:(&/+]|and\b)/.test(s)||/\bfinal\b/.test(s)&&!groups.length)groups.push('Final exam');
    if(!groups.length)return 'Other assessments';
    // A shared weight spanning different groups remains a shared group; never split it.
    return groups.join(' + ');
  }
  function gradingScheme(data) {
    if(!Array.isArray(data?.grades)||!data.grades.length)return null;
    const components={};let total=0;
    for(const g of data.grades){
      const weight=clean(g.weight).match(/^(\d+(?:\.\d+)?)\s*%?$/);const label=category(g.description);
      if(!weight||!label)return null;
      const n=Number(weight[1]);if(n>100)return null;total+=n;components[label]=(components[label] || 0)+n;
    }
    // Ranges, "each", bonus credit and incomplete schemes are not comparable percentages.
    if(Math.abs(total-100)>.5)return null;
    return components;
  }
  function summarize(records) {
    const distinct=new Map();
    for(const r of records){const scheme=gradingScheme(r.data);if(!scheme)continue;
      const signature=JSON.stringify([r.context.year,r.context.season,instructorNames(r.data).map(p=>nameKey(p.name)).sort(),(r.data.grades || []).map(g=>[text(g.description).toLowerCase(),clean(g.weight)]).sort()]);
      if(!distinct.has(signature))distinct.set(signature,{...r,scheme});
    }
    const samples=Array.from(distinct.values()),labels=Array.from(new Set(samples.flatMap(s=>Object.keys(s.scheme))));
    return {samples,rows:labels.map(label=>{
      const weights=samples.map(s=>s.scheme[label] || 0);
      const members=Array.from(new Set(samples.flatMap(s=>(s.data.grades || []).filter(g=>category(g.description)===label&&Number.parseFloat(g.weight)>0).map(g=>text(g.description))))).sort((a,b)=>a.localeCompare(b));
      return {label,members,mean:weights.reduce((a,b)=>a+b,0)/samples.length,min:Math.min(...weights),max:Math.max(...weights),count:weights.filter(n=>n>0).length};
    }).filter(r=>r.mean>0).sort((a,b)=>b.mean-a.mean || a.label.localeCompare(b.label))};
  }
  async function load(context,{getJson,getHistory=async()=>null,active=()=>true,onProgress=()=>{}}) {
    const cache=new Map();let failures=0;
    async function get(query){
      const url=API+query;if(cache.has(url))return cache.get(url);
      const promise=(async()=>{
        let saved;try{saved=JSON.parse(localStorage.getItem(KEY+query) || 'null');}catch{}
        const isCurrent=query===path(context);
        if(!isCurrent&&saved?.expires>Date.now())return saved.data;
        let data=null;try{data=await getJson(url,7000,{bypassCache:isCurrent});}catch{failures++;}
        if(data?.errorMessage)data=null;
        // Missing/current outlines are rechecked on the next visit, never persist a miss.
        if(!isCurrent&&data&&(Array.isArray(data)||hasOutline(data)))try{localStorage.setItem(KEY+query,JSON.stringify({data,expires:Date.now()+(data.info?6:1)*3600000}));}catch{}
        return data;
      })();cache.set(url,promise);return promise;
    }
    onProgress({stage:'current'});
    const current=await get(path(context));
    if(validOutline(current,context))return {kind:'current',data:current,context};
    if(!active())return null;
    onProgress({stage:'history'});
    let history=null;try{history=await getHistory(context.subject+context.number);}catch{failures++;}
    const now=new Date(),currentIndex=now.getFullYear()*3+(now.getMonth()<4?0:now.getMonth()<8?1:2);
    const limit=Math.min(termIndex(context)-1,currentIndex);
    const known=(history?.instructors || []).flatMap(i=>[...(i.terms || []),...(i.offeringHistory || []).map(o=>o.term)]).map(t=>window.SFUCourseInsights?.parseTerm(t)).filter(t=>t?.season&&t.year>=2010&&termIndex(t)<=limit);
    let indexes=Array.from(new Set(known.map(termIndex))).sort((a,b)=>b-a).slice(0,24);
    // If CourSys has no dated history, scan the last eight years of terms.
    if(!history?.full||!indexes.length){
      const recent=Array.from({length:24},(_,i)=>limit-i).filter(i=>i>=2010*3);
      indexes=Array.from(new Set([...indexes,...recent])).sort((a,b)=>b-a).slice(0,24);
    }
    // Complete CourSys history lets us try the assigned instructor's dated terms
    // first, in descending order, without fetching unrelated instructors' outlines.
    if(history?.full&&context.names.length===1){
      const wanted=nameKey(context.names[0]);
      const own=(history.instructors || []).filter(i=>[i.name,i.displayName,...(i.aliases || [])].some(n=>nameKey(n)===wanted));
      const ownIndexes=new Set(own.flatMap(i=>[...(i.terms || []),...(i.offeringHistory || []).map(o=>o.term)]).map(t=>window.SFUCourseInsights?.parseTerm(t)).filter(t=>t?.season).map(termIndex));
      indexes=[...indexes.filter(i=>ownIndexes.has(i)),...indexes.filter(i=>!ownIndexes.has(i))];
    }
    onProgress({stage:'terms',completed:0,total:indexes.length});
    const records=[];let searched=0;
    for(const index of indexes){
      if(!active())return null;
      const c={...context,year:Math.floor(index/3),season:seasons[index%3],section:''};searched++;
      onProgress({stage:'terms',term:termLabel(c),completed:searched-1,total:indexes.length});
      const sections=await get(path(c));
      if(!Array.isArray(sections)){onProgress({stage:'terms',term:termLabel(c),completed:searched,total:indexes.length});continue;}
      const lecture=sections.filter(s=>/^[a-z]\d{3}$/i.test(s.value || '')&&s.classType!=='n'&&(!s.sectionCode||['LEC','SEM','STU','IND','PRA','LAB','FLD'].includes(s.sectionCode)));
      const termRecords=[];
      onProgress({stage:'sections',term:termLabel(c),completed:searched-1,total:indexes.length,sectionsDone:0,sectionsTotal:lecture.length});
      for(let start=0;start<lecture.length;start+=4){
        if(!active())return null;
        const chunk=await Promise.all(lecture.slice(start,start+4).map(async section=>{
          const previous={...c,section:String(section.value).toUpperCase()},data=await get(path(previous));
          return validOutline(data,previous)?{data,context:previous}:null;
        }));termRecords.push(...chunk.filter(Boolean));
        onProgress({stage:'sections',term:termLabel(c),completed:searched-1,total:indexes.length,sectionsDone:Math.min(start+4,lecture.length),sectionsTotal:lecture.length});
      }
      onProgress({stage:'terms',term:termLabel(c),completed:searched,total:indexes.length});
      const matching=termRecords.filter(r=>sameInstructors(r.data,context.names)).sort((a,b)=>Number(b.context.section===context.section)-Number(a.context.section===context.section));
      if(matching.length)return {kind:'previous',...matching[0],searched};
      records.push(...termRecords);
    }
    return {kind:'statistics',summary:summarize(records),records,searched,failures,assignedNames:context.names};
  }
  const number = n => String(Math.round(n*10)/10);
  const weightText = value => {const w=clean(value);return /^\d+(?:\.\d+)?(?:\s*[–-]\s*\d+(?:\.\d+)?)?$/.test(w)?w+'%':w || 'not specified';};
  function addRow(tbody,label,value,isRich=true){
    if(!substantive(value))return;
    const row=document.createElement('tr');row.className='dynamic sfu-outline-history-row';
    const th=document.createElement('th');th.scope='row';th.textContent=label;
    const td=document.createElement('td');if(isRich)td.append(rich(value));else td.textContent=value;
    row.append(th,td);tbody.append(row);return td;
  }
  function outlineRows(tbody,data){
    const info=data.info;
    addRow(tbody,'Course Details',info.courseDetails);
    addRow(tbody,'Educational Goals',info.educationalGoals);
    addRow(tbody,'Material & Supplies',info.materials);
    for(const [key,label] of [['requiredText','Required Text'],['recommendedText','Recommended Text']]){
      const books=(data[key] || []).map(b=>b.details).filter(substantive);if(books.length){const row=document.createElement('tr');row.className='dynamic sfu-outline-history-row';const th=document.createElement('th');th.scope='row';th.textContent=label;const cell=document.createElement('td');books.forEach(book=>{const p=document.createElement('p');p.append(rich(book));cell.append(p);});row.append(th,cell);tbody.append(row);}
    }
    if(data.grades?.length||substantive(info.gradingNotes)){
      const row=document.createElement('tr');row.className='dynamic sfu-outline-history-row';const th=document.createElement('th');th.scope='row';th.textContent='Grading';const td=document.createElement('td');
      if(data.grades?.length){const ul=document.createElement('ul');data.grades.forEach(g=>{const li=document.createElement('li');li.textContent=`${text(g.description)}, ${weightText(g.weight)}`;ul.append(li);});td.append(ul);}
      if(substantive(info.gradingNotes)){const p=document.createElement('p');p.append(rich(info.gradingNotes));td.append(p);}row.append(th,td);tbody.append(row);
    }
    addRow(tbody,'Notes',info.notes);
  }
  let state=null,sequence=0;
  function cleanup(){
    sequence++;state?.observer?.disconnect();
    // Also remove stale helper markup from restored/saved pages or a previous injection.
    document.querySelectorAll('#sfu-outline-history-note,.sfu-outline-history-row').forEach(n=>n.remove());
    document.querySelectorAll('.sfu-outline-history-active').forEach(n=>n.classList.remove('sfu-outline-history-active'));
    state=null;
  }
  function nativePresent(table){
    const description=Array.from(document.querySelectorAll('#courseinfo tr')).find(r=>/^calendar description$/i.test(clean(r.querySelector('th')?.textContent)))?.querySelector('td')?.textContent;
    return Array.from(table.tBodies).flatMap(body=>Array.from(body.rows)).some(row=>{
      if(row.classList.contains('sfu-outline-history-row'))return false;
      const label=clean(row.querySelector('th')?.textContent),cell=row.querySelector('td');
      if(!cell||!substantive(cell.textContent))return false;
      if(/^course details$/i.test(label))return text(cell.innerHTML)!==clean(description);
      if(/^grading$/i.test(label))return /\d+(?:\.\d+)?\s*%|pass[ /-]*fail/i.test(cell.textContent);
      return false;
    });
  }
  function loadingNote(){
    const note=document.createElement('div');note.id='sfu-outline-history-note';note.className='sfu-outline-loading sfu-skeleton-deferred';
    note.setAttribute('role','status');note.setAttribute('aria-live','polite');note.setAttribute('aria-busy','true');
    note.innerHTML='<div class="sfu-outline-loading-heading"><strong>Searching course outlines</strong><span class="sfu-outline-loading-count"></span></div><div class="sfu-outline-loading-detail">Checking the current section…</div><div class="sfu-rmp-skeleton-lines" aria-hidden="true"><i class="sfu-rmp-skeleton-shape"></i><i class="sfu-rmp-skeleton-shape"></i><i class="sfu-rmp-skeleton-shape"></i></div><div class="sfu-outline-loading-bar" role="progressbar" aria-label="Outline search progress" data-indeterminate="true"><span class="sfu-outline-loading-fill"></span></div>';
    return note;
  }
  function showProgress(note,progress){
    const detail=note.querySelector('.sfu-outline-loading-detail'),count=note.querySelector('.sfu-outline-loading-count'),bar=note.querySelector('.sfu-outline-loading-bar');
    if(!detail||!bar)return;
    const known=Number(progress.total)>0;
    bar.dataset.indeterminate=String(!known);
    if(known){bar.setAttribute('aria-valuemin','0');bar.setAttribute('aria-valuemax',String(progress.total));bar.setAttribute('aria-valuenow',String(progress.completed || 0));bar.querySelector('span').style.width=`${(progress.completed || 0)/progress.total*100}%`;}
    else{bar.removeAttribute('aria-valuenow');bar.querySelector('span').style.removeProperty('width');}
    if(count)count.textContent=known?`${progress.completed || 0}/${progress.total} terms`:'';
    detail.textContent=progress.stage==='current'?'Checking the current section…':progress.stage==='history'?'Current outline has no course details or grading. Loading teaching history…':progress.stage==='sections'?`${progress.term} · ${progress.sectionsDone}/${progress.sectionsTotal} sections checked…`:progress.term?`Checking ${progress.term}…`:'Checking previous semesters…';
  }
  function render(result,s){
    s.note.replaceChildren();s.note.className='helptext';s.note.removeAttribute('aria-busy');s.table.classList.add('sfu-outline-history-active');
    if(!result){s.note.textContent='Previous outlines could not be loaded. Try reloading the page.';return;}
    if(result.kind==='previous'||result.kind==='current'){
      const isPast=result.kind==='previous',label=termLabel(result.context),names=instructorNames(result.data).map(p=>p.name).join(', ');
      s.note.append(document.createTextNode(isPast?`Current outline unavailable. Showing ${names}'s outline from `:'Published outline: '));
      const link=document.createElement('a');link.href=WEB+path(result.context);link.textContent=`${label} · ${result.context.section}`;s.note.append(link);
      if(isPast)s.note.append(document.createTextNode('. Previous offering; requirements may change.'));
      outlineRows(s.table.tBodies[0] || s.table.createTBody(),result.data);return;
    }
    s.note.textContent=result.assignedNames.length?`No previous published outline found for ${result.assignedNames.join(', ')} in ${result.searched} checked terms. Historical grading for this course:`:'Instructor not assigned. Historical grading for this course:';
    const {summary,records}=result;
    const td=addRow(s.table.tBodies[0] || s.table.createTBody(),'Past grading','Historical grading',false);td.replaceChildren();
    if(!summary.samples.length){td.textContent='No complete numeric grading schemes were available to compare.';}
    else{
      const p=document.createElement('p');p.textContent=`Grouped averages across ${summary.samples.length} published grading scheme${summary.samples.length===1?'':'s'}; components are added within each outline before averaging; an absent group counts as 0%. Historical reference, not this section’s confirmed grading.`;td.append(p);
      const table=document.createElement('table');table.className='sfu-outline-grading-summary';
      const head=document.createElement('thead');const tr=document.createElement('tr');['Component','Average weight','Range','Used in'].forEach(label=>{const th=document.createElement('th');th.scope='col';th.textContent=label;tr.append(th);});head.append(tr);table.append(head);
      const body=document.createElement('tbody');summary.rows.forEach(r=>{
        const tr=document.createElement('tr'),label=document.createElement('td');label.textContent=r.label;
        if(r.members?.length){
          const details=document.createElement('details');details.className='sfu-outline-group-members';
          const heading=document.createElement('summary');heading.textContent='Included labels';details.append(heading);
          const list=document.createElement('ul');r.members.forEach(value=>{const li=document.createElement('li');li.textContent=value;list.append(li);});details.append(list);label.append(details);
        }
        tr.append(label);[`${number(r.mean)}%`,r.min===r.max?`${number(r.min)}%`:`${number(r.min)}–${number(r.max)}%`,`${r.count}/${summary.samples.length}`].forEach(value=>{const cell=document.createElement('td');cell.textContent=value;tr.append(cell);});body.append(tr);
      });table.append(body);const scroll=document.createElement('div');scroll.className='sfu-outline-grading-scroll';scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Historical grading percentages');scroll.append(table);td.append(scroll);
    }
    if(records.length){const details=document.createElement('details'),heading=document.createElement('summary');heading.textContent=`View ${records.length} source outline${records.length===1?'':'s'}`;details.append(heading);const list=document.createElement('ul');records.forEach(r=>{const li=document.createElement('li'),link=document.createElement('a');link.href=WEB+path(r.context);link.textContent=`${termLabel(r.context)} · ${r.context.section} · ${instructorNames(r.data).map(p=>p.name).join(', ') || 'Instructor not listed'}`;li.append(link);li.append(document.createTextNode(' — '+(r.data.grades || []).map(g=>`${text(g.description)}: ${weightText(g.weight)}`).join('; ')));if(!gradingScheme(r.data))li.append(document.createTextNode(' (excluded from average: incomplete or non-numeric scheme)'));list.append(li);});details.append(list);td.append(details);}
  }
  function mount({enabled,getJson,getHistory}={}){
    if(location.hostname!=='coursys.sfu.ca')return;
    const context=readContext(),table=document.querySelector('#outlineinfo');
    if(!enabled||!context||!table){cleanup();return;}
    const identity=JSON.stringify([path(context),context.names]);
    if(state?.identity===identity&&state.table===table)return;
    cleanup();if(nativePresent(table))return;
    const token=sequence,note=loadingNote();
    document.querySelector('#outlinenote').after(note);
    const s=state={identity,table,note};
    const active=()=>state===s&&sequence===token&&!nativePresent(table)&&table.isConnected;
    s.observer=new MutationObserver(()=>{if(nativePresent(table))cleanup();});s.observer.observe(table,{childList:true,subtree:true});
    load(context,{getJson,getHistory,active,onProgress:progress=>{if(active())showProgress(s.note,progress);}}).then(result=>{if(active())render(result,s);}).catch(()=>{if(active())render(null,s);});
  }
  window.SFUOutlineHistory={readContext,nameKey,sameInstructors,hasOutline,validOutline,category,gradingScheme,summarize,rich,load,mount,cleanup};
})();
