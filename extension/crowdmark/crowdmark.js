(function () {
  'use strict';
  const api=globalThis.SFUCrowdmarkExport;
  if(!api||location.origin!=='https://app.crowdmark.com'||window!==window.top)return;
  const PREF='course-rmp-helper-v2:crowdmark-export',courseUI=globalThis.SFUCrowdmarkCourseUI;
  let courseBusy=null,normalInterval=null;
  let enabled=true,zipFeedback=true,running=null,lastRoute='',status='',savedUrl='',savedName='',initialized=false;
  const iconPaths={download:'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4 M7 10l5 5 5-5 M12 15V3',course:'M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2v11 M12 10v7 M9 14l3 3 3-3'};
  function button(label,kind,action){
    const b=document.createElement('button');b.type='button';b.className='link--button feather-icon sfu-cm-icon';b.title=label;b.setAttribute('aria-label',label);b.dataset.action=action;b.dataset.sfuCmUi='';
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    for(const [k,v]of Object.entries({viewBox:'0 0 24 24',width:'24',height:'24',fill:'none',stroke:'currentColor','stroke-width':'2','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',class:'feather feather-'+(kind==='course'?'folder':'download')}))svg.setAttribute(k,v);
    const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',iconPaths[kind]);svg.append(path);b.append(svg);return b;
  }
  function clearSaved(){if(savedUrl)URL.revokeObjectURL(savedUrl);savedUrl='';savedName='';}
  function update(){
    for(const b of document.querySelectorAll('.sfu-cm-icon'))b.disabled=!!running||!!courseUI?.job;
    for(const wrap of document.querySelectorAll('.sfu-cm-status-wrap')){
      wrap.hidden=!status;wrap.querySelector('[role="status"]').textContent=status;
      wrap.querySelector('[data-action="cancel"]').hidden=!running;
      const a=wrap.querySelector('a');a.hidden=!savedUrl;if(savedUrl){a.href=savedUrl;a.download=savedName;}
    }
  }
  function show(text){status=text;update();}
  function statusNode(){
    const wrap=document.createElement('div');wrap.className='sfu-cm-status-wrap';wrap.dataset.sfuCmUi='';wrap.hidden=true;
    const text=document.createElement('span');text.setAttribute('role','status');text.setAttribute('aria-live','polite');
    const cancel=document.createElement('button');cancel.type='button';cancel.className='link--button';cancel.dataset.action='cancel';cancel.textContent='Cancel';cancel.onclick=()=>running?.abort();
    const a=document.createElement('a');a.textContent='Download again';a.hidden=true;wrap.append(text,cancel,a);return wrap;
  }
  function save(blob,name){
    clearSaved();savedUrl=URL.createObjectURL(blob);savedName=name;
    const a=document.createElement('a');a.href=savedUrl;a.download=name;document.body.append(a);a.click();a.remove();
  }
  async function exportDocument(doc,feedback,signal,onPage,progress){
    const pages=await api.prepareAssessment(doc,signal,feedback,progress);
    for(let i=0;i<pages.length;i++){
      api.check(signal);progress(`Preparing PDF: page ${i+1} / ${pages.length}…`);
      const page=await api.renderPage(pages[i],feedback,signal,step=>progress(`Page ${i+1} / ${pages.length}: ${step}`));
      await onPage({index:i,total:pages.length,width:page.width,height:page.height,bytes:new Uint8Array(await page.blob.arrayBuffer())});
    }
    return {title:doc.querySelector('h1')?.textContent.trim()||'Work',pages:pages.length};
  }
  async function courseRequest(kind,data={},signal){
    api.check(signal);const result=await api.bounded(()=>chrome.runtime.sendMessage({type:'SFU_CM_COURSE_'+kind,token:courseUI.job?.token,...data}),30000,signal,'The export request timed out. Completed works are still available.');api.check(signal);
    if(!result?.ok)throw Error(result?.error||'Export connection closed.');return result;
  }
  function sameCoursePage(url){const current=new URL(location.href);current.hash='';return current.href===url;}
  function navigateCourse(job,signal){
    api.check(signal);courseUI.message(job.phase==='finish'?'Returning to the course…':'Opening the next page…');courseUI.navigate();location.assign(job.expectedUrl);
  }
  async function packCourse(snapshot){
    const controller=courseUI.begin({...snapshot,phase:'packing'}),signal=controller.signal;running=controller;
    try{
      const {job}=await courseRequest('PACK',{},signal);courseUI.update(job);
      const zip=new api.ZipWriter(),report={format:'sfu-helper-crowdmark/v3',exportedAt:new Date().toISOString(),teacherMarks:job.marks,complete:!job.interrupted&&!job.failed&&job.saved===job.works.length,works:[]};
      for(let i=0;i<job.works.length;i++){
        api.check(signal);const work=job.works[i],entry={title:work.title,url:work.url,pages:work.status==='complete'?work.pages:0,status:work.status==='pending'?'not-exported':work.status};
        if(work.error)entry.error=work.error;
        if(work.status==='complete'){
          const pdf=new api.PdfWriter();
          for(let n=0;n<work.pages;n++){
            courseUI.message(`Building ZIP: ${work.title}. Page ${n+1} / ${work.pages}.`);
            const page=await courseRequest('GET_PAGE',{work:i,index:n},signal);pdf.add(api.base64ToBytes(page.base64),page.width,page.height);
          }
          entry.file=String(i+1).padStart(3,'0')+' - '+api.safeName(work.title)+'.pdf';zip.add(entry.file,new Uint8Array(await pdf.blob().arrayBuffer()));
        }
        report.works.push(entry);
      }
      zip.add('export-report.json',JSON.stringify(report,null,2));
      zip.add('README.txt',`Crowdmark course export: one PDF per complete work.\nTeacher marks: ${job.marks?'included':'hidden'}.\n${report.complete?'All works exported.':'INCOMPLETE: see export-report.json for skipped or unfinished works.'}\n\n`+report.works.map(w=>`${w.title}: ${w.status}, ${w.pages} pages${w.error?' — '+w.error:''}`).join('\n'));
      api.check(signal);const name=api.safeName(job.title)+(report.complete?'':'-partial')+(job.marks?'-with-marks.zip':'-without-marks.zip');
      const summary=`ZIP ready: ${job.saved} PDFs of ${job.works.length}.${report.complete?'':' Only fully collected works were saved.'}`;
      save(zip.blob(),name);courseUI.done(savedUrl,savedName,summary);show(summary);
      // The complete archive is already available before releasing cached pages.
      await chrome.runtime.sendMessage({type:'SFU_CM_COURSE_FINISH',token:job.token}).catch(()=>{});
    }catch(error){if(error.name!=='AbortError')await courseUI.stop(error.message);}
    finally{running=null;update();}
  }
  async function runCourse(job){
    if(job.phase==='stopped')return;
    const controller=courseUI.controller,signal=controller.signal;running=controller;clearSaved();
    try{
      if(job.phase==='packing'){await courseUI.stop('ZIP assembly was interrupted. You can download completed works again.');return;}
      if(!job.documentId||!sameCoursePage(job.expectedUrl)){navigateCourse(job,signal);return;}
      if(job.phase==='finish'){
        if(!job.saved){await courseUI.stop('No works could be saved.');return;}
        await packCourse(job);return;
      }
      let next;
      if(job.phase==='list'){
        courseUI.message('Reading the course work list…');
        await api.waitFor(()=>document.querySelector('.student-assessment-list, .student-assessment-list__table'),45000,signal);
        await api.settle(document.querySelector('main')||document.body,signal);
        next=(await courseRequest('LIST',{works:api.links(document,'assessments'),title:document.querySelector('h1')?.textContent.trim()||job.title},signal)).job;
      }else{
        const work=job.works[job.index],prefix=`Work ${job.index+1} / ${job.works.length}: ${work.title}. `;
        try{
          const result=await exportDocument(document,job.marks,signal,async page=>{
            courseUI.message(prefix+`Page ${page.index+1} / ${page.total}.`);
            const saved=await courseRequest('PAGE',{work:job.index,index:page.index,total:page.total,width:page.width,height:page.height,base64:api.bytesToBase64(page.bytes)},signal);courseUI.update(saved.job);
          },message=>courseUI.message(prefix+message));
          next=(await courseRequest('WORK_DONE',{work:job.index,pages:result.pages,title:result.title},signal)).job;
        }catch(error){api.check(signal);next=(await courseRequest('WORK_DONE',{work:job.index,error:error.message},signal)).job;}
      }
      courseUI.update(next);if(next.phase!=='stopped')navigateCourse(next,signal);
    }catch(error){if(error.name!=='AbortError')await courseUI.stop(error.message);}
    finally{running=null;update();startNormalUI();}
  }
  function launchCourse(job){
    const task=runCourse(job);courseBusy=task;task.finally(()=>{if(courseBusy===task)courseBusy=null;});return task;
  }
  async function downloadWork(){
    if(running)return;
    const marks=api.feedbackVisible(document),nativeControl=api.feedbackControl(document),wasDisabled=nativeControl?.disabled;
    const controller=new AbortController();running=controller;clearSaved();
    if(nativeControl)nativeControl.disabled=true;
    try{
      show('Preparing PDF…');const pdf=new api.PdfWriter();
      const result=await exportDocument(document,marks,controller.signal,page=>pdf.add(page.bytes,page.width,page.height),show);
      api.check(controller.signal);save(pdf.blob(),api.safeName(result.title)+(marks?'-with-marks.pdf':'-without-marks.pdf'));
      show(`PDF ready: ${result.pages} pages · ${marks?'with teacher marks':'without teacher marks'}.`);
    }catch(error){show(error.name==='AbortError'?'Export cancelled.':error.message);}
    finally{if(nativeControl?.isConnected)nativeControl.disabled=wasDisabled;running=null;update();}
  }
  async function downloadCourse(target,marks){
    if(running||!target||courseUI.job)return;
    clearSaved();status='';update();const seed={token:crypto.randomUUID(),phase:'list',title:target.title,works:[],saved:0,failed:0,index:0,marks};
    const controller=courseUI.begin(seed);running=controller;
    try{
      const result=await courseRequest('START',{url:target.url,title:target.title,marks},controller.signal);courseUI.update(result.job);await launchCourse(result.job);
    }catch(error){if(error.name!=='AbortError')await courseUI.stop(error.message);}
    finally{running=null;update();}
  }
  function courseDialog(courses){
    document.getElementById('sfu-cm-course-dialog')?.remove();
    const dialog=document.createElement('dialog');dialog.id='sfu-cm-course-dialog';dialog.dataset.sfuCmUi='';
    const h=document.createElement('h2');h.textContent='Download course';
    const hint=document.createElement('p');hint.textContent='The export runs in this tab with progress shown over the page. Please leave it untouched: clicking, typing, scrolling or switching tabs will stop the process.';
    const select=document.createElement('select');select.setAttribute('aria-label','Course to download');select.hidden=courses.length<2;
    courses.forEach(c=>{const option=document.createElement('option');option.value=c.url;option.textContent=c.title;select.append(option);});
    const title=document.createElement('p');if(courses.length===1)title.textContent=courses[0].title;
    const label=document.createElement('label'),checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.checked=zipFeedback;checkbox.dataset.action='zip-marks';label.append(checkbox,document.createTextNode('Include teacher marks & comments'));
    const actions=document.createElement('div');actions.className='sfu-cm-dialog-actions';
    const cancel=document.createElement('button');cancel.type='button';cancel.className='button';cancel.textContent='Cancel';cancel.onclick=()=>dialog.close();
    const start=document.createElement('button');start.type='button';start.className='button button--primary';start.textContent='Download ZIP';start.dataset.action='start-course';
    start.onclick=()=>{zipFeedback=checkbox.checked;chrome.storage.local.set({[PREF]:{zipFeedback}}).catch(()=>{});const course=courses.find(c=>c.url===select.value)||courses[0];dialog.close();downloadCourse(course,zipFeedback);};
    actions.append(cancel,start);dialog.append(h,hint,title,select,label,actions);dialog.addEventListener('click',event=>{if(event.target===dialog){const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();}});document.body.append(dialog);dialog.showModal();
  }
  function mount(){
    if(!initialized||!document.documentElement)return;
    // Clean up the old standalone panel if the page was saved with version 3.17.0.
    document.getElementById('sfu-crowdmark-export')?.remove();document.documentElement.classList.remove('sfu-cm-hide-feedback');
    const route=location.pathname;
    if(lastRoute!==route){if(lastRoute)running?.abort();lastRoute=route;document.querySelectorAll('[data-sfu-cm-ui]:not(#sfu-cm-course-overlay)').forEach(n=>n.remove());if(!running){status='';clearSaved();}}
    if(!enabled||!/^\/student(?:\/|$)/.test(route)){document.querySelectorAll('[data-sfu-cm-ui]:not(#sfu-cm-course-overlay)').forEach(n=>n.remove());return;}
    const workUrl=api.studentUrl(location.href,'assessments');
    if(workUrl){
      let actions=document.querySelector('.score-view__actions');
      // Submitted assignments awaiting grades have no score-view toolbar.
      // Add a download action to their own header without entering edit mode.
      if(!actions&&document.querySelector('.assigned-submit__submission-review')){
        const header=document.querySelector('.cm-assignment__header-inner-wrap, .cm-assignment__header');
        if(header){
          actions=header.querySelector('.sfu-cm-submission-actions');
          if(!actions){actions=document.createElement('div');actions.className='sfu-cm-submission-actions';actions.dataset.sfuCmUi='';header.append(actions);}
        }
      }
      if(!actions||actions.querySelector('[data-action="work"]'))return;
      const b=button('Download PDF','download','work');b.onclick=downloadWork;actions.append(b,statusNode());update();return;
    }
    const main=document.querySelector('main');if(!main||document.querySelector('[data-action="course"]'))return;
    const courseUrl=api.studentUrl(location.href,'courses'),title=main.querySelector('h1')?.textContent.trim()||'Course';
    const courses=courseUrl?[{url:courseUrl,title}]:api.links(document,'courses');if(!courses.length)return;
    const header=main.querySelector('.main-header, header')||main.querySelector('h1')?.parentElement;if(!header)return;
    const b=button('Download course ZIP','course','course');b.onclick=()=>courseDialog(courses);
    const group=header.querySelector('.button-group');
    if(group){const li=document.createElement('li');li.dataset.sfuCmUi='';b.className='button feather-icon sfu-cm-icon';li.append(b);group.append(li);}else{const tools=document.createElement('span');tools.className='sfu-cm-course-tools';tools.dataset.sfuCmUi='';tools.append(b);header.append(tools);}
    header.after(statusNode());update();
  }
  function startNormalUI(){
    if(normalInterval)return;initialized=true;mount();normalInterval=setInterval(mount,750);
  }
  async function init(){
    if(!courseUI)throw Error('Course export controls did not load. Reload the extension and page.');
    courseUI.onPartial=async()=>{if(courseBusy)await courseBusy;const snapshot=courseUI.job;if(snapshot?.phase==='stopped'&&snapshot.saved){const task=packCourse(snapshot);courseBusy=task;await task;courseBusy=null;}};
    courseUI.onDismiss=async()=>{if(courseBusy)await courseBusy;const token=courseUI.job?.token;if(token)await chrome.runtime.sendMessage({type:'SFU_CM_COURSE_DISCARD',token}).catch(()=>{});courseUI.dismiss();mount();update();};
    const job=await courseUI.ready;
    try{const data=await chrome.storage.local.get([PREF,'course-rmp-helper-v2:settings']);zipFeedback=data[PREF]?.zipFeedback??data[PREF]?.feedback??true;enabled=data['course-rmp-helper-v2:settings']?.helperEnabled!==false;}catch{}
    if(job&&job.phase!=='stopped')await launchCourse(job);else startNormalUI();
    chrome.storage.onChanged.addListener((changes,area)=>{if(area!=='local')return;if(changes['course-rmp-helper-v2:settings']){enabled=changes['course-rmp-helper-v2:settings'].newValue?.helperEnabled!==false;if(!enabled){running?.abort();void courseUI.stop('The extension was disabled. Export stopped.');}mount();}if(changes[PREF])zipFeedback=changes[PREF].newValue?.zipFeedback??true;});
    window.addEventListener('pagehide',()=>{clearInterval(normalInterval);running?.abort();clearSaved();},{once:true});
  }
  init().catch(error=>show(error.message));
})();
