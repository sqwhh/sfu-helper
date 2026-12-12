(function(){
  'use strict';
  if(globalThis.SFUMyScheduleShare || !globalThis.SFUShareSnapshot)return;
  const KEY='course-rmp-helper-v2:settings';
  let enabled=true,timer=null,theme="auto";
  const boundButtons=new WeakSet();
  function copy(box,button){
    try {SFUShareSnapshot.copy(SFUShareSnapshot.enrollmentModel(document,box),button,theme);}
    catch(error){SFUShareSnapshot.showError(error);}
  }
  function button(label,box){
    const b=document.createElement('button');b.type='button';b.className=box?'sfu-share-course':'sfu-share-copy mdl-button mdl-js-button disable-no-results disable-no-crf';b.textContent=label;b.dataset.sfuShareUi='true';b.dataset.sfuHelperUi='true';
    b.setAttribute('aria-label',box?'Copy this course enrollment statistics as a PNG':'Copy the weekly schedule and all selected course statistics as a PNG');
    // Section details can be inside a native selection label. Cancel its default
    // activation as well as bubbling so copying never selects/pins a class.
    for(const type of ['pointerdown','mousedown','keydown','keyup'])b.addEventListener(type,e=>e.stopPropagation());
    b.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();copy(box,b);});boundButtons.add(b);return b;
  }
  function mount(){
    // Remove the old full-width helper banner, including controls from saved DOM.
    document.querySelectorAll('.sfu-share-toolbar').forEach(n=>n.remove());
    if(!enabled){globalThis.SFUSemesterDifficulty?.mount(null);document.querySelectorAll('.sfu-share-copy,.sfu-share-course').forEach(n=>n.remove());return;}
    const boxes=Array.from(document.querySelectorAll('.course_box'));
    const host=document.querySelector('#createShareLink')?.parentElement;
    globalThis.SFUSemesterDifficulty?.mount(boxes.length ? host : null);
    let overview=null;
    document.querySelectorAll('.sfu-share-copy').forEach(b=>{
      if(!overview && boxes.length && host && boundButtons.has(b))overview=b;
      else b.remove();
    });
    if(boxes.length && host){
      overview ||= button('Copy',null);
      // Use the same native flat-button row as Print and Share.
      if(host.firstElementChild!==overview)host.prepend(overview);
    }
    boxes.forEach(box=>{
      const legend=box.querySelector('.legend_table.computer-only') || box;
      const selected=legend.querySelector('.selection_row .legendSelect.is-checked, .selection_row input:checked')?.closest('.selection_row') || legend.querySelector('.selection_row');
      const marker=box.querySelector('.course_title') && selected?.querySelector('.type_block');
      const anchor=marker?.nextElementSibling?.classList.contains('course_state')?marker.nextElementSibling:marker;
      let control=null;
      box.querySelectorAll('.sfu-share-course').forEach(b=>{
        if(!control && anchor && boundButtons.has(b))control=b;
        else b.remove();
      });
      if(!anchor)return;
      control ||= button('Copy stats',box);
      if(anchor.nextElementSibling!==control)anchor.insertAdjacentElement('afterend',control);
    });
  }
  function schedule(){clearTimeout(timer);timer=setTimeout(mount,180);}
  function apply(settings){theme=settings?.theme || "auto";enabled=settings?.helperEnabled!==false && settings?.rmpMyScheduleEnabled!==false;mount();}
  function start(){
    chrome.storage.local.get(KEY).then(data=>apply(data[KEY])).catch(()=>mount());
    chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local' && changes[KEY])apply(changes[KEY].newValue);});
    new MutationObserver(changes=>{
      if(changes.some(change=> !change.target.closest?.('[data-sfu-share-ui]') &&
        (change.type==='attributes' || [...change.addedNodes,...change.removedNodes].some(n=>n.nodeType!==1 || !n.hasAttribute('data-sfu-share-ui')))))schedule();
    }).observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['class','checked']});
  }
  globalThis.SFUMyScheduleShare={mount};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
