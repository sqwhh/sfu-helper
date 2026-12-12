'use strict';
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),assert=require('node:assert/strict');
const sandbox={window:{}};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../extension/modules/course-insights.js'),'utf8'),sandbox);const I=sandbox.window.SFUCourseInsights,now=I.parseTerm('Fall 2026');
const terms=labels=>I.summarizeTeachingTerms([{name:'Teacher',terms:labels}]).terms;
const pattern=labels=>I.summarizeOfferingPattern(terms(labels),now);
let p=pattern(['Spring 2022','Spring 2023','Spring 2024','Spring 2025','Spring 2026','Spring 2027']);
assert.equal(p.seasons.map(s=>s.season).join(','),'spring,summer,fall');assert.equal(p.seasons[0].status,'usual');assert.equal(p.seasons[1].status,'none');assert.equal(p.latest.label,'Spring 2026');assert.equal(p.next.label,'Spring 2027');assert.equal(p.cadence,1);
p=pattern(['Spring 2020','Spring 2022','Spring 2024','Spring 2026']);assert.equal(p.cadence,2);assert.equal(p.seasons[0].status,'usual');assert.equal(p.pastCount,4);
p=pattern(['Spring 2024','Spring 2026']);assert.equal(p.cadence,null,'one 2-year gap does not establish a cycle');
p=pattern(['Spring 2020','Fall 2021','Spring 2024']);assert.equal(p.cadence,null,'gaps 1 and 3 are irregular, not a 2-year average cycle');
p=pattern(['Spring 2023','Summer 2023','Fall 2023','Spring 2024','Summer 2024','Fall 2024','Spring 2025','Summer 2025','Fall 2025','Spring 2026','Summer 2026','Fall 2026']);assert.equal(p.seasons.filter(s=>s.status==='usual').length,3);assert.equal(p.cadence,1);
p=pattern(['Spring 2026']);assert.equal(p.seasons[0].status,'occasional');assert.equal(p.cadence,null);assert(p.limited);
p=pattern(['Spring 2027','Fall 2027']);assert.equal(p.latest,null);assert.equal(p.cadence,null);assert.equal(p.next.label,'Spring 2027');assert.equal(p.seasons[0].scheduled,true);assert.equal(p.seasons[0].count,0);assert.equal(p.seasons[0].status,'none');
p=pattern([]);assert.equal(p.seasons.length,3);assert(p.seasons.every(s=>s.status==='none'));assert.equal(p.latest,null);
p=pattern(['Spring 2008','Spring 2009','Spring 2010']);assert(p.stale);assert.equal(p.seasons[0].status,'past');
p=pattern(['Winter 2024','Spring 2024','Spring 2025','Spring 2026']);assert.equal(p.pastCount,3,'Winter alias and duplicate term do not inflate frequencies');
p=pattern(['Spring 2024','Spring 2025','Spring 2026']);assert.equal(p.next,null);assert.equal(p.expected.label,'Spring 2027');assert.equal(p.expected.interval,1);
p=pattern(['Spring 2020','Spring 2022','Spring 2024','Spring 2026']);assert.equal(p.expected.label,'Spring 2028');assert.equal(p.expected.interval,2);
p=pattern(['Spring 2024','Spring 2025','Spring 2026','Summer 2027']);assert.equal(p.next.label,'Summer 2027');assert.equal(p.expected,null,'published sections take priority over estimated dates');
p=pattern(['Spring 2026']);assert.equal(p.expected,null,'a single observation cannot predict the next offering');
p=pattern(['Spring 2008','Spring 2009','Spring 2010']);assert.equal(p.expected,null,'inactive old patterns do not predict future dates');
p=pattern(['Spring 2020','Summer 2021','Fall 2024']);assert.equal(p.expected,null,'irregular histories stay unknown');
p=pattern([]);assert.equal(p.expected,null);
p=pattern(['Spring 2024','Spring 2025','Spring 2026']);assert.equal(p.rhythm,'Each Spring');
p=pattern(['Spring 2020','Spring 2022','Spring 2024','Spring 2026']);assert.equal(p.rhythm,'Spring · every 2 years');
p=pattern(['Spring 2024','Fall 2024','Spring 2025','Fall 2025','Spring 2026','Fall 2026']);assert.equal(p.rhythm,'Spring & Fall each year');
p=pattern(['Spring 2024','Summer 2024','Fall 2024','Spring 2025','Summer 2025','Fall 2025','Spring 2026','Summer 2026','Fall 2026']);assert.equal(p.rhythm,'Every term');
p=pattern(['Spring 2022','Summer 2023','Fall 2024','Spring 2025','Fall 2026']);assert.equal(p.rhythm,'Season varies by year');
p=pattern(['Spring 2008','Spring 2009','Spring 2010']);assert(p.stale);assert.equal(p.rhythm,'Each Spring');
p=pattern([]);assert.equal(p.rhythm,'Not enough history');
// MATH 304 changed seasons. The announced date must not count as past evidence.
p=pattern(['Fall 2010','Fall 2013','Fall 2015','Spring 2019','Spring 2021','Spring 2023','Spring 2025','Spring 2027']);
assert.equal(p.seasons[0].cycle,2);
assert.equal(p.next.label,'Spring 2027');
assert.equal(p.expected,null);
assert.equal(p.rhythm,'Spring · every 2 years');

// MATH 796 shifted from two-year to three-year Spring gaps.
p=pattern(['Spring 2015','Spring 2017','Spring 2019','Spring 2022','Spring 2025']);
assert.equal(p.expected.label,'Spring 2028');
assert.equal(p.expected.interval,3);

// ENGL 330 had a four-year Summer pattern, then missed Summer 2026.
const summers=['Summer 2011','Summer 2012','Summer 2013','Summer 2014','Summer 2018','Summer 2022'];
p=I.summarizeOfferingPattern(terms(summers),I.parseTerm('Spring 2026'));
assert.equal(p.expected.label,'Summer 2026');
assert.equal(p.expected.interval,4);
p=pattern([...summers,'Fall 2026']);
assert.equal(p.seasons[1].status,'past');
assert.equal(p.seasons[1].cycle,4);
assert.equal(p.expected,null);

p=pattern(['Fall 2018','Fall 2022','Fall 2026']);
assert.equal(p.expected.label,'Fall 2030');
assert.equal(p.rhythm,'Fall · every 4 years');
assert.equal(pattern(['Fall 2022','Fall 2026']).expected,null);
p=pattern(['Spring 2018','Spring 2022','Spring 2026','Fall 2021','Fall 2023','Fall 2025']);
assert.equal(p.rhythm,'Spring every 4 years · Fall every 2 years');
assert.equal(p.expected.label,'Fall 2027');
console.log('Offering patterns passed for annual and multi-year schedules, missed cycles and published dates.');

const reviews = I.summarizeReviewHistory([
 {date:'2026-09-01 00:00:00 +0000 UTC', helpfulRating:2},
 {date:'2026-08-31', helpfulRating:3},
 {date:'2026-05-01T00:00:00Z', helpfulRating:5},
 {date:'2026-04-30', helpfulRating:1},
 {date:'2026-02-30', helpfulRating:5},
 {date:'2026-03-01', helpfulRating:0},
 {date:null, helpfulRating:5}
]);
assert.deepEqual(Array.from(reviews, term=>[term.label,term.count,term.average]),[
 ['Spring 2026',1,1], ['Summer 2026',2,4], ['Fall 2026',1,2]
]);
