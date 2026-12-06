'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{context,plain}=require('./helpers/runtime.cjs'),corpus=require('./fixtures/public-outlines.json');
function load(){const r=context();for(const f of ['modules/course-data.js','modules/course-insights.js','modules/wqb.js','modules/outline-history.js'])r.load(f);return r;}
for(const item of corpus.responses)test('Official outline: '+item.url.split('?')[1],async()=>{
 assert.ok(item.data?.info,item.error);const rt=load(),{SFUOutlineHistory:O,SFUWqb:W,SFUCourseData:D}=rt.window;
 const p=item.url.split('?')[1].split('/'),context={year:Number(p[0]),season:p[1],subject:p[2].toUpperCase(),number:p[3],section:p[4].toUpperCase()},code=context.subject+context.number;
 assert.equal(O.validOutline(item.data,{...context,number:'999'}),false,'wrong-course fallback rejected');
 assert.equal(O.validOutline(item.data,{...context,year:2025}),false,'wrong-term fallback rejected');
 const scheme=O.gradingScheme(item.data);if(scheme)assert.ok(Math.abs(Object.values(scheme).reduce((a,b)=>a+b,0)-100)<.5);
 rt.c.fetch=async url=>{assert.equal(url,item.url);return new Response(JSON.stringify(item.data),{status:200,headers:{'content-type':'application/json'}});};
 const facts=await W.fetchFacts({course:code,termId:`${p[0]}-${p[1]}`,section:p[4]});
 assert.equal(facts.verified,true);assert.equal(facts.credits,Number(item.data.info.units));assert.deepEqual(plain(facts.wqb),plain(D.designations(item.data.info.designation)));
});
test('Actual CMPT354 grading oracle: 40 assignments, 20 midterm, 40 final',()=>{const r=load(),item=corpus.responses.find(x=>x.url.includes('/cmpt/354/'));assert.deepEqual(plain(r.window.SFUOutlineHistory.gradingScheme(item.data)),{'Assignments & quizzes':40,'Tests & midterms':20,'Final exam':40});});
test('Actual MATH152 groups three 14% midterms without losing weight',()=>{const r=load(),item=corpus.responses.find(x=>x.url.includes('/math/152/'));assert.deepEqual(plain(r.window.SFUOutlineHistory.gradingScheme(item.data)),{'Assignments & quizzes':18,'Tests & midterms':42,'Final exam':40});});
test('Actual ECON103 has a four-unit course and four assessment groups',()=>{const r=load(),item=corpus.responses.find(x=>x.url.includes('/econ/103/'));assert.equal(item.data.info.units,'4');assert.deepEqual(plain(r.window.SFUOutlineHistory.gradingScheme(item.data)),{'Assignments & quizzes':10,Participation:10,'Tests & midterms':35,'Final exam':45});});
test('Rich outline content drops scripts, event handlers and javascript links',()=>{const r=load(),fragment=r.window.SFUOutlineHistory.rich('<p onclick="evil()">Safe <strong>text</strong><a href="javascript:evil()">link</a><script>evil()</script><iframe src="https://evil.invalid"></iframe></p>');const box=r.window.document.createElement('div');box.append(fragment);assert.ok(box.textContent.includes('Safe'));assert.equal(box.querySelectorAll('script,iframe,[onclick],[href^="javascript:"]').length,0);});
