'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../extension/modules/course-insights.js'), 'utf8'), sandbox);
const api = sandbox.window.SFUCourseInsights;
const now = api.parseTerm('Fall 2026');
for (const text of ['', 'Stan Sessional', 'Sessional, Stan', 'STAFF', 'TBA', 'To be assigned', 'Instructor unassigned']) {
  assert.equal(api.isUnassignedInstructor(text), true, text);
}
assert.equal(api.isUnassignedInstructor('Petr Lisonek'), false);
assert.equal(api.currentAcademicTerm(new Date(2026, 0, 1)).id, '2026-spring');
assert.equal(api.currentAcademicTerm(new Date(2026, 4, 1)).id, '2026-summer');
assert.equal(api.currentAcademicTerm(new Date(2026, 8, 1)).id, '2026-fall');
const offering = (term, campus = 'Burnaby', key = `${term}|${campus}`) => ({ term, campus, key });
const data = [
  { name: 'Recent Spring', offeringHistory: [offering('Spring 2026'), offering('Spring 2025')] },
  { name: 'Recent Fall', offeringHistory: [offering('Fall 2026'), offering('Fall 2025')] },
  { name: 'Old Spring', offeringHistory: [offering('Spring 2010')] },
  { name: 'Stan Sessional', offeringHistory: [offering('Spring 2026')] },
  { name: 'Future Only', offeringHistory: [offering('Spring 2027'), offering('Fall 2027')] }
];
let result = api.predictInstructors(data, 'Spring 2027', 'Burnaby', now);
assert.equal(result.candidates[0].name, 'Recent Spring');
assert.equal(result.candidates.length, 3);
assert(result.candidates[0].weight > result.candidates[1].weight);
assert.equal(result.sameSeasonTermCount, 3);
assert.equal(result.seasonalHistory, true);
assert.equal(api.predictInstructors(data, 'Fall 2026', '', now), null);
assert.equal(api.predictInstructors(data, 'Spring 2025', '', now), null);
assert.equal(api.predictInstructors(data, '', '', now), null);
assert.equal(api.predictInstructors([], 'Spring 2027', '', now).candidates.length, 0);
const duplicate = { name: 'Duplicate', offeringHistory: [offering('Spring 2026'), offering('Spring 2026')] };
assert.equal(api.predictInstructors([duplicate], 'Spring 2027', '', now).candidates[0].offerings, 1);
assert.equal(api.predictInstructors([duplicate], 'Spring 2027', '', now).evidence, 'Limited');
const campusResult = api.predictInstructors([
  { name: 'Burnaby Teacher', offeringHistory: [offering('Spring 2026')] },
  { name: 'Surrey Teacher', offeringHistory: [offering('Spring 2026', 'Surrey')] }
], 'Spring 2027', 'Surrey', now);
assert.equal(campusResult.candidates[0].name, 'Surrey Teacher');
const coTaught = api.predictInstructors([
  { name: 'Teacher A', offeringHistory: [offering('Spring 2026')] },
  { name: 'Teacher B', offeringHistory: [offering('Spring 2026')] }
], 'Spring 2027', '', now);
assert.equal(coTaught.offeringCount, 1);
assert.equal(coTaught.candidates[0].share, 50);
const history = api.summarizeTeachingTerms([
  ...data, { name: 'Instructor unassigned', historyOnly: true, offeringHistory: [offering('Summer 2027')] }
]);
assert.equal(history.terms[0].id, '2027-fall');
const unassigned = history.terms.find(t => t.id === '2027-summer');
assert.equal(unassigned.offeringCount, 1);
assert.equal(unassigned.instructors.length, 0);
assert(!history.terms.flatMap(t => t.instructors).includes('Stan Sessional'));
// The user's example: lifetime counts must not override semester habits.
const seasonalTeachers = [
  { name: 'Fall Teacher', offeringHistory: Array.from({ length: 6 }, (_, i) => offering(`Fall ${2021 + i}`)) },
  { name: 'Winter Teacher', offeringHistory: Array.from({ length: 5 }, (_, i) => offering(`Winter ${2022 + i}`)) }
];
const fallForecast = api.predictInstructors(seasonalTeachers, 'Fall 2027', '', now);
const winterForecast = api.predictInstructors(seasonalTeachers, 'Winter 2027', '', now);
assert.equal(fallForecast.candidates[0].name, 'Fall Teacher');
assert.equal(fallForecast.candidates.length, 2);
assert.equal(fallForecast.candidates[0].offerings, 6);
assert.equal(winterForecast.candidates[0].name, 'Winter Teacher');
assert.equal(winterForecast.candidates.length, 2);
assert.equal(winterForecast.candidates[0].offerings, 5);
assert.equal(api.parseTerm('2027 Winter').id, api.parseTerm('2027 Spring').id);
const sparseForecast = api.predictInstructors([
  { name: 'Stale Spring Teacher', offeringHistory: [offering('Spring 2018')] },
  { name: 'Recent Other Season', offeringHistory: [offering('Fall 2026'), offering('Summer 2026')] }
], 'Spring 2027', 'Burnaby', now);
assert.equal(sparseForecast.candidates[0].name, 'Recent Other Season');
assert.equal(sparseForecast.evidence, 'Limited');
assert.equal(sparseForecast.sameSeasonTermCount, 1);
const noSummerHistory = api.predictInstructors(seasonalTeachers, 'Summer 2027', '', now);
assert.equal(noSummerHistory.seasonalHistory, false);
assert.equal(noSummerHistory.evidence, 'Limited');
assert.equal(noSummerHistory.candidates.length, 2);
console.log('All forecast and history tests passed, including 6 Fall vs 5 Winter.');

require('node:test').test('CourseDiggers distribution reads grade counts without treating metadata as grades', () => {
  const payload = {
    name: 'CMPT 120',
    labels: ['Median Grade', 'Fail Rate', 'F', 'B-', 'A+'],
    xlabels: [2, 3, 4],
    data: [['B-', 12, 4, 11, 0]]
  };
  const distribution = api.parseCourseDiggersDistribution(payload, 'CMPT120');
  assert.equal(distribution.total, 15);
  assert.equal(JSON.stringify(distribution.grades), JSON.stringify([
    { grade: 'F', count: 4 }, { grade: 'B-', count: 11 }, { grade: 'A+', count: 0 }
  ]));
  assert.equal(api.parseCourseDiggersDistribution(payload, 'CMPT125'), null);
  assert.equal(api.parseCourseDiggersDistribution({...payload, data: [['B-', 12, 4, -1, 0]]}, 'CMPT120'), null);
});
