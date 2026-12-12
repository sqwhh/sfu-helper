'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{context,pageScript,plain}=require('./helpers/runtime.cjs');
const fixture=`<html><body><div class="active-term-label">2027 Spring</div><div class="reg_legend">
<div class="course_box"><div class="legend_table computer-only"><div class="course_header bc3"><div class="header_cell"><h4 class="course_title">CMPT 354<button data-sfu-helper-ui>R</button></h4><div><span class="mobileNUmber">1-</span>Database Systems I</div><div id="hoursInLegend">Tue 2:30 PM<br>Thu 3:30 PM</div></div></div><div class="selection_row"><table><tr><td class="legendSelect is-checked"></td><td><strong class="type_block">LEC D100</strong><span class="course_state">Wait Listed - Pos: 36</span><span class="crn_value">4363</span><span class="seatText">131/141</span><span class="waitText">55/300</span></td><td><div class="campus_block">Burnaby</div><div title="Instructor">Martin Ester</div><div class="credits_block">3.0 Units</div></td></tr><tr><td><strong class="type_block">TUT D101</strong><span class="course_state">Enrolled</span><span class="crn_value">4364</span><span class="seatText">20/30</span><span class="waitTextNoColor">0/10</span></td><td></td></tr></table></div></div></div></div><div>Student number PRIVATE_12345 / PRIVATE_NAME</div></body></html>`;
function runtime(html=fixture){const r=context(html);r.load('ui/snapshot-frame.js');r.load('share-snapshot.js');return r;}
function canvasStub(r,{fail=false}={}) {
  const texts=[],shapes=[],ctx={font:'13px Arial',scale(){},fillRect(){},beginPath(){},roundRect(x,y,w,h){shapes.push({x,y,w,h})},fill(){if(shapes.length)shapes[shapes.length-1].color=this.fillStyle},measureText(s){return {width:String(s).length*6}},fillText(s,x,y){texts.push({s:String(s),x,y})}};
  ctx.createLinearGradient=(x0,y0,x1,y1)=>{
    const stops=[];
    return {points:[x0,y0,x1,y1],stops,addColorStop(offset,color){stops.push({offset,color});}};
  };
  const canvas={width:0,height:0,getContext:()=>ctx,toBlob(cb){setTimeout(()=>cb(fail?null:new Blob(['PNG'],{type:'image/png'})),0)},toDataURL:()=> 'data:image/png;base64,UE5H'};
  const create=r.c.document.createElement.bind(r.c.document);
  r.c.document.createElement=name=>name==='canvas'?canvas:create(name);
  return {canvas,texts,shapes};
}
test('Share parser keeps class capacity, personal queue position, and tutorial separate',()=>{
 const r=runtime(),m=r.c.SFUShareSnapshot.enrollmentModel(r.c.document),c=m.courses[0];
 assert.equal(m.term,'Spring 2027');assert.equal(c.title,'Database Systems I');assert.equal(c.course,'CMPT 354');assert.equal(c.units,3);
 assert.equal(c.sections.length,2);assert.deepEqual(plain(c.sections[0].seats),{count:131,capacity:141});assert.equal(c.sections[0].position,36);assert.equal(c.sections[0].waitlist.count,55);assert.equal(c.sections[1].position,null);assert.equal(c.sections[1].waitlist.count,0);assert.equal(r.c.SFUShareSnapshot.courseStatus(c),'Wait Listed');
 assert(!JSON.stringify(m).includes('PRIVATE'));assert(!JSON.stringify(m).includes('button'));
});
test('Share parser does not turn missing counts into zero or a planned course into enrollment',()=>{
 const r=runtime(fixture.replace(/<span class="(seatText|waitText|waitTextNoColor|course_state)">.*?<\/span>/g,''));
 const c=r.c.SFUShareSnapshot.enrollmentModel(r.c.document).courses[0];
 assert.equal(c.sections[0].seats.count,null);assert.equal(c.sections[0].waitlist.count,null);assert.equal(c.sections[0].position,null);assert.equal(r.c.SFUShareSnapshot.courseStatus(c),'Planned');
});
test('Both enrollment PNGs put the name before muted instructor badges and wrap when needed',()=>{
 const r=runtime(fixture.replace('<div title="Instructor">Martin Ester</div>',`<div title="Instructor">
  <span class="sfu-rmp-prof-wrapper"><span class="sfu-rmp-name">Seyed Ahmad Mojallal</span>
   <span class="sfu-rmp-rating-badge">CMPT 354: ★4.7 D2.3 N20</span><span class="sfu-rmp-score-pill green" data-sfu-rmp-score-state="ready">86</span></span>
  <span class="sfu-rmp-prof-wrapper"><span class="sfu-rmp-name">Martin Ester</span>
   <span class="sfu-rmp-rating-badge missing">RMP</span><span class="sfu-rmp-score-pill unknown" data-sfu-rmp-score-state="loading">…</span></span>
 </div>`));
 const {texts,shapes}=canvasStub(r),api=r.c.SFUShareSnapshot,m=api.enrollmentModel(r.c.document);
 function checkBadges() {
  const rating=texts.find(t=>t.s==='CMPT 354: ★4.7 D2.3 N20');
  const score=texts.find(t=>t.s==='86');
  const name=texts.find(t=>t.s==='Seyed Ahmad Mojallal');
  assert(name.x<rating.x && rating.x<score.x);
  assert.equal(rating.y,score.y);assert.equal(score.y,name.y+1);
  assert(shapes.some(s=>s.color==='#11111132' && s.x<rating.x && s.y<rating.y && s.h===13));
  assert(shapes.some(s=>s.color==='#2f9e4432' && s.x<score.x && s.y<score.y && s.h===13));
  assert(texts.find(t=>t.s==='Martin Ester').y>name.y);
  assert(!texts.some(t=>['86/100','RMP','…'].includes(t.s)));
 }
 api.renderCanvas(m);checkBadges();
 texts.length=0;shapes.length=0;
 m.courses.push({...m.courses[0],course:'CMPT 303',sections:[]});
 api.renderCanvas(m);checkBadges();
 texts.length=0;shapes.length=0;
 const longName='N'.repeat(52);
 m.courses[0].sections[0].instructors[0].name=longName;
 api.renderCanvas(m);
 const wrappedRating=texts.find(t=>t.s==='CMPT 354: ★4.7 D2.3 N20');
 assert(wrappedRating.y>texts.find(t=>t.s===longName).y);
 assert(wrappedRating.y<texts.find(t=>t.s==='Martin Ester').y);
});
test('Both enrollment exports show each full section capacity when mySchedule provides it',()=>{
 const r=runtime(fixture
  .replace('<span class="seatText">131/141</span>','<span title="All 141 seats are taken">Seats: <span class="fullText">Full</span></span>')
  .replace('<span class="seatText">20/30</span>','<span>Seats: <span class="fullText">Full</span></span>'));
 const {texts}=canvasStub(r),api=r.c.SFUShareSnapshot,m=api.enrollmentModel(r.c.document);
 const [lecture,tutorial]=m.courses[0].sections;
 assert.equal(lecture.seatsFull,true);assert.deepEqual(plain(lecture.seats),{count:141,capacity:141});
 assert.equal(tutorial.seatsFull,true);assert.deepEqual(plain(tutorial.seats),{count:null,capacity:null});
 api.renderCanvas(m);
 assert(texts.some(t=>t.s==='Full (141 / 141)'));assert(texts.some(t=>t.s==='Full'));
 assert(texts.some(t=>t.s==='0 available*'));assert(texts.some(t=>t.s==='55 / 300'));
 texts.length=0;
 m.courses.push({...m.courses[0],course:'CMPT 303',sections:[]});
 api.renderCanvas(m);
 assert(texts.some(t=>t.s==='Full (141 / 141)'));assert(texts.some(t=>t.s==='Full'));
});
test('Share parser uses the checked alternative and deduplicates responsive course copies',()=>{
 const r=runtime(),box=r.c.document.querySelector('.course_box');
 const alternative=box.querySelector('.selection_row').cloneNode(true);alternative.querySelector('.is-checked').classList.remove('is-checked');alternative.querySelector('.seatText').textContent='99/999';box.querySelector('.legend_table').append(alternative);
 r.c.document.body.append(box.cloneNode(true));const m=r.c.SFUShareSnapshot.enrollmentModel(r.c.document);
 assert.equal(m.courses.length,1);assert.equal(m.courses[0].sections.length,2);assert.equal(m.courses[0].sections[0].seats.count,131);
 assert.equal(r.c.SFUShareSnapshot.enrollmentModel(r.c.document,box).courses.length,1);
});
test('Ambiguous alternatives are never guessed as an enrolled class',()=>{
 const r=runtime(),box=r.c.document.querySelector('.course_box');box.querySelector('.is-checked').classList.remove('is-checked');box.querySelector('.legend_table').append(box.querySelector('.selection_row').cloneNode(true));
 const c=r.c.SFUShareSnapshot.readCourse(box);assert.equal(c.sections.length,0);assert.equal(r.c.SFUShareSnapshot.courseStatus(c),'Planned');
});
test('Grade snapshot allowlists imported fields, preserves missing credits, and zero GPA',()=>{
 const r=runtime(),m=r.c.SFUShareSnapshot.gradesModel('Fall 2026',[{course:'CMPT201',grade:'F',credits:null,status:'Taken',studentNumber:'PRIVATE_12345',name:'PRIVATE_NAME',email:'private@example.com'}],{gpa:0,gpaCredits:4});
 assert.equal(m.gpa,0);assert.equal(m.courses[0].units,null);assert(!JSON.stringify(m).includes('PRIVATE'));assert(!JSON.stringify(m).includes('example.com'));
 assert.throws(()=>r.c.SFUShareSnapshot.gradesModel('Fall 2026',[]),/no saved courses/);
});
test('PNG renderer uses exact model counts and wraps long course names into a 2x canvas',()=>{
 const r=runtime(),{canvas,texts}=canvasStub(r),m=r.c.SFUShareSnapshot.enrollmentModel(r.c.document);
 m.courses[0].title='VeryLongCourseTitle'.repeat(20);r.c.SFUShareSnapshot.renderCanvas(m);
 assert.equal(canvas.width,1600);assert(canvas.height>600);assert(texts.some(t=>t.s==='#36'));assert(texts.some(t=>t.s==='131 / 141'));assert(texts.some(t=>t.s==='55 / 300'));assert(!texts.some(t=>t.s.includes('PRIVATE')));
 assert(texts.every(t=>t.x>=0 && t.y>=0 && t.y<canvas.height/2));
});
test('Grade renderer labels excluded grades and never invents a missing grade or GPA',()=>{
 const r=runtime(),{texts}=canvasStub(r),m=r.c.SFUShareSnapshot.gradesModel('Fall 2026',[{course:'CMPT201',grade:'',credits:4,status:'In Progress'},{course:'CMPT307',grade:'A',credits:3,status:'Transfer',shareNote:'Transfer — not in GPA'}],{gpa:null,gpaCredits:0});r.c.SFUShareSnapshot.renderCanvas(m);
 assert(texts.some(t=>t.s==='Term GPA'));assert(texts.some(t=>t.s==='—'));assert(texts.some(t=>t.s==='Transfer — not in GPA'));assert(!texts.some(t=>t.s==='4.00'));
});
test('Clipboard write begins immediately with an image/png promise; success is announced after completion',async()=>{
 const r=runtime();canvasStub(r);let item,resolveWrite;
 r.c.navigator={clipboard:{write(items){item=items[0];return new Promise(resolve=>{resolveWrite=resolve})}}};r.c.ClipboardItem=class{constructor(data){this.data=data}};
 const b=r.c.document.createElement('button'),m=r.c.SFUShareSnapshot.enrollmentModel(r.c.document),pending=r.c.SFUShareSnapshot.copy(m,b);
 assert.equal(typeof item.data['image/png'].then,'function');assert.equal(b.disabled,true);assert.equal(r.c.document.querySelector('#sfu-share-notice'),null);
 const blob=await item.data['image/png'];assert.equal(blob.type,'image/png');resolveWrite();assert.equal(await pending,true);assert.equal(b.disabled,false);assert(r.c.document.querySelector('#sfu-share-notice').textContent.includes('Screenshot copied'));
});
test('Clipboard rejection and encoder failure show download fallback without false copied state',async()=>{
 for(const fail of [false,true]){
  const r=runtime();canvasStub(r,{fail});r.c.ClipboardItem=class{constructor(data){this.data=data}};
  r.c.navigator={clipboard:{async write(items){await items[0].data['image/png'];throw Error('Permission denied')}}};
  assert.equal(await r.c.SFUShareSnapshot.copy(r.c.SFUShareSnapshot.enrollmentModel(r.c.document)),false);
  const message=r.c.document.querySelector('#sfu-share-notice').textContent;assert(message.includes('Could not copy'));assert(message.includes('Download PNG'));assert(!message.includes('Screenshot copied'));
 }
});
test('mySchedule places native overview beside Print/Share and compact course action beside section status',()=>{
 const r=runtime();r.c.document.readyState='loading';r.load('sites/myschedule-share.js');r.c.SFUMyScheduleShare.mount();r.c.SFUMyScheduleShare.mount();
 assert.equal(r.c.document.querySelectorAll('.sfu-share-toolbar').length,0);assert.equal(r.c.document.querySelectorAll('.sfu-share-course').length,1);assert.equal(r.c.document.querySelector('.course_header .sfu-share-course'),null);
 assert.equal(r.c.document.querySelector('.course_state').nextElementSibling.className,'sfu-share-course');
 // Footer can arrive after the course cards in a dynamic schedule render.
 const footer=r.c.document.createElement('div');footer.innerHTML='<button class="mdl-button">Print</button><span id="createShareLink"><button class="mdl-button">Share</button></span>';r.c.document.body.append(footer);
 r.c.SFUMyScheduleShare.mount();r.c.SFUMyScheduleShare.mount();
 assert.equal(r.c.document.querySelectorAll('.sfu-share-copy').length,1);assert(footer.firstElementChild.classList.contains('mdl-button'));assert(footer.firstElementChild.classList.contains('sfu-share-copy'));
 assert.equal(footer.firstElementChild.nextElementSibling.textContent,'Print');
});
test('Planner share buttons follow semester data and GPA exclusions',()=>{
 const r=pageScript('ui/taken-courses.js');
 Object.defineProperty(r.window.HTMLSelectElement.prototype,'value',{configurable:true,get(){return this.querySelector('option[selected]')?.value || ''},set(value){for(const o of this.querySelectorAll('option'))o.toggleAttribute('selected',o.value===value)}});
 r.run(`semesters=normalizeSemesters([{termId:'2026-spring',courseRecords:[{course:'CMPT225',grade:'A',credits:3,status:'Taken'}]},{termId:'2026-fall',courseRecords:[{course:'CMPT225',grade:'C',credits:3,status:'Taken'},{course:'MATH152',grade:'A-',credits:3,status:'Taken'},{course:'HIST102',grade:'A',credits:3,status:'Transfer'}]}]);`);
 assert.equal(r.run(`renderSemesterCard(semesters[1]).querySelectorAll('.share-semester').length`),1);
 assert.equal(r.run(`renderSemesterCard({termId:'2027-spring',courses:[]}).querySelectorAll('.share-semester').length`),0);
 assert.equal(r.run(`(()=>{const a=getAllCourseAttempts();return buildSemesterGpaSummary(semesters[1],calculateGPA(a),a).gpa})()`),3.67);
});
test('Weekly schedule expands weekdays and preserves exact noon/midnight and abbreviated PM times',()=>{
 const r=runtime(),api=r.c.SFUShareSnapshot;
 const schedule=api.readMeetings([{course:'CMPT 303',color:'#a5d6a7',sections:[{section:'LEC D100'}],times:['Mon, Wed, Fri Jan 5 - Apr 12: 10:30 AM to 11:20 AM','Tue Jan 5 - Apr 12: 11:30 AM to 12:20 PM','Saturday 12:00 AM to 12:50 AM','Sun 1:30–2:20 PM']}],r.c.document);
 assert.equal(schedule.events.length,6);assert.equal(schedule.unparsed.length,0);
 assert.deepEqual(plain(schedule.events.filter(e=>[0,2,4].includes(e.day)).map(e=>[e.day,e.start,e.end])),[[0,630,680],[2,630,680],[4,630,680]]);
 assert.equal(schedule.events.find(e=>e.day===1).end,740);assert.equal(schedule.events.find(e=>e.day===5).start,0);assert.equal(schedule.events.find(e=>e.day===6).start,810);
});
test('Weekly schedule keeps TBA/invalid source text without inventing a grid position',()=>{
 const r=runtime(),s=r.c.SFUShareSnapshot.readMeetings([{course:'CMPT 303',color:'#a5d6a7',sections:[],times:['Time TBA','Tue 25:00–26:00','Wed 1:30 PM to 1:20 PM','Fri 12:30 PM to 1:20 PM','Fri 12:30 PM to 1:20 PM']}],r.c.document);
 assert.equal(s.events.length,1);assert.equal(s.unparsed.length,3);assert.equal(s.events[0].start,750);assert.equal(s.events[0].end,800);
});
test('Native mySchedule weekday blocks distinguish a tutorial from the lecture',()=>{
 const r=runtime('<html><body><div class="timetable"><table><tr class="header"><td>Mon</td><td>Tue</td><td>Wed</td><td>Thu</td><td>Fri</td></tr></table><div class="weekTimes"><div class="time_block" style="left:0%;top:50px"><span class="nonmobile">MATH 308<br>LEC</span></div><div class="time_block" style="left:20%;top:100px"><span class="nonmobile">MATH 308<br>TUT</span></div></div></div></body></html>');
 const s=r.c.SFUShareSnapshot.readMeetings([{course:'MATH 308',color:'#ce93d8',sections:[{section:'LEC D100'},{section:'TUT D103'}],times:['Mon 2:30 PM to 3:20 PM','Tue 4:30 PM to 5:20 PM']}],r.c.document);
 assert.equal(s.events[0].section,'LEC');assert.equal(s.events[1].section,'TUT');
});
test('Overview puts three course cards in the first row and retains every weekday/time on the PNG',()=>{
 const r=runtime(),{canvas,texts}=canvasStub(r),api=r.c.SFUShareSnapshot,m=api.enrollmentModel(r.c.document);
 m.courses=['CMPT 303','CMPT 308','CMPT 354','MATH 308','MATH 314'].map((course,i)=>({...plain(m.courses[0]),course,title:'Course '+i,times:['Mon 10:30 AM to 11:20 AM']}));m.schedule=api.readMeetings(m.courses,r.c.document);api.renderCanvas(m);
 assert.equal(canvas.width,2400);const titles=m.courses.map(c=>texts.find(t=>t.s===c.course));
 assert.equal(titles[0].y,titles[1].y);assert.equal(titles[1].y,titles[2].y);assert(titles[0].x<titles[1].x && titles[1].x<titles[2].x);assert(titles[3].y>titles[0].y);assert.equal(titles[3].y,titles[4].y);
 for(const day of ['Mon','Tue','Wed','Thu','Fri'])assert(texts.some(t=>t.s===day));assert(texts.some(t=>t.s==='Weekly schedule'));assert(texts.some(t=>t.s.includes('10:30')));assert(texts.every(t=>t.x>=0 && t.y>=0 && t.y<canvas.height/2));
});
test('Conflicting meeting blocks occupy separate lanes instead of painting over each other',()=>{
 const r=runtime(),{shapes,texts}=canvasStub(r),api=r.c.SFUShareSnapshot,m=api.enrollmentModel(r.c.document),base=plain(m.courses[0]);
 m.courses=[{...base,course:'CMPT 303',color:'#a5d6a7',times:['Mon 10:00 AM to 11:00 AM']},{...base,course:'CMPT 308',color:'#ef9a9a',times:['Mon 10:30 AM to 11:30 AM']}];m.schedule=api.readMeetings(m.courses,r.c.document);api.renderCanvas(m);
 const scheduleY=texts.find(t=>t.s==='Weekly schedule').y;
 const blocks=shapes.filter(s=>s.y>scheduleY && ['#a5d6a7','#ef9a9a'].includes(s.color) && s.h>24).sort((a,b)=>a.x-b.x);
 assert.equal(blocks.length,2);assert(blocks[0].x+blocks[0].w<=blocks[1].x);assert(blocks[0].y<blocks[1].y);assert(blocks.every(b=>b.x>=0 && b.x+b.w<=1200));
});
test('Enrollment PNGs fade each course header vertically from the course color to white',()=>{
 const r=runtime(),{texts,shapes}=canvasStub(r),api=r.c.SFUShareSnapshot,m=api.enrollmentModel(r.c.document);
 function checkHeader(course, units) {
  const name=texts.find(t=>t.s===course.course);
  const header=shapes.find(s=>s.color.stops?.[0].color===course.color && s.y<name.y && s.x<name.x && s.x+s.w>name.x);
  const card=shapes.find(s=>s.color==='#fff' && s.x===header.x && s.y===header.y);
  assert.equal(header.w,card.w);
  assert.deepEqual(header.color.points,[0,header.y,0,header.y+header.h]);
  assert.deepEqual(header.color.stops.at(-1),{offset:1,color:'#fff'});
  assert(texts.some(t=>t.s===course.title && t.y<header.y+header.h));
  assert(texts.some(t=>t.s===units && t.y<header.y+header.h));
  assert(texts.find(t=>t.s==='131 / 141').y>header.y+header.h);
 }
 api.renderCanvas(m);checkHeader(m.courses[0],'3.0 units');
 texts.length=0;shapes.length=0;
 m.courses.push({...m.courses[0],course:'CMPT 303',color:'#a5d6a7'});
 api.renderCanvas(m);checkHeader(m.courses[0],'3 units');
});

