'use strict';
(() => {
 const attribute='data-sfu-prerequisite-state';
 const markerClass='sfu-native-course-eligibility';
 function creditRestricted(node){
  if(node.kind==='exclusion'&&node.state==='unmet')return true;
  return (node.children||node.checks||[]).some(creditRestricted);
 }
 function showEligibility(description,result){
  let marker=description.querySelector('.'+markerClass);
  if(!marker){marker=document.createElement('span');marker.className=markerClass;description.appendChild(marker);}
  const text=result.state==='met'?'✓ Can take':result.state==='unmet'?(creditRestricted(result)?'× Credit restricted':'× Prerequisites not met'):'? Needs review';
  if(marker.dataset.state!==result.state)marker.dataset.state=result.state;
  if(marker.textContent!==text)marker.textContent=text;
 }

 function refresh(settings={},enabled=true,root=document){
  if(!/\/students\/calendar\//.test(location.pathname))return 0;
  const D=window.SFUCourseData,E=window.SFUPrerequisites;
  if(!D||!E)return 0;
  const descriptions=[...root.querySelectorAll('.course-description')];let count=0;
  for(const description of descriptions){
   const links=[...description.querySelectorAll('a[href]')];
   if(!enabled){links.forEach(link=>link.removeAttribute(attribute));description.querySelector('.'+markerClass)?.remove();continue;}
   // Keep our own marker out of the next evaluation. It must not become a rule.
   const native=description.cloneNode(true);native.querySelectorAll('.'+markerClass).forEach(marker=>marker.remove());
   const text=D.clean(native.textContent),match=/\b(?:Prerequisites?|Corequisites?)\s*:\s*/i.exec(text);
   if(!match){links.forEach(link=>link.removeAttribute(attribute));description.querySelector('.'+markerClass)?.remove();continue;}
   const from=match.index+match[0].length,requirements=text.slice(from),result=E.evaluate(requirements,settings);
   for(const link of links){
    let course='';
    try{const url=new URL(link.getAttribute('href'),document.baseURI),parts=url.pathname.match(/\/courses\/([a-z]+)\/(\d{3}[a-z]?|x99)(?:\.html|\/|$)/i);if(parts&&/(^|\.)sfu\.ca$/.test(url.hostname))course=D.code(parts[1]+parts[2]);}catch{}
    if(!course){link.removeAttribute(attribute);continue;}
    const range=document.createRange();range.selectNodeContents(description);range.setEndBefore(link);
    // Match offsets in the same whitespace-normalized text the evaluator uses.
    const prefix=range.toString().replace(/\s+/g,' ').trimStart(),start=prefix.length-from;
    if(start<0){link.removeAttribute(attribute);continue;}
    const labelLength=D.clean(link.textContent).length;
    const check=result.courseChecks.find(check=>check.course===course&&check.start<start+labelLength+1&&check.end>start);
    const state=check?.state || E.evaluate(D.pretty(course),settings).state;
    // Unverified history/grades retain the site's normal link style.
    if(state==='met'||state==='unmet'&&result.state==='unmet'){if(link.getAttribute(attribute)!==state)link.setAttribute(attribute,state);count++;}
    else link.removeAttribute(attribute);
   }
   showEligibility(description,result);
  }
  return count;
 }
 window.SFUCalendarPrerequisites=Object.freeze({refresh});
})();
