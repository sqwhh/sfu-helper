'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const values=new Map();
// Only the pure grading/name/loader helpers run here; full DOM integration uses saved CourSys fixtures.
const sandbox={window:{},Date,URL,DOMParser:class{parseFromString(s){return {body:{textContent:s.replace(/<[^>]*>/g,'')}};}},localStorage:{getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)}};
for(const f of ['modules/course-insights.js','modules/outline-history.js'])vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../extension',f),'utf8'),sandbox);
const H=sandbox.window.SFUOutlineHistory,plain=v=>JSON.parse(JSON.stringify(v));
const c={year:2027,season:'spring',subject:'CMPT',number:'354',section:'D100',names:['Ester, Martin']};
const data=(year=2026,name='Martin Ester',grades=[['Assignments & quizzes',40],['Midterm exam',20],['Final exam',40]])=>({info:{dept:'CMPT',number:'354',section:'D100',outlinePath:`${year}/spring/cmpt/354/d100`,courseDetails:'Published outline'},instructor:[{name}],grades:grades.map(([description,weight])=>({description,weight:String(weight)}))});
(async()=>{
 for(const label of ['Assignments','Assigments','Assignement','Honmework','Homework','Exercises: biweekly','Assignments and Quizzes','Assignments/ Quizzes'])assert.equal(H.category(label),'Assignments & quizzes',label);
 for(const label of ['Test 1 (October 3)','Test 2 (November 17)','Midterm Test 3','Midterm exams'])assert.equal(H.category(label),'Tests & midterms',label);
 assert.equal(H.category('Final Project (Due: Last day of classes or earlier)'),'Projects');
 assert.equal(H.category('Final Presentation'),'Presentations');
 assert.equal(H.category('Assignments and project'),'Assignments & quizzes + Projects');
 const grouped=H.gradingScheme({grades:[{description:'Assignments',weight:'15'},{description:'Quizzes',weight:'15'},{description:'Midterm 1',weight:'20'},{description:'Test 2',weight:'10'},{description:'Final',weight:'40'}]});
 assert.equal(grouped['Assignments & quizzes'],30);assert.equal(grouped['Tests & midterms'],30);assert.equal(grouped['Final exam'],40);
 const draft={info:{...data(2027).info,courseDetails:undefined,notes:'Students with credit for MATH 155 may not take this course for further credit.',materials:'Standard textbook',gradingNotes:'Default departmental policy'},grades:[]};
 assert(!H.hasOutline(draft),'catalogue notes, default policies and materials do not prove publication');
 assert(!H.validOutline(draft,c));
 assert(!H.hasOutline({info:{courseDetails:'Not yet available.'}}));
 assert(!H.hasOutline({info:{},grades:[{description:'Final exam',weight:'0'}]}));
 assert(H.sameInstructors(data(),c.names));assert(!H.sameInstructors(data(),['Other, Martin']));assert(H.validOutline(data(),{...c,year:2026}));assert(!H.validOutline(data(),c));
 assert.equal(H.gradingScheme(data(2026,'Martin Ester',[['Final',50]])),null);
 assert.equal(H.gradingScheme(data(2026,'Martin Ester',[['Final','50–60'],['Assignments & quizzes',50]])),null);
 const record=(d,section='D100')=>({data:d,context:{...c,year:2026,section}});
 const stats=H.summarize([record(data()),record(data(),'D200'),record(data(2026,'Another Teacher',[['Final exam',60],['Quizzes',40]]))]);
 assert.equal(stats.samples.length,2);assert.equal(stats.rows.find(r=>r.label==='Assignments & quizzes').mean,40);assert.equal(stats.rows.find(r=>r.label==='Final exam').mean,50);
 const calls=[];const adapter={getHistory:async()=>({instructors:[{terms:['Spring 2026','Spring 2027','Spring 2028']}]}),getJson:async(url,timeout,options)=>{const query=url.split('?')[1];calls.push({query,options});if(query==='2026/spring/cmpt/354')return [{value:'d100',classType:'e'},{value:'d101',classType:'n'}];if(query==='2026/spring/cmpt/354/d100')return data();return null;}};
 const progress=[];const result=await H.load(c,{...adapter,onProgress:p=>progress.push(p)});assert(progress.some(p=>p.stage==='current'));assert(progress.some(p=>p.stage==='history'));assert(progress.some(p=>p.stage==='sections'&&p.sectionsTotal>0));assert.equal(result.kind,'previous');assert.equal(result.context.year,2026);assert(calls[0].options.bypassCache);assert(!calls.some(c=>c.query.includes('2028')||c.query.endsWith('d101')));
 assert.deepEqual(plain(result.data.grades.map(g=>g.weight)),['40','20','40']);
 // A missing outline and cached general section data cannot hide newly published current content.
 const current=await H.load(c,{getJson:async()=>data(2027),getHistory:async()=>{throw Error('history should not be needed');}});assert.equal(current.kind,'current');
 const other=await H.load({...c,names:['New Teacher']},adapter);assert.equal(other.kind,'statistics');assert.equal(other.summary.samples.length,1);
 const priorityCalls=[];
 const preferred=await H.load(c,{getHistory:async()=>({full:true,instructors:[{name:'Martin Ester',terms:['Spring 2024']},{name:'Another Teacher',terms:['Spring 2026']}]}),getJson:async url=>{const q=url.split('?')[1];priorityCalls.push(q);if(q==='2027/spring/cmpt/354/d100')return draft;if(q==='2024/spring/cmpt/354')return [{value:'d100',classType:'e'}];if(q==='2024/spring/cmpt/354/d100')return data(2024);return null;}});
 assert.equal(preferred.kind,'previous');assert.equal(preferred.context.year,2024);assert.equal(priorityCalls[1],'2024/spring/cmpt/354','complete history prioritizes the actual assigned instructor’s dated terms');
 console.log('Outline history: exact instructor/term, current publication priority/cache bypass, historical search, section exclusions, distinct complete grading schemes and zero-aware averages passed.');
})().catch(e=>{console.error(e);process.exit(1);});