test('All PNG layouts use one branded header in both themes',()=>{
 const r=runtime(),{texts,shapes}=canvasStub(r),api=r.c.SFUShareSnapshot;
 const single=api.enrollmentModel(r.c.document), overview=plain(single);
 overview.courses.push({...overview.courses[0],course:'CMPT 303'});
 const grades=api.gradesModel('Fall 2026',[{course:'CMPT201',credits:3,grade:'A'}]);
 for(const model of [single,overview,grades])for(const theme of ['light','dark']){
  texts.length=shapes.length=0;
  const canvas=api.renderCanvas(model,r.c.document,theme);
  const brands=texts.filter(t=>t.s==='SFU Helper');
  assert.equal(brands.length,1);
  assert.equal(brands[0].y,24);
  const captions=texts.filter(t=>t.s==='Chrome extension');
  assert.equal(captions.length,1);
  assert.ok(captions[0].y>brands[0].y && captions[0].y<64);
  assert.ok(captions[0].x>canvas.width/2-150);
  assert.ok(brands[0].x>canvas.width/2-150);
  assert.ok(shapes.some(s=>s.color==='#b4232a' && s.x===brands[0].x-23 && s.y===10));
  assert.ok(texts.some(t=>t.s===model.term && t.y===24));
  assert.ok(shapes.some(s=>s.color===(theme==='dark'?'#1b202b':'#fff')));
 }
});
