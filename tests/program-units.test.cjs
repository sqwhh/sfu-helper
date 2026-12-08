'use strict';
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),assert=require('node:assert/strict');
const {parseHTML}=require('linkedom');
const root=path.join(__dirname,'../extension');
function load(html){
  const {window}=parseHTML(html),context={window,document:window.document,location:{pathname:'/students/calendar/2026/fall/programs/example/major.html'}};
  for(const f of ['course-relations.js','data/wqb-catalog.js','modules/course-data.js','modules/course-equivalents.js','modules/program-progress.js','modules/program-pathways.js','modules/program-units.js'])vm.runInNewContext(fs.readFileSync(path.join(root,f),'utf8'),context);
  const P=window.SFUProgramProgress,U=window.SFUProgramUnits,model=P.parseProgram(window.document),parsed=U.parse(model),selected=U.defaults(parsed);
  return {U,P,window,model,parsed,selected,run:(records=[],selection=selected)=>U.evaluate(parsed,records,null,selection)};
}
const fixture=name=>load(fs.readFileSync(path.join(__dirname,'fixtures',name),'utf8'));
const course=(code,units=3)=>`<div class="course"><a class="course-link">${code}<span class="units">(${units})</span></a></div>`;
const html=body=>`<main><h1>Example Major</h1><h2>Program Requirements</h2>${body}</main>`;
const rec=(course,credits=3,completion='completed',grade='A')=>({course,credits,completion,grade});
const sum=r=>r.components.reduce((n,c)=>n+c.completed,0);

const math=fixture('applied-mathematics-minor.html');
assert.equal(math.run().target,30,'common lower core 9 + selected stream 6 + upper 15');
const passed=['MATH151','MATH152','MATH232','MATH251','MATH260','MATH322'].map(c=>rec(c));
assert.equal(math.run(passed).completed,18,'only selected stream, without counting upper choices twice');
assert.equal(math.run([...passed,rec('MATH151'),rec('ENGL112')]).completed,18,'retake and unrelated English add no minor units');
assert.equal(math.run([rec('MATH151',3,'in-progress','')]).completed,0);
assert.equal(math.run([rec('MATH151',3,'planned','')]).completed,0);
assert.equal(math.run([rec('MATH151',3,'unknown','')]).completed,0);
assert.ok(math.run([rec('MATH151',null)]).missing.includes('MATH151'));
assert.equal(math.run(passed,{'Biomathematics Stream':true}).completed,18,'a second eligible lower course fills the additional biomathematics slot once');

const cs=fixture('computing-science-spring.html');
assert.equal(cs.run().target,86,'41 lower + 45 upper; concentration tables and depth are included, not added');
assert.equal(cs.parsed.choices.find(c=>c.family==='Credential').options.length,3,'BSc choice retained even when its course list is incomplete');
assert.equal(cs.run([rec('CMPT307'),rec('CMPT410'),rec('MATH322')]).completed,9,'upper total includes each actual upper-division credit once');
assert.equal(cs.run([rec('CMPT120',3,'completed','D')]).completed,3,'degree credit and prerequisite eligibility are separate checks');
const heading=cs.model.root.querySelector('h3');const badge=cs.window.document.createElement('span');badge.className='sfu-program-section-status';badge.textContent='✓ Completed';heading.append(badge);
assert.equal(cs.P.parseProgram(cs.window.document).groups[0].path.includes('✓'),false,'saved helper badges do not become calendar requirements');

const mbb=fixture('mbb-major.html');
assert.equal(mbb.run().target,120,'published overall degree minimum absorbs lower and upper course minima');
assert.equal(mbb.run([rec('ENGL112'),rec('MBB222'),rec('MBB222')]).completed,6,'overall degree target includes other credited subjects and deduplicates repeats');
const business=fixture('business-major.html');assert.equal(business.run().target,120,'overall minimum may be inside the program description; first/last 60 is not a separate degree requirement');
const ensc=fixture('engineering-electronics.html');assert.ok(ensc.run().target>=135,'three-unit breadth course does not replace the full engineering core');
assert.ok(ensc.run().review.some(t=>/linked|list/.test(t)),'unpublished ESD selections are explicitly marked');

const nested=load(html(`<h3>Lower Division Requirements</h3><p>Students complete all of</p>${course('MATH151')}<h3>Upper Division Requirements</h3><p>Students complete 12 upper division units, including</p>${course('MATH300')}<p>and six units from the following</p>${course('MATH301')}${course('MATH302')}`));
assert.equal(nested.run().target,15);assert.equal(nested.run(['MATH151','MATH300','MATH301','MATH302'].map(c=>rec(c))).completed,12);
const bundles=load(html(`<h3>Lower Division Requirements</h3><p>Students complete either both of</p>${course('CMPT120')}${course('CMPT125')}<p>or both of</p>${course('CMPT130')}${course('CMPT135')}<p>and all of</p>${course('MATH151')}`));
assert.equal(bundles.run().target,9,'alternative bundles are not four mandatory courses');
assert.equal(bundles.run(['CMPT130','CMPT135','MATH151'].map(c=>rec(c))).completed,9);
const grade=load(html(`<h3>Lower Division Requirements</h3><p>A minimum grade of C- is required in all required courses.</p><p>Students complete all of</p>${course('CMPT120')}`));
assert.equal(grade.run([rec('CMPT120',3,'completed','D')]).completed,0);
assert.equal(grade.run([rec('CMPT120',3,'completed','P')]).completed,0,'unknown minimum grade cannot turn green');
const extra=load(html(`<h3>Upper Division Requirements</h3><p>Students complete all of</p>${course('CMPT300')}<p>and six additional upper division CMPT units.</p>`));
assert.equal(extra.run([rec('CMPT300')]).completed,3,'an additional pool cannot reuse mandatory core credit');
assert.equal(extra.run(['CMPT300','CMPT400','CMPT401'].map(c=>rec(c))).completed,9);
const overall=load(html('<p>The program requires the completion of 120 units which includes a minimum of 44 upper division units (excluding EDUC 401, 407).</p><p>Students must complete 12 units outside of the Faculty of Science.</p>'));
assert.equal(overall.run().target,120,'a nested unrestricted 12-unit rule cannot replace or add to a 120-unit degree total');
const streamTotal=load(html('<h3>Program Requirements for All Streams</h3><p>Students complete 120 units, including at least 45 upper division units.</p>'));
assert.equal(streamTotal.run().target,120,'the full degree target can sit under a shared streams heading');
const noTotal=load(html('<p>Students must complete the linked program requirements with permission.</p>'));
assert.equal(noTotal.run().target,0);assert.ok(noTotal.run().partial);
for(const test of [math,cs,mbb,business,ensc,nested,bundles,grade,extra]){
 const r=test.run(passed);assert.equal(sum(r),r.completed);assert.ok(r.completed<=r.target);assert.ok(r.percent>=0&&r.percent<=100);
 test.U.mount(test.model,passed,null,{});test.U.mount(test.model,passed,null,{});
 assert.equal(test.window.document.querySelectorAll('#sfu-program-progress').length,1,'mount is idempotent');
 const bar=test.window.document.querySelector('[role="progressbar"]');assert.equal(Number(bar.getAttribute('aria-valuenow')),test.run(passed).completed);
}
console.log('Unit progress passed: real SFU fixtures, nested totals, streams, bundles, repeats, grade/status, missing units, incomplete rules and accessible remount.');
