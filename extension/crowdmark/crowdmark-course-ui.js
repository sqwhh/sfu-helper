/* Full-screen progress and trusted-input guard for the user's current tab. */
(function () {
 'use strict';
 if(window!==window.top||location.origin!=='https://app.crowdmark.com')return;
 let job=null,controller=null,host=null,root=null,active=false,checking=true,earlyInput='',plannedNavigation=false,suppressClickUntil=0,message='';
 const ui={onPartial:null,onDismiss:null};
 const send=m=>globalThis.SFUCrowdmarkExport.bounded(()=>chrome.runtime.sendMessage(m),15000,undefined,'The export connection timed out.').then(r=>{if(!r?.ok)throw Error(r?.error||'Export connection closed.');return r;});
 function mount(){
  if(host?.isConnected)return true;
  if(!document.documentElement)return false;
  host=document.createElement('div');host.id='sfu-cm-course-overlay';host.dataset.sfuCmUi='';
  host.style.cssText='all:initial!important;position:fixed!important;inset:0!important;display:block!important;z-index:2147483647!important;';
  root=host.attachShadow({mode:'open'});
  root.innerHTML=`<style>:host{color-scheme:light}.shade{position:fixed;inset:0;display:grid;place-items:center;padding:24px;box-sizing:border-box;background:rgba(15,23,42,.55);font:15px/1.5 system-ui,sans-serif;color:#172b36;overscroll-behavior:contain}.card{box-sizing:border-box;width:min(520px,100%);max-height:calc(100vh - 48px);overflow:auto;background:#fff;border:1px solid #dce5e9;border-radius:18px;padding:28px;box-shadow:0 20px 80px #0004}h2{font-size:23px;line-height:1.25;margin:0 0 16px}.warning{background:#fff4d9;border-radius:9px;padding:12px;margin:16px 0;font-weight:600}.counts{font-size:18px;font-weight:650;margin:10px 0}.current{overflow-wrap:anywhere;min-height:45px;color:#4b6170}progress{width:100%;height:12px;accent-color:#168571}button,a{font:600 14px/1.3 system-ui;display:inline-block;padding:11px 15px;border:1px solid #c6d2d9;border-radius:9px;background:#fff;color:#173f4d;text-decoration:none;cursor:pointer}button.primary,a{background:#147d6b;border-color:#147d6b;color:#fff}.actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:20px}[hidden]{display:none!important}.failed{font-size:13px;color:#85611a}
  @media screen {
    .shade { color:var(--sfu-cm-dark-text,#172b36) }
    .card { background:var(--sfu-cm-dark-panel,#fff); border-color:var(--sfu-cm-dark-border,#dce5e9) }
    .current { color:var(--sfu-cm-dark-muted,#4b6170) }
    .warning { background:var(--sfu-cm-dark-control,#fff4d9) }
    .failed { color:var(--sfu-cm-dark-muted,#85611a) }
    button:not(.primary) {
      background:var(--sfu-cm-dark-control,#fff);
      border-color:var(--sfu-cm-dark-border,#c6d2d9);
      color:var(--sfu-cm-dark-text,#173f4d)
    }
  }
  </style><div class="shade"><section class="card" role="dialog" aria-modal="true" aria-labelledby="heading"><h2 id="heading">Downloading course</h2><div role="status" aria-live="polite"><div class="counts" data-counts></div><progress max="1" value="0"></progress><p class="failed" data-failed></p><p class="current" data-current></p></div><p class="warning" data-warning>Please leave this tab untouched until the export finishes.<br>Clicking, typing, scrolling or leaving this tab will stop the export.</p><div class="actions"><button data-action="course-stop">Stop</button><button class="primary" data-action="course-partial" hidden>Download completed works</button><a data-action="course-again" hidden>Download again</a><button data-action="course-dismiss" hidden>Close</button></div></section></div>`;
  root.querySelector('[data-action="course-stop"]').onclick=()=>stop('Export stopped by the Stop button.');
  root.querySelector('[data-action="course-partial"]').onclick=()=>ui.onPartial?.();
  root.querySelector('[data-action="course-dismiss"]').onclick=()=>ui.onDismiss?.();
  document.documentElement.append(host);return true;
 }
 function paint(){
  if(!job||!mount())return;
  const stopped=job.phase==='stopped',done=job.phase==='done',total=job.works?.length||0,processed=(job.saved||0)+(job.failed||0),remaining=Math.max(0,total-processed);
  root.querySelector('h2').textContent=done?(job.saved===total&&!job.failed?'Course saved':'Completed works saved'):stopped?'Export stopped':'Downloading course';
  root.querySelector('[data-counts]').textContent=total?`Completed: ${job.saved} of ${total} · Remaining: ${remaining}`:'Reading the work list…';
  root.querySelector('progress').max=total||1;root.querySelector('progress').value=processed;
  root.querySelector('[data-failed]').textContent=job.failed?`Unavailable works: ${job.failed}`:'';
  root.querySelector('[data-current]').textContent=stopped?job.reason:message||(job.phase==='list'?'Loading course…':job.works?.[job.index]?.title||'Building ZIP…');
  root.querySelector('[data-warning]').hidden=stopped||done;
  root.querySelector('[data-action="course-stop"]').hidden=stopped||done;
  root.querySelector('[data-action="course-partial"]').hidden=!stopped||!job.saved;
  root.querySelector('[data-action="course-dismiss"]').hidden=!stopped&&!done;
 }
 function begin(next){job=next;message='';controller=new AbortController();active=next.phase!=='stopped';plannedNavigation=false;if(!active)controller.abort();paint();return controller;}
 function update(next){if(controller?.signal.aborted&&next.phase!=='stopped')return;job=next;if(next.phase==='stopped'){active=false;controller?.abort();}paint();}
 async function stop(reason){
  if(!active||!job)return;
  active=false;plannedNavigation=false;controller?.abort();job={...job,phase:'stopped',reason};paint();
  try{const result=await send({type:'SFU_CM_COURSE_STOP',token:job.token,reason});if(job?.token===result.job?.token)update(result.job);}catch{}
 }
 function input(event){
  if(!event.isTrusted)return;
  // Suppress the click that completes a cancelling gesture, but let a new
  // deliberate pointer gesture use the stopped panel immediately.
  if(!active&&(event.type==='pointerdown'||event.type==='touchstart'))suppressClickUntil=0;
  if(event.type==='click'&&performance.now()<suppressClickUntil){event.preventDefault();event.stopImmediatePropagation();return;}
  if(checking&&!active){earlyInput='User interaction detected. Export stopped.';return;}
  if(!active)return;
  const stopButton=event.composedPath().some(n=>n?.dataset?.action==='course-stop');
  // Let the Stop button finish its own pointer gesture before hiding it.
  if(stopButton&&(event.type==='pointerdown'||event.type==='touchstart'))return;
  event.preventDefault();event.stopImmediatePropagation();
  if(event.type==='pointerdown'||event.type==='touchstart')suppressClickUntil=performance.now()+700;
  void stop(stopButton?'Export stopped by the Stop button.':'User interaction detected. Export stopped.');
 }
 for(const name of ['pointerdown','touchstart','keydown','wheel','click','contextmenu'])window.addEventListener(name,input,{capture:true,passive:false});
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&!plannedNavigation)void stop('You left the tab. Export stopped.');});
 window.addEventListener('pagehide',()=>{if(!plannedNavigation)void stop('The page changed. Export stopped.');});
 const observer=new MutationObserver(()=>{if(job&&!host?.isConnected)paint();});observer.observe(document,{childList:true,subtree:true});
 Object.assign(ui,{begin,update,stop,message(value){message=value;paint();},navigate(){plannedNavigation=true;},dismiss(){active=false;controller?.abort();job=null;host?.remove();host=null;},done(url,name,summary){active=false;plannedNavigation=false;job={...job,phase:'done'};message=summary;paint();const link=root.querySelector('[data-action="course-again"]');link.href=url;link.download=name;link.hidden=false;}});
 // State remains live across progress updates.
 Object.defineProperties(ui,{job:{get:()=>job},controller:{get:()=>controller}});
 ui.ready=send({type:'SFU_CM_COURSE_CHECK'}).then(async result=>{checking=false;if(result.job){begin(result.job);if(active&&(earlyInput||document.hidden))await stop(earlyInput||'You left the tab. Export stopped.');}return job;},()=>{checking=false;return null;});
 globalThis.SFUCrowdmarkCourseUI=ui;
})();
