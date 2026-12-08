'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {context} = require('./helpers/runtime.cjs');
const r = context('<html></html>');
r.load('modules/semester-difficulty.js');
const {estimate} = r.window.SFUSemesterDifficulty;
const course = (course,units=3) => ({course,units,sections:[]});
const model = {courses:['A','B','C','D'].map(c => course(c)),schedule:{events:[]}};
const stats = values => new Map([['A',values]]);

test('Semester baseline, missing data and added courses', () => {
 const base=estimate(model);
 assert.equal(base.index,100);
 assert.equal(base.coverage,0);
 assert.equal(estimate({...model,courses:[...model.courses,course('E')]}).index,125);
 assert.equal(estimate({...model,courses:[course('A',null)]},stats({credits:4})).units,4);
 assert.equal(estimate({...model,courses:[course('A',null)]}).rows[0].assumed,true);
});
test('Course evidence changes the estimate and small grade samples count less', () => {
 const hard=estimate(model,stats({difficulty:5,workload:5,failRate:25,averageGrade:53}));
 assert.ok(hard.index>100);
 assert.equal(hard.coverage,1);
 assert.ok(estimate(model,stats({difficulty:1,workload:1})).index<100);
 const grade=n=>estimate(model,stats({distribution:{total:n,grades:[{grade:'F',count:n}]},failRate:0})).rows[0];
 assert.ok(grade(100).rating>grade(1).rating);
 assert.equal(grade(100).signals.length,1);
 assert.ok(estimate(model,stats({courseReviews:{count:50,difficulty:5}})).index>100);
});
test('Contact hours, selected instructors and dropped sections', () => {
 const lecture={section:'LEC D100',status:'Enrolled',instructors:[{name:'Example',badges:[{label:'★4.8 D4.6'}]}]};
 const plan={courses:[{...course('A'),sections:[lecture,lecture]},{...course('B'),sections:[{status:'Dropped'}]}],schedule:{events:[{course:'A',start:0,end:300}]}};
 const result=estimate(plan);
 assert.equal(result.units,3);
 assert.equal(result.hours,5);
 assert.equal(result.rows[0].signals.length,1);
 assert.ok(result.index>25);
});

test('Changing the selected instructor changes the semester estimate', () => {
 const sections = [{section:'LEC D100',status:'Planned',instructors:[
  {name:'Example',badges:[{label:'★4.8 D4.6'}]}
 ]}];
 const plan = {...model,courses:[{...course('A'),sections}, ...model.courses.slice(1)]};
 const fallback = estimate(plan);
 const courseSpecific = estimate(plan,stats({instructorReviews:[
  {name:'Example',difficulty:2,count:9,courseSpecific:true}
 ]}));
 assert.ok(courseSpecific.index < fallback.index);
 assert.equal(courseSpecific.rows.find(row=>row.code==='A').signals[0].display,'2/5 · 9 course reviews');
});
