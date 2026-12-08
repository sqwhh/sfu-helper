'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../extension/crowdmark/crowdmark-course-background.js'),'utf8');
const token='12345678-1234-1234-1234-123456789abc',course='https://app.crowdmark.com/student/courses/a',work='https://app.crowdmark.com/student/assessments/a';
const owner={url:course,tab:{id:100},frameId:0,documentId:'course-doc'};
function broker(){
 const data={},pages=new Map(),c={SFUCrowdmarkExport:require('../extension/crowdmark/crowdmark-export-core.js'),URL,Uint8Array,Error,Date,Number,Map,Set,Promise,atob,btoa,chrome:{storage:{session:{get:async key=>key===null?structuredClone(data):{[key]:structuredClone(data[key])},set:async value=>Object.assign(data,structuredClone(value)),remove:async key=>{delete data[key];}}},runtime:{onStartup:{addListener(){}}},tabs:{onRemoved:{addListener(){}}}}};
 vm.createContext(c);vm.runInContext(source,c);
 c.cmCoursePrune=async()=>{};c.cmCoursePutPage=async(t,w,n,p)=>pages.set(JSON.stringify([t,w,n]),structuredClone(p));c.cmCourseReadPage=async(t,w,n)=>pages.get(JSON.stringify([t,w,n]));c.cmCourseDeletePages=async(t,w)=>{for(const key of pages.keys()){const [a,b]=JSON.parse(key);if(a===t&&(w===undefined||w===b))pages.delete(key);}};
 return {c,data,pages,send:(type,extra={},sender=owner)=>c.cmCourseMessage({type:'SFU_CM_COURSE_'+type,token,...extra},sender)};
}
async function start(b){await b.send('START',{url:course,title:'Course',marks:true});await b.send('CHECK');return b.send('LIST',{works:[{url:work,title:'A'}],title:'Course'});}
const page={work:0,index:0,total:1,width:100,height:120,base64:'/9gBAg=='};
test('Course export stays scoped to the initiating top-level tab and document',async()=>{
 const b=broker();await assert.rejects(b.send('START',{url:'https://evil.test/x'}),/Invalid/);await assert.rejects(b.send('START',{url:course},{...owner,frameId:1}),/top-level/);
 await b.send('START',{url:course});await assert.rejects(b.send('START',{url:course}),/already exists/);
 await assert.rejects(b.send('LIST',{works:[]},{...owner,tab:{id:101}}),/expired/);
 await assert.rejects(b.send('LIST',{works:[]},{...owner,documentId:'other'}),/document changed/);
});
test('Course export restores its queue and stored pages across full same-tab navigation and worker restart',async()=>{
 const b=broker();await start(b);const worker={...owner,url:work,documentId:'work-doc'};await b.send('CHECK',{},worker);await b.send('PAGE',page,worker);await b.send('WORK_DONE',{work:0,pages:1,title:'A'},worker);
 const resumed=broker();Object.assign(resumed.data,structuredClone(b.data));for(const [key,value]of b.pages)resumed.pages.set(key,value);
 const back={...owner,documentId:'course-return'};const checked=await resumed.send('CHECK',{},back);assert.equal(checked.job.phase,'finish');assert.equal(checked.job.saved,1);
 await resumed.send('PACK',{},back);const got=await resumed.send('GET_PAGE',{work:0,index:0},back);assert.equal(got.base64,page.base64);await resumed.send('FINISH',{},back);assert.equal(resumed.pages.size,0);assert.equal(Object.keys(resumed.data).length,0);
});
test('Course export rejects duplicate, out-of-order, incomplete and invalid page data',async()=>{
 const b=broker();await start(b);const worker={...owner,url:work,documentId:'work-doc'};await b.send('CHECK',{},worker);
 await assert.rejects(b.send('PAGE',{...page,index:1},worker),/order/);await assert.rejects(b.send('PAGE',{...page,base64:'AAAA'},worker),/JPEG/);await assert.rejects(b.send('PAGE',{...page,width:16001},worker),/size/);
 await assert.rejects(b.send('WORK_DONE',{work:0,pages:1},worker),/Incomplete/);await b.send('PAGE',page,worker);await assert.rejects(b.send('PAGE',page,worker),/order/);
});
test('Course export stops on refresh or an unexpected URL instead of continuing automatically',async()=>{
 for(const sender of [{...owner,url:work,documentId:'new-doc'},{...owner,url:'https://app.crowdmark.com/student/assessments/elsewhere',documentId:'work-doc'}]){
  const b=broker();await start(b);await b.send('CHECK',{}, {...owner,url:work,documentId:'work-doc'});const r=await b.send('CHECK',{},sender);assert.equal(r.job.phase,'stopped');await assert.rejects(b.send('PAGE',page,sender),/stopped/);
 }
});
test('Input cancellation keeps only complete works available for a partial download',async()=>{
 const b=broker();await b.send('START',{url:course});await b.send('CHECK');await b.send('LIST',{works:[{url:work,title:'A'},{url:work+'2',title:'B'}]});
 const a={...owner,url:work,documentId:'a'};await b.send('CHECK',{},a);await b.send('PAGE',page,a);await b.send('WORK_DONE',{work:0,pages:1},a);
 const second={...owner,url:work+'2',documentId:'b'};await b.send('CHECK',{},second);await b.send('STOP',{reason:'User interaction'},second);await assert.rejects(b.send('PAGE',{...page,work:1},second),/stopped/);
 const packed=await b.send('PACK',{},second);assert.equal(packed.job.interrupted,true);assert.equal(packed.job.saved,1);assert.equal((await b.send('GET_PAGE',{work:0,index:0},second)).base64,page.base64);await assert.rejects(b.send('GET_PAGE',{work:1,index:0},second),/Unavailable/);
 await b.send('FINISH',{},second);assert.equal(b.pages.size,0);
});
test('Course export serializes pending page writes before a stop and forbids later writes',async()=>{
 const b=broker();await start(b);const worker={...owner,url:work,documentId:'work-doc'};await b.send('CHECK',{},worker);
 await Promise.all([b.send('PAGE',page,worker),b.send('STOP',{reason:'Clicked'},worker)]);assert.equal((await b.send('CHECK',{},worker)).job.phase,'stopped');await assert.rejects(b.send('WORK_DONE',{work:0,pages:1},worker),/stopped/);
 await b.send('DISCARD',{},worker);assert.equal(b.pages.size,0);assert.equal(Object.keys(b.data).length,0);
});
test('Course export deletes cached pages from an unavailable work and reports it as skipped',async()=>{
 const b=broker();await start(b);const worker={...owner,url:work,documentId:'work-doc'};await b.send('CHECK',{},worker);await b.send('PAGE',page,worker);const r=await b.send('WORK_DONE',{work:0,error:'Unavailable'},worker);assert.equal(r.job.failed,1);assert.equal(r.job.works[0].status,'skipped');assert.equal(r.job.works[0].pages,0);assert.equal(b.pages.size,0);
});

test('Course export starts with an unbound document and requires a fresh course check',async()=>{
 const b=broker(),started=await b.send('START',{url:course});assert.equal(started.job.documentId,null);await assert.rejects(b.send('LIST',{works:[{url:work}]}),/document changed/);await b.send('CHECK',{}, {...owner,documentId:'fresh-course'});await b.send('LIST',{works:[{url:work}]},{...owner,documentId:'fresh-course'});
});
