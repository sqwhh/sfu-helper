/* Same-tab course export. Session metadata survives navigation/worker restarts;
 * JPEG pages stay in extension-owned IndexedDB until download or dismissal. */
'use strict';
const CM_COURSE_PREFIX='sfu-helper-crowdmark-course:',CM_COURSE_ORIGIN='https://app.crowdmark.com',cmCourseQueues=new Map();
function cmCoursePage(raw,kind){try{const u=new URL(raw);return u.origin===CM_COURSE_ORIGIN&&!u.search&&!u.hash&&new RegExp('^/student/'+kind+'/[^/]+/?$').test(u.pathname);}catch{return false;}}
function cmCourseCanonical(raw){try{const u=new URL(raw);u.hash='';return u.href;}catch{return '';}}
function cmCourseSender(sender){try{return new URL(sender.url).origin===CM_COURSE_ORIGIN&&Number.isInteger(sender.tab?.id)&&sender.frameId===0&&typeof sender.documentId==='string';}catch{return false;}}
function cmCourseSerial(id,action){const next=(cmCourseQueues.get(id)||Promise.resolve()).catch(()=>{}).then(action);cmCourseQueues.set(id,next);return next.finally(()=>{if(cmCourseQueues.get(id)===next)cmCourseQueues.delete(id);});}
async function cmCourseGet(id){return (await chrome.storage.session.get(CM_COURSE_PREFIX+id))[CM_COURSE_PREFIX+id]||null;}
async function cmCourseSet(job){job.updatedAt=Date.now();await chrome.storage.session.set({[CM_COURSE_PREFIX+job.tabId]:job});return {ok:true,job};}
function cmCourseDB(){return new Promise((resolve,reject)=>{
 const request=indexedDB.open('sfu-helper-crowdmark-pages',1);let ended=false;
 const timer=setTimeout(()=>{ended=true;reject(Error('Opening export storage timed out.'));},10000);
 const fail=error=>{if(ended)return;ended=true;clearTimeout(timer);reject(error);};
 request.onupgradeneeded=()=>request.result.createObjectStore('pages');
 request.onsuccess=()=>{if(ended){request.result.close();return;}ended=true;clearTimeout(timer);resolve(request.result);};
 request.onerror=()=>fail(request.error);request.onblocked=()=>fail(Error('Export storage is busy. Close older export tabs and retry.'));
});}
async function cmCourseDBRequest(mode,action){const db=await cmCourseDB();try{return await new Promise((resolve,reject)=>{
 const tx=db.transaction('pages',mode),store=tx.objectStore('pages');let result,ended=false;
 const finish=error=>{if(ended)return;ended=true;clearTimeout(timer);error?reject(error):resolve(result);};
 const timer=setTimeout(()=>{finish(Error('Saving export pages timed out.'));try{tx.abort();}catch{}},15000);
 tx.oncomplete=()=>finish();tx.onerror=tx.onabort=()=>finish(tx.error||Error('Could not save export pages.'));
 try{const request=action(store);if(request)request.onsuccess=()=>{result=request.result;};}catch(error){try{tx.abort();}catch{}finish(error);}
});}finally{db.close();}}
function cmCoursePutPage(token,work,index,value){return cmCourseDBRequest('readwrite',s=>s.put(value,[token,work,index]));}
function cmCourseReadPage(token,work,index){return cmCourseDBRequest('readonly',s=>s.get([token,work,index]));}
function cmCourseDeletePages(token,work){const low=[token,work??0,0],high=[token,work??Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER];return cmCourseDBRequest('readwrite',s=>s.delete(IDBKeyRange.bound(low,high)));}
async function cmCourseDiscard(job){await chrome.storage.session.remove(CM_COURSE_PREFIX+job.tabId);await cmCourseDeletePages(job.token);return {ok:true,job:null};}
async function cmCoursePrune(){const all=await chrome.storage.session.get(null),active=new Set(Object.entries(all).filter(([k])=>k.startsWith(CM_COURSE_PREFIX)).map(([,v])=>v.token));await cmCourseDBRequest('readwrite',store=>{const request=store.openCursor();request.onsuccess=()=>{const cursor=request.result;if(!cursor)return;if(!active.has(cursor.key[0]))cursor.delete();cursor.continue();};});}
function cmCourseText(raw,fallback='',limit=300){return typeof raw==='string'?raw.trim().slice(0,limit)||fallback:fallback;}
function cmCourseBytes(raw){if(typeof raw!=='string'||raw.length>45*1024*1024)throw Error('Invalid PDF page data.');const binary=atob(raw),bytes=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);if(bytes[0]!==255||bytes[1]!==216)throw Error('Invalid JPEG page.');return bytes;}
function cmCourseBase64(bytes){let value='';for(let i=0;i<bytes.length;i+=16384)value+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(value);}
async function cmCourseStop(job,reason){job.phase='stopped';job.reason=cmCourseText(reason,'Export stopped.',200);return cmCourseSet(job);}
async function cmCourseHandle(m,sender){
 const tabId=sender.tab.id;let job=await cmCourseGet(tabId);
 if(m.type==='SFU_CM_COURSE_CHECK'){
  if(!job)return {ok:true,job:null};
  if(job.phase==='stopped')return {ok:true,job};
  if(job.expectedUrl!==cmCourseCanonical(sender.url))return cmCourseStop(job,'The page changed. Export stopped.');
  if(job.documentId&&job.documentId!==sender.documentId)return cmCourseStop(job,'The page was reloaded. Export stopped.');
  job.documentId=sender.documentId;return cmCourseSet(job);
 }
 if(m.type==='SFU_CM_COURSE_START'){
  if(job)throw Error('An export already exists in this tab. Close its progress panel first.');
  if(!/^\/student(?:\/|$)/.test(new URL(sender.url).pathname)||!cmCoursePage(m.url,'courses')||typeof m.token!=='string'||!/^[a-zA-Z0-9-]{20,80}$/.test(m.token))throw Error('Invalid course export request.');
  await cmCoursePrune();
  // Crowdmark can change courses with history navigation in the original
  // document. Always start from a fresh course document before binding it.
  job={token:m.token,tabId,courseUrl:m.url,expectedUrl:m.url,documentId:null,title:cmCourseText(m.title,'Course'),marks:m.marks===true,phase:'list',works:[],index:0,saved:0,failed:0,totalBytes:0,createdAt:new Date().toISOString()};return cmCourseSet(job);
 }
 if(!job||m.token!==job.token)throw Error('Export session expired.');
 if(m.type==='SFU_CM_COURSE_STOP')return cmCourseStop(job,m.reason);
 if(m.type==='SFU_CM_COURSE_DISCARD')return cmCourseDiscard(job);
 if(job.phase==='stopped'&&m.type!=='SFU_CM_COURSE_PACK')throw Error('Export stopped.');
 if(m.type==='SFU_CM_COURSE_PACK'){
  if(!['finish','stopped'].includes(job.phase)||!job.saved)throw Error('No complete works are ready to download.');
  if(job.documentId&&job.documentId!==sender.documentId&&job.phase!=='stopped')throw Error('Export document changed.');
  job.interrupted=job.phase==='stopped';job.phase='packing';job.documentId=sender.documentId;job.expectedUrl=cmCourseCanonical(sender.url);return cmCourseSet(job);
 }
 if(job.documentId!==sender.documentId||job.expectedUrl!==cmCourseCanonical(sender.url))throw Error('Export document changed.');
 if(m.type==='SFU_CM_COURSE_LIST'){
  if(job.phase!=='list'||!Array.isArray(m.works)||m.works.length>2000)throw Error('Invalid course work list.');
  const unique=new Map();for(const work of m.works){if(!cmCoursePage(work.url,'assessments'))throw Error('Invalid work link.');if(!unique.has(work.url))unique.set(work.url,{url:work.url,title:cmCourseText(work.title,'Work'),status:'pending',pages:0,bytes:0});}
  job.title=cmCourseText(m.title,job.title);job.works=[...unique.values()];
  if(!job.works.length)return cmCourseStop(job,'This course has no available works.');
  job.phase='work';job.expectedUrl=job.works[0].url;job.documentId=null;return cmCourseSet(job);
 }
 if(m.type==='SFU_CM_COURSE_PAGE'){
  if(job.phase!=='work'||m.work!==job.index)throw Error('Wrong work for this export.');
  const work=job.works[job.index];
  if(m.index!==work.pages||!Number.isInteger(m.total)||m.total<1||m.total>2000||m.index>=m.total||(work.totalPages&&work.totalPages!==m.total))throw Error('PDF pages arrived out of order.');
  if(!Number.isInteger(m.width)||!Number.isInteger(m.height)||m.width<1||m.height<1||Math.max(m.width,m.height)>16000||m.width*m.height>48000000)throw Error('Invalid PDF page size.');
  const bytes=cmCourseBytes(m.base64);if(work.bytes+bytes.length>400*1024*1024||job.totalBytes+bytes.length>700*1024*1024)throw Error('This export is too large. Download works individually.');
  await cmCoursePutPage(job.token,job.index,m.index,{bytes,width:m.width,height:m.height});work.pages++;work.totalPages=m.total;work.bytes+=bytes.length;job.totalBytes+=bytes.length;return cmCourseSet(job);
 }
 if(m.type==='SFU_CM_COURSE_WORK_DONE'){
  if(job.phase!=='work'||m.work!==job.index)throw Error('Wrong work for this export.');
  const work=job.works[job.index];
  if(m.error){await cmCourseDeletePages(job.token,job.index);job.totalBytes-=work.bytes;work.status='skipped';work.error=cmCourseText(m.error,'Export failed.',500);work.pages=0;work.bytes=0;job.failed++;}
  else{if(!work.pages||work.pages!==m.pages||work.pages!==work.totalPages)throw Error('Incomplete work.');work.status='complete';work.title=cmCourseText(m.title,work.title);job.saved++;}
  job.index++;job.documentId=null;
  if(job.index===job.works.length){job.phase='finish';job.expectedUrl=job.courseUrl;}else job.expectedUrl=job.works[job.index].url;
  return cmCourseSet(job);
 }
 if(m.type==='SFU_CM_COURSE_GET_PAGE'){
  if(job.phase!=='packing'||!Number.isInteger(m.work)||!Number.isInteger(m.index)||m.index<0||job.works[m.work]?.status!=='complete'||m.index>=job.works[m.work].pages)throw Error('Unavailable PDF page.');
  const page=await cmCourseReadPage(job.token,m.work,m.index);if(!page)throw Error('A saved page is missing.');return {ok:true,base64:cmCourseBase64(page.bytes),width:page.width,height:page.height};
 }
 if(m.type==='SFU_CM_COURSE_FINISH'){
  if(job.phase!=='packing')throw Error('Export is not ready.');return cmCourseDiscard(job);
 }
 throw Error('Unknown course export request.');
}
function cmCourseMessage(m,sender){if(!cmCourseSender(sender))return Promise.reject(Error('Crowdmark top-level document required.'));return cmCourseSerial(sender.tab.id,()=>cmCourseHandle(m,sender));}
chrome.runtime.onMessage.addListener((m,sender,respond)=>{if(!m?.type?.startsWith('SFU_CM_COURSE_'))return;cmCourseMessage(m,sender).then(respond,error=>respond({ok:false,error:error.message}));return true;});
chrome.tabs?.onRemoved?.addListener(tabId=>{cmCourseSerial(tabId,async()=>{const job=await cmCourseGet(tabId);if(job)await cmCourseDiscard(job);}).catch(()=>{});});
