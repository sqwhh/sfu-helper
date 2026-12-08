"use strict";

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../extension/modules/course-insights.js"), "utf8"), sandbox);
const { predictInstructors, parseTerm, isUnassignedInstructor, currentAcademicTerm } = sandbox.window.SFUCourseInsights;

const files = process.argv.slice(2);
if (!files.length) {
  console.error("Usage: node scripts/backtest-instructors.cjs COURSE.json [COURSE.json ...]");
  process.exitCode = 1;
  return;
}

const results = new Map();
const cutoff = currentAcademicTerm().sortValue;
const seasons = ["Spring", "Summer", "Fall"];

for (const file of files) {
  const rows = JSON.parse(fs.readFileSync(file, "utf8")).data.map(([label, section, , , instructors, campus]) => ({
    term: parseTerm(label),
    key: section,
    campus,
    names: String(instructors || "").replace(/<br\s*\/?>/gi, ";").split(/\s*[;\n]\s*/).map(name =>
      name.replace(/<[^>]*>/g, "").replace(/&nbsp;|&#160;/g, " ").trim()).filter(name => !isUnassignedInstructor(name))
  })).filter(row => row.term?.season && row.names.length);
  const targets = new Map();
  for (const row of rows) {
    if (row.term.year < 2016 || row.term.sortValue >= cutoff) continue;
    targets.set(row.term.id + "|" + row.key + "|" + row.campus, row);
  }
  for (const target of targets.values()) {
    const prior = rows.filter(row => row.term.sortValue < target.term.sortValue);
    if (!prior.length) continue;
    const previous = target.term.sortValue - 1;
    const now = parseTerm(seasons[previous % 3] + " " + Math.floor(previous / 3));
    const sameSeason = prior.filter(row => row.term.season === target.term.season);
    const matching = sameSeason.length ? sameSeason : prior;
    const mostRecent = [...matching].sort((a, b) => b.term.sortValue - a.term.sortValue || a.key.localeCompare(b.key))[0];
    function rank(records) {
      const history = new Map();
      for (const row of records) {
        for (const name of row.names) {
          if (!history.has(name)) history.set(name, []);
          history.get(name).push({ term: row.term.label, campus: row.campus, key: row.key });
        }
      }
      return predictInstructors([...history].map(([name, offeringHistory]) => ({ name, offeringHistory })),
        target.term.label, target.campus, now).candidates.map(candidate => candidate.name);
    }
    const candidates = [mostRecent.names.slice(0, 1), rank(matching), rank(prior)];
    const groups = [target.term.year < 2022 ? "2016–2021" : "2022–latest completed",
      new Set(sameSeason.map(row => row.term.id)).size < 3 ? "Sparse season history" : "Established season history"];
    for (const group of groups) {
      if (!results.has(group)) results.set(group, { sections: 0, hits: candidates.map(() => [0, 0]) });
      const summary = results.get(group);
      summary.sections++;
      candidates.forEach((names, index) => {
        for (const [metric, limit] of [1, 3].entries()) {
          if (names.slice(0, limit).some(name => target.names.includes(name))) summary.hits[index][metric]++;
        }
      });
    }
  }
}

console.log("Hit rates by section. Each target uses only earlier terms.");
for (const [group, { sections, hits }] of results) {
  console.log(group, sections, Object.fromEntries(["recent top 1", "hard season top 1/3", "soft season top 1/3"]
    .map((label, index) => [label, hits[index].slice(0, index ? 2 : 1).map(hit => (100 * hit / sections).toFixed(1) + "%").join(" / ")])));
}
