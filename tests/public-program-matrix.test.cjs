'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{parseHTML}=require('linkedom'),{context}=require('./helpers/runtime.cjs');
const corpus=require('./fixtures/public-programs.json'),rt=context();
for(const f of ['course-relations.js','data/wqb-catalog.js','modules/course-data.js','modules/course-equivalents.js','modules/program-progress.js','modules/program-pathways.js','modules/program-units.js'])rt.load(f);
const {SFUCourseData:D,SFUProgramProgress:P,SFUProgramUnits:U}=rt.window;
test('Corpus retains every major/joint-major in the bundled program index',()=>{rt.load('data/program-pathway-catalog.js');const expected=Object.keys(rt.window.SFUProgramPathwayCatalog.pages).filter(k=>/\/(?:major|joint-major)\//.test(k));assert.equal(corpus.programs.length,expected.length);for(const key of expected)assert.ok(corpus.programs.some(p=>p.url.endsWith('/programs/'+key)),key);});
for(const fixture of corpus.programs)test('Real SFU matrix: '+fixture.title+' — '+fixture.url.split('/programs/')[1],()=>{
 assert.equal(crypto.createHash('sha256').update(fixture.html).digest('hex'),fixture.fixtureSha256);
 const {document}=parseHTML(fixture.html),model=P.parseProgram(document);assert.ok(model);
 const parsed=U.parse(model),selection=U.defaults(parsed);
 const options=[...new Map(model.groups.flatMap(g=>g.slots.flat()).map(o=>[o.course,o])).values()];
 const make=(grade,status)=>D.collect({takenCourseSemesters:[{termId:'2026-fall',courseRecords:options.map(o=>({course:o.course,credits:o.credits,grade,status}))}]});
 const empty=U.evaluate(parsed,[],null,selection);assert.ok(empty.target>0);assert.equal(empty.completed,0);
 for(const [grade,status] of [['F','Taken'],['','Taken'],['A','Planned'],['A','In Progress']])assert.equal(U.evaluate(parsed,make(grade,status),null,selection).completed,0,`${grade}/${status} cannot complete units`);
 const passed=make('A','Taken'),result=U.evaluate(parsed,passed,null,selection),duplicates=U.evaluate(parsed,[...passed,...passed],null,selection);
 assert.equal(duplicates.completed,result.completed,'duplicate import does not double credits');assert.ok(Number.isFinite(result.percent)&&result.percent>=0&&result.percent<=100);assert.ok(result.completed<=result.target);
 for(const choice of parsed.choices)for(const alternative of choice.options){const saved={...selection};for(const o of choice.options)delete saved[o.key];saved[alternative.key]=true;const selected=U.defaults(parsed,saved),r=U.evaluate(parsed,passed,null,selected);assert.ok(r.target>=0&&r.completed<=r.target,'pathway bounds: '+alternative.label);}
 if(/\/(?:economics|psychology|english|business|molecular-biology-and-biochemistry)\/major\//.test(fixture.url))assert.equal(empty.target,120,'published degree minimum, not the sum of all alternatives');
});
