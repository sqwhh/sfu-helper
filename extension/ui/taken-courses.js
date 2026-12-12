"use strict";

const STORAGE_PREFIX = "course-rmp-helper-v2:";
const SETTINGS_KEY = STORAGE_PREFIX + "settings";
const TERMS = [
  { id: "spring", label: "Spring" },
  { id: "summer", label: "Summer" },
  { id: "fall", label: "Fall" }
];
const COURSE_STATUS_OPTIONS = [
  { value: "Taken", label: "Taken", key: "taken" },
  { value: "Planned", label: "Planned", key: "planned" },
  { value: "Transfer", label: "Transfer", key: "transfer" },
  { value: "In Progress", label: "In Progress", key: "in-progress" }
];
const DEFAULT_COURSE_STATUS = "Taken";
const COURSE_HISTORY_URL = "https://sims.erp.sfu.ca/psp/csprd/EMPLOYEE/SA/c/SA_LEARNER_SERVICES.SSS_MY_ACAD.GBL?Page=SSS_MY_ACAD&Action=U&ExactKeys=Y";
const COURSE_HISTORY_OPEN_REQUEST_KEY = STORAGE_PREFIX + "course-history-open-request";
const COURSE_MANAGER_UI = window.SFUCourseManagerUI || {};

const COURSE_MAP = window.SFU_COURSEDIGGERS_PREBUILT_MAP || {};
const BUILT_IN_COURSE_CREDITS = window.SFU_COURSE_CREDITS || window.SFU_COURSE_CREDIT_CATALOG || {};
const COURSE_OPTIONS = Object.keys(COURSE_MAP)
  .map((code) => ({ code: normalizeCourseCode(code), label: formatCourseCode(code) }))
  .filter((item) => item.code)
  .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
const KNOWN_COURSES = new Set(COURSE_OPTIONS.map((item) => item.code));

const DEFAULT_SETTINGS = {
  helperEnabled: true,
  takenCoursesHideEnabled: true,
  takenCourses: [],
  takenCoursesStartTerm: "",
  takenCourseSemesters: [],
  takenCourseCreditCatalog: {},
  studentYearLevel: 1,
  earnedCredits: 0,
  theme: "auto"
};

let settings = { ...DEFAULT_SETTINGS };
let semesters = [];
let activeSuggestionBox = null;
let activeSuggestionIndex = -1;
let courseManagerThemeMedia = null;
const expandedSemesterIds = new Set();
const SEMESTER_COLLAPSE_LIMIT = 5;

function getEffectiveTheme() {
  if (settings.theme === "light" || settings.theme === "dark") return settings.theme;
  return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function applyTheme() {
  const effectiveTheme = getEffectiveTheme();
  document.documentElement.dataset.theme = effectiveTheme;
  document.body.dataset.theme = effectiveTheme;
  const app = document.getElementById("app");
  if (app) {
    app.dataset.theme = effectiveTheme;
    app.dataset.themeSetting = settings.theme || "auto";
  }
}

function watchSystemThemeChanges() {
  if (!window.matchMedia || courseManagerThemeMedia) return;
  courseManagerThemeMedia = window.matchMedia("(prefers-color-scheme: dark)");
  const update = () => {
    if ((settings.theme || "auto") === "auto") applyTheme();
  };
  if (typeof courseManagerThemeMedia.addEventListener === "function") {
    courseManagerThemeMedia.addEventListener("change", update);
  } else if (typeof courseManagerThemeMedia.addListener === "function") {
    courseManagerThemeMedia.addListener(update);
  }
}

function getCourseCodeInput(value) {
  if (value && typeof value === "object") {
    return value.course || value.code || value.courseCode || value.id || value.name || "";
  }
  return value;
}

function normalizeCourseCode(value) {
  const match = String(getCourseCodeInput(value) || "").match(/\b([A-Z]{2,5})[\s._-]*([0-9]{3}[A-Z]?)(?![0-9])\b/i);
  if (!match) return null;
  return `${match[1]}${match[2]}`.toUpperCase();
}

function formatCourseCode(value) {
  const normalized = normalizeCourseCode(value);
  if (!normalized) return String(value || "").trim().toUpperCase();
  const match = normalized.match(/^([A-Z]{2,5})([0-9]{3}[A-Z]?)$/);
  return match ? `${match[1]} ${match[2]}` : normalized;
}

function requestCourseHistoryOpen() {
  const request = { requestedAt: Date.now(), source: "course-planner" };
  SFUSettingsStorage.set({ [COURSE_HISTORY_OPEN_REQUEST_KEY]: request }).catch(() => {});
  window.open(COURSE_HISTORY_URL, "_blank", "noopener");
  setStatus("Opening My Course History. If SFU asks you to sign in, the history page will continue automatically after login.");
}

function extractCourseCodes(text) {
  const found = [];
  const pattern = /\b([A-Z]{2,5})[\s._-]*([0-9]{3}[A-Z]?)(?![0-9])\b/gi;
  let match;
  while ((match = pattern.exec(String(text || "")))) {
    const normalized = normalizeCourseCode(`${match[1]}${match[2]}`);
    if (normalized && !found.includes(normalized)) found.push(normalized);
  }
  return found;
}

function normalizeCourseList(value) {
  const raw = Array.isArray(value) ? value : extractCourseCodes(value);
  const normalized = [];
  raw.forEach((item) => {
    const course = normalizeCourseCode(item);
    if (course && !normalized.includes(course)) normalized.push(course);
  });
  return normalized.sort((a, b) => formatCourseCode(a).localeCompare(formatCourseCode(b), undefined, { numeric: true }));
}

function normalizePlainText(value) {
  return String(value ?? "").replace(/\u00a0/g, " ").replace(/&nbsp;/gi, " ").replace(/\s+/g, " ").trim();
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normalizeGrade(value) {
  const grade = normalizePlainText(value).toUpperCase();
  if (!grade || grade === "N/A" || grade === "NONE") return "";
  return grade.slice(0, 24);
}

function normalizeStatus(value) {
  const raw = normalizePlainText(value);
  if (!raw) return "";
  const compact = raw.toLowerCase().replace(/[\s_-]+/g, " ").trim();
  if (["taken", "complete", "completed", "graded", "enrolled"].includes(compact)) return "Taken";
  if (["planned", "plan", "future"].includes(compact)) return "Planned";
  if (["transfer", "transferred", "transfer credit", "transfer credits"].includes(compact)) return "Transfer";
  if (["in progress", "progress", "current", "currently taking"].includes(compact)) return "In Progress";
  const direct = COURSE_STATUS_OPTIONS.find((item) => item.value.toLowerCase() === compact || item.key === compact);
  return direct ? direct.value : raw.slice(0, 40);
}

function statusKey(value) {
  const status = normalizeStatus(value) || DEFAULT_COURSE_STATUS;
  const option = COURSE_STATUS_OPTIONS.find((item) => item.value === status);
  return option ? option.key : status.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "custom";
}

function createStatusOptions(selectedStatus = DEFAULT_COURSE_STATUS) {
  const selected = normalizeStatus(selectedStatus) || DEFAULT_COURSE_STATUS;
  return COURSE_STATUS_OPTIONS.map((item) => `<option value="${item.value}"${item.value === selected ? " selected" : ""}>${item.label}</option>`).join("");
}

function applyStatusAppearanceToRow(row) {
  if (!row) return;
  const status = normalizeStatus(row.querySelector(".status-input")?.value || row.dataset.status || DEFAULT_COURSE_STATUS) || DEFAULT_COURSE_STATUS;
  row.dataset.status = statusKey(status);
}

function normalizeCredits(value) {
  if (value === null || value === undefined || value === "") return null;
  const text = String(value).replace(/,/g, ".").replace(/[^0-9.]/g, "");
  if (!text) return null;
  const credits = Number(text);
  if (!Number.isFinite(credits) || credits <= 0) return null;
  return Math.round(credits * 100) / 100;
}

function normalizeCourseCreditCatalog(value = {}) {
  const catalog = {};
  const addEntries = (source) => {
    if (!source || typeof source !== "object") return;
    Object.entries(source).forEach(([rawCourse, rawCredits]) => {
      const course = normalizeCourseCode(rawCourse);
      const credits = normalizeCredits(rawCredits);
      if (course && credits !== null) catalog[course] = credits;
    });
  };
  addEntries(BUILT_IN_COURSE_CREDITS);
  addEntries(value);
  return catalog;
}

function getFallbackCourseCredits(course) {
  const normalized = normalizeCourseCode(course);
  if (!normalized) return null;
  const overrides = {
    CMPT295: 4,
    ECON103: 4,
    ECON105: 4,
    CHEM121: 4,
    CHEM122: 4,
    PHYS120: 4,
    PHYS121: 4,
    PHYS125: 4,
    PHYS126: 4,
    BISC101: 4,
    BISC102: 4
  };
  if (overrides[normalized]) return overrides[normalized];
  return KNOWN_COURSES.has(normalized) ? 3 : null;
}

function getCourseCredits(course, catalog = settings.takenCourseCreditCatalog || {}) {
  const normalized = normalizeCourseCode(course);
  if (!normalized) return null;
  const stored = normalizeCredits(catalog[normalized]);
  return stored !== null ? stored : getFallbackCourseCredits(normalized);
}

function formatCredits(value) {
  const credits = normalizeCredits(value);
  if (credits === null) return "";
  return Number.isInteger(credits) ? String(credits) : credits.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

function normalizeCourseRecord(item, catalog = {}) {
  const course = normalizeCourseCode(item);
  if (!course) return null;
  const record = item && typeof item === "object" ? item : {};
  const explicitCredits = normalizeCredits(record.credits ?? record.units ?? record.creditHours);
  const catalogCredits = getCourseCredits(course, catalog);
  return {
    ...record,
    course,
    grade: normalizeGrade(record.grade ?? record.letterGrade ?? record.mark),
    credits: explicitCredits !== null ? explicitCredits : catalogCredits,
    status: normalizeStatus(record.status),
    source: normalizePlainText(record.source),
    updatedAt: normalizePlainText(record.updatedAt)
  };
}

function normalizeCourseRecords(value, catalog = {}) {
  const raw = Array.isArray(value) ? value : [];
  const map = new Map();
  raw.forEach((item) => {
    const record = normalizeCourseRecord(item, catalog);
    if (!record) return;
    const existing = map.get(record.course) || { course: record.course, grade: "", credits: null, status: "", source: "", updatedAt: "" };
    map.set(record.course, {
      ...existing, ...record,
      course: record.course,
      grade: record.grade || existing.grade || "",
      credits: record.credits !== null ? record.credits : (existing.credits !== null ? existing.credits : getCourseCredits(record.course, catalog)),
      status: record.status || existing.status || "",
      source: record.source || existing.source || "",
      updatedAt: record.updatedAt || existing.updatedAt || ""
    });
  });
  return Array.from(map.values()).sort((a, b) => formatCourseCode(a.course).localeCompare(formatCourseCode(b.course), undefined, { numeric: true }));
}

function extractCreditCatalogFromSemesters(list = []) {
  const catalog = {};
  list.forEach((semester) => {
    (semester.courseRecords || []).forEach((record) => {
      const course = normalizeCourseCode(record.course);
      const credits = normalizeCredits(record.credits);
      if (course && credits !== null) catalog[course] = credits;
    });
  });
  return catalog;
}

function getCourseRecord(semester, course) {
  const normalized = normalizeCourseCode(course);
  if (!normalized) return null;
  return normalizeCourseRecords(semester.courseRecords || [], settings.takenCourseCreditCatalog || {}).find((record) => record.course === normalized) || {
    course: normalized,
    grade: "",
    credits: getCourseCredits(normalized),
    status: ""
  };
}

function termIndex(termId) {
  return TERMS.findIndex((term) => term.id === termId);
}

function makeTermId(year, term) {
  return `${Number(year)}-${term}`;
}

function parseTermId(id) {
  const match = String(id || "").match(/^(\d{4})-(spring|summer|fall)$/i);
  if (!match) return null;
  return { year: Number(match[1]), term: match[2].toLowerCase() };
}

function termLabel(id) {
  const parsed = parseTermId(id);
  if (!parsed) return String(id || "Semester");
  const term = TERMS.find((item) => item.id === parsed.term);
  return `${term ? term.label : parsed.term} ${parsed.year}`;
}

function compareTermIds(a, b) {
  const left = parseTermId(a);
  const right = parseTermId(b);
  if (!left && !right) return String(a).localeCompare(String(b));
  if (!left) return 1;
  if (!right) return -1;
  if (left.year !== right.year) return left.year - right.year;
  return termIndex(left.term) - termIndex(right.term);
}

function currentTermId(date = new Date()) {
  return SFUSettingsStorage.plannerTerm(0, date);
}

function deriveAutomaticStudyProgress(earnedCredits = 0) {
  if (typeof COURSE_MANAGER_UI.deriveCreditProgress === "function") {
    return COURSE_MANAGER_UI.deriveCreditProgress(earnedCredits);
  }
  const credits = Math.max(0, Number(earnedCredits) || 0);
  const yearLevel = credits >= 90 ? 4 : Math.max(1, Math.floor(credits / 30) + 1);
  const nextThreshold = yearLevel < 4 ? yearLevel * 30 : null;
  return {
    yearLevel,
    yearLabel: yearLevel >= 4 ? "Year 4+" : `Year ${yearLevel}`,
    earnedCredits: Math.round(credits * 100) / 100,
    nextThreshold,
    creditsToNextYear: nextThreshold === null ? 0 : Math.max(0, Math.round((nextThreshold - credits) * 100) / 100),
    nextYearLabel: nextThreshold === null ? "Final-year standing" : `Year ${yearLevel + 1}`,
    isFinalYear: yearLevel >= 4,
    source: "completed Taken and Transfer credits"
  };
}

function nextTermId(id) {
  const parsed = parseTermId(id);
  if (!parsed) return currentTermId();
  const index = termIndex(parsed.term);
  if (index < TERMS.length - 1) return makeTermId(parsed.year, TERMS[index + 1].id);
  return makeTermId(parsed.year + 1, TERMS[0].id);
}

function buildTermRange(startId, endId) {
  const start = parseTermId(startId) ? startId : currentTermId();
  let end = parseTermId(endId) ? endId : currentTermId();
  if (compareTermIds(start, end) > 0) end = start;

  const ids = [];
  let cursor = start;
  let guard = 0;
  while (compareTermIds(cursor, end) <= 0 && guard < 80) {
    ids.push(cursor);
    cursor = nextTermId(cursor);
    guard += 1;
  }
  return ids;
}

function normalizeSemesters(value, catalog = settings.takenCourseCreditCatalog || {}) {
  const raw = Array.isArray(value) ? value : [];
  const map = new Map();
  raw.forEach((item, index) => {
    if (!item || typeof item !== "object") return;
    const id = String(item.termId || item.id || item.term || `custom-${index + 1}`).trim().toLowerCase();
    if (!id) return;
    const courseObjects = Array.isArray(item.courses) ? item.courses.filter((course) => course && typeof course === "object") : [];
    const explicitRecords = normalizeCourseRecords([
      ...courseObjects,
      ...(Array.isArray(item.courseRecords) ? item.courseRecords : []),
      ...(Array.isArray(item.courseDetails) ? item.courseDetails : []),
      ...(Array.isArray(item.items) ? item.items : [])
    ], catalog);
    const courses = normalizeCourseList([
      ...(Array.isArray(item.courses) ? item.courses : extractCourseCodes(item.courses || "")),
      ...explicitRecords.map((record) => record.course)
    ]);
    const courseRecords = normalizeCourseRecords([
      ...courses.map((course) => ({ course, credits: getCourseCredits(course, catalog) })),
      ...explicitRecords
    ], catalog);
    map.set(id, {
      termId: id,
      label: String(item.label || termLabel(id)).trim(),
      courses,
      courseRecords
    });
  });
  return Array.from(map.values()).sort((a, b) => compareTermIds(a.termId, b.termId));
}

function flattenSemesterCourses(list) {
  return normalizeCourseList(list.flatMap((semester) => [
    ...(semester.courses || []),
    ...(semester.courseRecords || []).map((record) => record.course)
  ]));
}

function calculateEarnedCreditSummary(list = semesters, catalog = settings.takenCourseCreditCatalog || {}) {
  const completedByCourse = new Map();
  const normalizedList = normalizeSemesters(list, catalog);

  normalizedList.forEach((semester) => {
    getSemesterRecordsForSummary(semester, catalog).forEach((record) => {
      const course = normalizeCourseCode(record.course);
      const status = statusKey(record.status || DEFAULT_COURSE_STATUS);
      if (!course || (status !== "taken" && status !== "transfer")) return;
      const grade = normalizeGrade(record.grade);
      if (/^(?:F|FD|N|NC|WD|WE|W|AU|DE|GN|IP)$/.test(grade)) return;
      if (status !== "transfer" && !/^(?:A[+-]?|B[+-]?|C[+-]?|D|P|CR|S|AEG)$/.test(grade)) return;
      const credits = normalizeCredits(record.credits) ?? getCourseCredits(course, catalog);
      if (credits === null) return;
      const existing = completedByCourse.get(course);
      if (!existing || credits > existing.credits || (existing.status === "transfer" && status === "taken")) {
        completedByCourse.set(course, { course, credits, status });
      }
    });
  });

  let earnedCredits = 0;
  let takenCredits = 0;
  let transferCredits = 0;
  completedByCourse.forEach((entry) => {
    earnedCredits += entry.credits;
    if (entry.status === "transfer") transferCredits += entry.credits;
    else takenCredits += entry.credits;
  });

  const round = (value) => Math.round(value * 100) / 100;
  return {
    earnedCredits: round(earnedCredits),
    takenCredits: round(takenCredits),
    transferCredits: round(transferCredits),
    completedCourses: completedByCourse.size
  };
}

function getSemesterRecordsForSummary(semester, catalog = settings.takenCourseCreditCatalog || {}) {
  const records = normalizeCourseRecords(semester?.courseRecords || [], catalog);
  const existing = new Set(records.map((record) => record.course));
  normalizeCourseList(semester?.courses || []).forEach((course) => {
    if (!existing.has(course)) {
      records.push({ course, grade: "", credits: getCourseCredits(course, catalog), status: DEFAULT_COURSE_STATUS, source: "manual" });
    }
  });
  return records;
}

function normalizeSettings(value = {}) {
  const merged = { ...DEFAULT_SETTINGS, ...(value || {}) };
  const baseCreditCatalog = normalizeCourseCreditCatalog(merged.takenCourseCreditCatalog || merged.courseCreditCatalog || {});
  const normalizedSemesters = normalizeSemesters(merged.takenCourseSemesters, baseCreditCatalog);
  const takenCourseCreditCatalog = normalizeCourseCreditCatalog({
    ...baseCreditCatalog,
    ...extractCreditCatalogFromSemesters(normalizedSemesters)
  });
  const takenCoursesStartTerm = String(merged.takenCoursesStartTerm || "").trim().toLowerCase();
  const finalSemesters = normalizeSemesters(normalizedSemesters, takenCourseCreditCatalog);
  const creditSummary = calculateEarnedCreditSummary(finalSemesters, takenCourseCreditCatalog);
  const automaticProgress = deriveAutomaticStudyProgress(creditSummary.earnedCredits);
  const cleaned = { ...merged };
  ["coursePlannerProgramUrl","coursePlannerProgramSavedAt","coursePlannerMinorUrl","coursePlannerMinorSavedAt","coursePlannerSecondMajorUrl","coursePlannerSecondMajorSavedAt","coursePlannerAdditionalProgramUrl","coursePlannerAdditionalProgramType","coursePlannerAdditionalProgramSavedAt","coursePlannerAdditionalPrograms","smartPlannerSavedPlans"].forEach((key) => delete cleaned[key]);
  return {
    ...cleaned,
    courseWatchlist: normalizeCourseList(merged.courseWatchlist),
    takenCoursesHideEnabled: typeof merged.takenCoursesHideEnabled === "boolean" ? merged.takenCoursesHideEnabled : DEFAULT_SETTINGS.takenCoursesHideEnabled,
    takenCoursesStartTerm,
    takenCourseSemesters: finalSemesters,
    takenCourseCreditCatalog,
    // Stored for compatibility with older extension surfaces. Both values are
    // always recalculated from completed Taken and Transfer credits.
    studentYearLevel: automaticProgress.yearLevel,
    earnedCredits: creditSummary.earnedCredits,
    takenCourses: normalizeCourseList([...(merged.takenCourses || []), ...flattenSemesterCourses(normalizedSemesters)])
  };
}

function setStatus(message) {
  const status = document.getElementById("status");
  if (status) status.textContent = message;
}

// Only remember the count so a cold storage read can reserve the previous grid.
const semesterCountKey = "sfu-planner-semester-count";
function showSemesterLoading(count, label) {
  const grid = document.querySelector(".sfu-semester-loading");
  if (!grid) return;
  const stage = grid.querySelector(".sfu-planner-stage");
  globalThis.sfuThinkingState?.(stage, label);
  const card = grid.querySelector(".sfu-semester-placeholder");
  while (grid.childElementCount > count + 1) grid.lastElementChild.remove();
  while (grid.childElementCount < count + 1) grid.append(card.cloneNode(true));
}

async function loadSettings() {
  const stored = await SFUSettingsStorage.get(SETTINGS_KEY);
  const storedSettings = stored[SETTINGS_KEY] || {};
  settings = normalizeSettings(storedSettings);
  applyTheme();
  watchSystemThemeChanges();
  semesters = normalizeSemesters(settings.takenCourseSemesters);

  if (!settings.takenCoursesStartTerm) {
    const firstSaved = semesters[0]?.termId;
    settings.takenCoursesStartTerm = firstSaved || currentTermId();
  }

  const creditSummary = calculateEarnedCreditSummary(semesters, settings.takenCourseCreditCatalog || {});
  const automaticProgress = deriveAutomaticStudyProgress(creditSummary.earnedCredits);
  settings.studentYearLevel = automaticProgress.yearLevel;
  settings.earnedCredits = creditSummary.earnedCredits;
  ensureSemesterRange();

  showSemesterLoading(semesters.length, "Updating credits and GPA…");

  // Persist credit-derived standing so every extension surface shows the same year.
  if (
    Number(storedSettings.studentYearLevel) !== settings.studentYearLevel ||
    Number(storedSettings.earnedCredits) !== settings.earnedCredits ||
    String(storedSettings.takenCoursesStartTerm || "") !== settings.takenCoursesStartTerm
  ) {
    await SFUSettingsStorage.set({ [SETTINGS_KEY]: settings });
  }
  return settings;
}

function getMaxSemesterId() {
  const savedMax = semesters.reduce((max, semester) => compareTermIds(semester.termId, max) > 0 ? semester.termId : max, settings.takenCoursesStartTerm || currentTermId());
  return compareTermIds(savedMax, currentTermId()) > 0 ? savedMax : currentTermId();
}

function ensureSemesterRange() {
  const start = parseTermId(settings.takenCoursesStartTerm) ? settings.takenCoursesStartTerm : currentTermId();
  const existing = new Map(semesters.map((semester) => [semester.termId, semester]));
  const ids = new Set(buildTermRange(start, getMaxSemesterId()));

  // Do not delete saved courses just because the starting semester changed.
  semesters.forEach((semester) => {
    if ((semester.courses || []).length) ids.add(semester.termId);
  });

  semesters = Array.from(ids)
    .sort(compareTermIds)
    .map((id) => existing.get(id) || { termId: id, label: termLabel(id), courses: [], courseRecords: [] });
}

async function saveSettings(message = "Saved.") {
  semesters = normalizeSemesters(semesters);
  const creditSummary = calculateEarnedCreditSummary(semesters, settings.takenCourseCreditCatalog || {});
  const automaticProgress = deriveAutomaticStudyProgress(creditSummary.earnedCredits);
  settings = normalizeSettings({
    ...settings,
    studentYearLevel: automaticProgress.yearLevel,
    earnedCredits: creditSummary.earnedCredits,
    takenCoursesStartTerm: settings.takenCoursesStartTerm,
    takenCourseSemesters: semesters,
    takenCourseCreditCatalog: settings.takenCourseCreditCatalog || {},
    takenCourses: flattenSemesterCourses(semesters)
  });
  await SFUSettingsStorage.set({ [SETTINGS_KEY]: settings });
  setStatus(message);
  render();
}

function populateStartControls() {
  const termSelect = document.getElementById("start-term");
  const yearSelect = document.getElementById("start-year");
  if (!termSelect || !yearSelect) return;

  termSelect.innerHTML = TERMS.map((term) => `<option value="${term.id}">${term.label}</option>`).join("");

  const currentYear = new Date().getFullYear();
  const years = [];
  for (let year = currentYear + 2; year >= 2005; year -= 1) years.push(year);
  yearSelect.innerHTML = years.map((year) => `<option value="${year}">${year}</option>`).join("");

  const parsed = parseTermId(settings.takenCoursesStartTerm) || parseTermId(currentTermId());
  termSelect.value = parsed.term;
  yearSelect.value = String(parsed.year);
}

function getSemesterById(termId) {
  return semesters.find((semester) => semester.termId === termId) || null;
}

function searchCourses(query) {
  const normalized = String(query || "").replace(/[^a-z0-9]/gi, "").toUpperCase();
  if (!normalized) return [];

  const starts = [];
  const contains = [];
  for (const item of COURSE_OPTIONS) {
    if (item.code.startsWith(normalized)) starts.push(item);
    else if (item.code.includes(normalized)) contains.push(item);
    if (starts.length >= 12) break;
  }
  return [...starts, ...contains].slice(0, 12);
}

function closeSuggestions() {
  if (activeSuggestionBox) {
    activeSuggestionBox.classList.remove("open");
    activeSuggestionBox.innerHTML = "";
    activeSuggestionBox = null;
  }
  activeSuggestionIndex = -1;
}

function getSuggestionButtons(box = activeSuggestionBox) {
  return Array.from(box?.querySelectorAll?.(".suggestion[data-course]") || []);
}

function setActiveSuggestion(index) {
  const buttons = getSuggestionButtons();
  if (!buttons.length) {
    activeSuggestionIndex = -1;
    return;
  }
  activeSuggestionIndex = ((index % buttons.length) + buttons.length) % buttons.length;
  buttons.forEach((button, idx) => {
    const isActive = idx === activeSuggestionIndex;
    button.classList.toggle("active", isActive);
    button.setAttribute("aria-selected", isActive ? "true" : "false");
    if (isActive) button.scrollIntoView({ block: "nearest" });
  });
}

function fillCreditsForRow(row, course, { replaceExisting = false } = {}) {
  const normalized = normalizeCourseCode(course);
  if (!row || !normalized) return null;
  const credits = getCourseCredits(normalized);
  const creditsInput = row.querySelector(".credits-input");
  if (creditsInput && credits !== null && (replaceExisting || !creditsInput.value)) {
    creditsInput.value = formatCredits(credits);
  }
  return credits;
}

function selectSuggestion(button) {
  const row = button?.closest?.(".course-record-row");
  const input = row?.querySelector?.(".course-input");
  const course = normalizeCourseCode(button?.dataset?.course || button?.textContent || "");
  if (!row || !input || !course) return;
  input.value = formatCourseCode(course);
  fillCreditsForRow(row, course, { replaceExisting: true });
  closeSuggestions();
  saveCourseRecordFromRow(row, `${formatCourseCode(course)} saved.`).catch(() => setStatus("Could not save course."));
}

function renderSuggestions(input) {
  const picker = input.closest(".course-picker");
  const box = picker?.querySelector(".course-suggestions");
  if (!box) return;
  const results = searchCourses(input.value);
  activeSuggestionBox = box;
  box.innerHTML = "";

  if (!results.length) {
    box.classList.remove("open");
    return;
  }

  activeSuggestionIndex = -1;
  results.forEach((item, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "suggestion";
    button.dataset.course = item.code;
    button.dataset.index = String(index);
    button.setAttribute("role", "option");
    button.setAttribute("aria-selected", "false");
    button.textContent = item.label;
    box.appendChild(button);
  });
  box.classList.add("open");
}

async function addCoursesToSemester(termId, text) {
  const semester = getSemesterById(termId);
  if (!semester) return;

  const incoming = normalizeCourseList(text);
  if (!incoming.length) {
    setStatus("Type a course like CMPT 225 first.");
    return;
  }

  const unknown = incoming.filter((course) => !KNOWN_COURSES.has(course));
  const accepted = incoming.filter((course) => KNOWN_COURSES.has(course));

  if (!accepted.length) {
    setStatus(`${unknown.map(formatCourseCode).join(", ")} not found in the built-in SFU course list.`);
    return;
  }

  semester.courses = normalizeCourseList([...semester.courses, ...accepted]);
  semester.courseRecords = normalizeCourseRecords([
    ...(semester.courseRecords || []),
    ...accepted.map((course) => ({ course, credits: getCourseCredits(course), status: DEFAULT_COURSE_STATUS }))
  ], settings.takenCourseCreditCatalog || {});
  const ignored = unknown.length ? ` Ignored unknown: ${unknown.map(formatCourseCode).join(", ")}.` : "";
  await saveSettings(`Added ${accepted.map(formatCourseCode).join(", ")}.${ignored}`);
}

async function removeCourseFromSemester(termId, course) {
  const semester = getSemesterById(termId);
  if (!semester) return;
  const normalized = normalizeCourseCode(course);
  semester.courses = normalizeCourseList(semester.courses).filter((item) => item !== normalized);
  semester.courseRecords = normalizeCourseRecords(semester.courseRecords || [], settings.takenCourseCreditCatalog || {}).filter((record) => record.course !== normalized);
  await saveSettings(`${formatCourseCode(normalized)} removed from ${termLabel(termId)}.`);
}

async function changeStartTerm() {
  const term = document.getElementById("start-term")?.value || "fall";
  const year = document.getElementById("start-year")?.value || new Date().getFullYear();
  settings.takenCoursesStartTerm = makeTermId(year, term);
  ensureSemesterRange();
  await saveSettings(`Starting semester set to ${termLabel(settings.takenCoursesStartTerm)}.`);
}

async function addNextSemester() {
  const last = semesters[semesters.length - 1]?.termId || settings.takenCoursesStartTerm || currentTermId();
  const next = nextTermId(last);
  semesters.push({ termId: next, label: termLabel(next), courses: [] });
  await saveSettings(`${termLabel(next)} added.`);
}

function canDeleteSemester(termId) {
  const lastTermId = semesters[semesters.length - 1]?.termId || "";
  if (typeof COURSE_MANAGER_UI.canDeleteAddedSemester === "function") {
    return COURSE_MANAGER_UI.canDeleteAddedSemester(termId, lastTermId, currentTermId(), compareTermIds);
  }
  return !!termId && termId === lastTermId && compareTermIds(termId, currentTermId()) > 0;
}

async function deleteAddedSemester(termId) {
  if (!canDeleteSemester(termId)) {
    setStatus("Only the latest manually added future semester can be deleted.");
    return;
  }
  const semester = getSemesterById(termId);
  const records = semester ? getSemesterRecords(semester) : [];
  if (records.length && !window.confirm(`${termLabel(termId)} contains ${records.length} course row${records.length === 1 ? "" : "s"}. Delete the semester and its rows?`)) return;
  semesters = semesters.filter((item) => item.termId !== termId);
  expandedSemesterIds.delete(termId);
  await saveSettings(`${termLabel(termId)} deleted.`);
}

function updateAutomaticYearIndicator() {
  const icon = document.getElementById("student-year-icon");
  const label = document.getElementById("student-year-label");
  const creditDetail = document.getElementById("student-year-academic-year");
  const card = document.getElementById("student-year-card");
  const creditSummary = calculateEarnedCreditSummary(semesters, settings.takenCourseCreditCatalog || {});
  const progress = deriveAutomaticStudyProgress(creditSummary.earnedCredits);

  settings.studentYearLevel = progress.yearLevel;
  settings.earnedCredits = creditSummary.earnedCredits;
  if (icon) icon.textContent = String(progress.yearLevel);
  if (label) label.textContent = progress.yearLabel;
  if (creditDetail) {
    creditDetail.textContent = progress.isFinalYear
      ? `${formatCredits(progress.earnedCredits) || "0"} earned credits`
      : `${formatCredits(progress.earnedCredits) || "0"} / ${formatCredits(progress.nextThreshold)} credits`;
  }
  if (card) {
    const explanation = progress.isFinalYear
      ? `${progress.yearLabel} is based on ${formatCredits(progress.earnedCredits) || "0"} completed Taken and Transfer credits.`
      : `${progress.yearLabel} is based on ${formatCredits(progress.earnedCredits) || "0"} completed credits. ${formatCredits(progress.creditsToNextYear)} more credits are needed for ${progress.nextYearLabel}.`;
    card.title = explanation;
    card.setAttribute("aria-label", explanation);
    card.style.setProperty("--year-progress", `${Math.round((progress.bandProgress || 0) * 100)}%`);
  }
  return { ...progress, ...creditSummary };
}

async function clearAll() {
  const confirmed = window.confirm("Remove all saved taken courses from every semester?");
  if (!confirmed) return;
  semesters = semesters.map((semester) => ({ ...semester, courses: [], courseRecords: [] }));
  await saveSettings("All taken courses cleared.");
}


const GRADE_OPTIONS = ["", "A+", "A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D", "F", "P", "CR", "N", "W", "WD", "AU", "IP"];
const VALID_GRADE_VALUES = new Set(GRADE_OPTIONS.filter(Boolean).map((grade) => normalizeGrade(grade)));

function setupGradePicker() {
  const list = document.getElementById("grade-options-list");
  const rows = document.getElementById("semester-list");
  if (!list || !rows) return;
  list.innerHTML = GRADE_OPTIONS.map((grade, i) =>
    `<div role="option" id="grade-option-${i}" data-grade="${grade}">${grade || "Clear"}</div>`
  ).join("");
  let input = null;
  let active = -1;

  function close() {
    if (!input) return;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    input = null;
    list.hidePopover();
  }

  function highlight(index) {
    active = (index + GRADE_OPTIONS.length) % GRADE_OPTIONS.length;
    const option = list.children[active];
    list.querySelector(".active")?.classList.remove("active");
    option.classList.add("active");
    input.setAttribute("aria-activedescendant", option.id);
    option.scrollIntoView({block: "nearest"});
  }

  function positionList() {
    const rect = input.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom;
    const above = below < 240 && rect.top > below;
    list.style.left = Math.max(4, Math.min(rect.left, window.innerWidth - 108)) + "px";
    list.style.maxHeight = Math.min(232, (above ? rect.top : below) - 10) + "px";
    list.style.top = above ? "auto" : rect.bottom + 4 + "px";
    list.style.bottom = above ? window.innerHeight - rect.top + 4 + "px" : "auto";
  }

  function open(field) {
    close();
    input = field;
    positionList();
    for (const option of list.children) {
      option.setAttribute("aria-selected", String(option.dataset.grade === input.value));
    }
    list.showPopover();
    input.setAttribute("aria-expanded", "true");
    highlight(Math.max(0, GRADE_OPTIONS.indexOf(input.value)));
  }

  function choose(grade) {
    const field = input;
    close();
    field.value = grade;
    field.dispatchEvent(new Event("change", {bubbles: true}));
  }

  list.addEventListener("mousedown", event => event.preventDefault());
  list.addEventListener("click", event => {
    const option = event.target.closest("[data-grade]");
    if (input && option) choose(option.dataset.grade);
  });
  rows.addEventListener("click", event => {
    if (event.target.matches(".grade-input")) input === event.target ? close() : open(event.target);
  });
  rows.addEventListener("keydown", event => {
    if (!event.target.matches(".grade-input")) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!input) open(event.target);
      else highlight(active + (event.key === "ArrowDown" ? 1 : -1));
    } else if (input && event.key === "Enter") {
      event.preventDefault();
      choose(GRADE_OPTIONS[active]);
    } else if (event.key === "Escape") close();
  });
  rows.addEventListener("input", close);
  rows.addEventListener("focusout", close);
  window.addEventListener("resize", close);
  document.addEventListener("scroll", event => {
    if (!input || event.target === list) return;
    const rect = input.getBoundingClientRect();
    if (rect.bottom <= 0 || rect.top >= window.innerHeight) close();
    else positionList();
  }, true);
}

function makeEmptyCourseRecord() {
  return { course: "", grade: "", credits: null, status: DEFAULT_COURSE_STATUS, source: "manual" };
}

function getSemesterRecords(semester) {
  const records = normalizeCourseRecords(semester.courseRecords || [], settings.takenCourseCreditCatalog || {});
  const existing = new Set(records.map((record) => record.course));
  normalizeCourseList(semester.courses || []).forEach((course) => {
    if (!existing.has(course)) records.push({ course, grade: "", credits: getCourseCredits(course), status: DEFAULT_COURSE_STATUS, source: "manual" });
  });
  return records.sort((a, b) => formatCourseCode(a.course).localeCompare(formatCourseCode(b.course), undefined, { numeric: true }));
}

function getGradedCourseStats() {
  let gradedCourses = 0;
  let gradedCredits = 0;
  semesters.forEach((semester) => {
    getSemesterRecords(semester).forEach((record) => {
      const grade = normalizeGrade(record.grade);
      if (!grade) return;
      gradedCourses += 1;
      const credits = normalizeCredits(record.credits);
      const fallbackCredits = credits !== null ? credits : getCourseCredits(record.course);
      if (fallbackCredits !== null) gradedCredits += fallbackCredits;
    });
  });
  gradedCredits = Math.round(gradedCredits * 100) / 100;
  return { gradedCourses, gradedCredits };
}


const SFU_GRADE_POINTS = {
  "A+": 4.33,
  "A": 4.00,
  "A-": 3.67,
  "B+": 3.33,
  "B": 3.00,
  "B-": 2.67,
  "C+": 2.33,
  "C": 2.00,
  "C-": 1.67,
  "D": 1.00,
  "F": 0.00
};
const NON_GPA_GRADE_OPTIONS = new Set(["P", "CR", "N", "W", "WD", "AU", "IP", "WE", "AE", "GN", "-", "—"]);

function getGradePoints(grade) {
  const normalized = normalizeGrade(grade);
  if (!normalized || NON_GPA_GRADE_OPTIONS.has(normalized)) return null;
  return Object.prototype.hasOwnProperty.call(SFU_GRADE_POINTS, normalized) ? SFU_GRADE_POINTS[normalized] : null;
}

function isTransferCourse(course = {}) {
  const status = normalizeStatus(course.status || "");
  const source = normalizePlainText(course.source || "").toLowerCase();
  const type = normalizePlainText(course.type || course.courseType || "").toLowerCase();
  return statusKey(status) === "transfer" || source.includes("transfer") || type.includes("transfer") || course.transfer === true || course.isTransfer === true;
}

function isPlannedCourse(course = {}) {
  return statusKey(course.status || "") === "planned";
}

function isInProgressCourse(course = {}) {
  return statusKey(course.status || "") === "in-progress" || normalizeGrade(course.grade) === "IP";
}

function isFinalGradedCourse(course = {}) {
  return !isTransferCourse(course) && !isPlannedCourse(course) && !isInProgressCourse(course) && getGradePoints(course.grade) !== null;
}

function getCourseAttemptId(course = {}, fallbackIndex = 0) {
  const explicitId = normalizePlainText(course.id || course.recordId || course.uuid || course.attemptId || course.gpaId || course.__gpaId);
  if (explicitId) return explicitId;
  const term = normalizePlainText(course.termId || course.term || course.semester || course.label || "unknown-term").toLowerCase() || "unknown-term";
  const code = normalizeCourseCode(course) || "unknown-course";
  return `${term}:${code}:${fallbackIndex}`;
}

function getCourseTermSortValue(course = {}, fallbackIndex = 0) {
  const termMonth = { spring: 0, summer: 4, fall: 8 };
  const termSources = [course.termId, course.term, course.semester, course.termLabel, course.label, course.session].map(normalizePlainText).filter(Boolean);

  for (const source of termSources) {
    const parsed = parseTermId(source.toLowerCase());
    if (parsed) return Date.UTC(parsed.year, termMonth[parsed.term] ?? 0, 1);

    const namedTerm = source.match(/\b(spring|summer|fall)\b\s*(\d{4})|\b(\d{4})\b\s*(spring|summer|fall)\b/i);
    if (namedTerm) {
      const term = (namedTerm[1] || namedTerm[4] || "").toLowerCase();
      const year = Number(namedTerm[2] || namedTerm[3]);
      if (term && Number.isFinite(year)) return Date.UTC(year, termMonth[term] ?? 0, 1);
    }

    const sfuTerm = source.match(/^1(\d{2})(1|4|7)$/);
    if (sfuTerm) {
      const year = 2000 + Number(sfuTerm[1]);
      const term = sfuTerm[2] === "1" ? "spring" : sfuTerm[2] === "4" ? "summer" : "fall";
      return Date.UTC(year, termMonth[term], 1);
    }
  }

  const dateSources = [course.completedAt, course.updatedAt, course.createdAt, course.date, course.importedAt].map(normalizePlainText).filter(Boolean);
  for (const source of dateSources) {
    const time = Date.parse(source);
    if (Number.isFinite(time)) return time;
  }

  return Number(fallbackIndex) || 0;
}

function getBestAttemptsByCourse(courses = []) {
  const latest = new Map();
  courses.forEach((course, index) => {
    const code = normalizeCourseCode(course);
    if (!code || !isFinalGradedCourse(course)) return;
    const sortValue = getCourseTermSortValue(course, course.__gpaIndex ?? index);
    const tieBreaker = Number(course.__gpaIndex ?? index) || 0;
    const current = latest.get(code);
    const points = getGradePoints(course.grade), previousPoints = current ? getGradePoints(current.course.grade) : null;
    // SFU excludes the lower grade; the most recent attempt only breaks ties.
    if (!current || points > previousPoints || points === previousPoints && (sortValue > current.sortValue || sortValue === current.sortValue && tieBreaker > current.tieBreaker)) {
      latest.set(code, { course, sortValue, tieBreaker });
    }
  });
  return latest;
}

function getAllCourseAttempts() {
  let globalIndex = 0;
  return semesters.flatMap((semester, semesterIndex) => getSemesterRecords(semester).map((record, rowIndex) => {
    const attempt = {
      ...record,
      termId: semester.termId,
      termLabel: semester.label || termLabel(semester.termId),
      __semesterIndex: semesterIndex,
      __rowIndex: rowIndex,
      __gpaIndex: globalIndex
    };
    attempt.__gpaId = getCourseAttemptId(attempt, globalIndex);
    globalIndex += 1;
    return attempt;
  }));
}

function calculateGPA(courses = []) {
  const attempts = (Array.isArray(courses) ? courses : []).map((course, index) => ({
    ...(course && typeof course === "object" ? course : { course }),
    __gpaIndex: course?.__gpaIndex ?? index
  })).filter((course) => normalizeCourseCode(course));

  const nonTransferAttempts = attempts.filter((course) => !isTransferCourse(course));
  const latestByCourse = getBestAttemptsByCourse(nonTransferAttempts);
  const result = {
    gpa: null,
    gpaCredits: 0,
    countedCourses: 0,
    transferCreditsExcluded: 0,
    retakeAttemptsExcluded: 0,
    ungradedCoursesExcluded: 0,
    excludedCourseIds: {},
    countedCourseIds: {}
  };

  let gradePointCredits = 0;

  attempts.forEach((course, index) => {
    const id = getCourseAttemptId(course, course.__gpaIndex ?? index);
    const code = normalizeCourseCode(course);
    const credits = normalizeCredits(course.credits) ?? getCourseCredits(code);
    const latest = latestByCourse.get(code)?.course || null;
    let reason = "";

    if (isTransferCourse(course)) {
      reason = "transfer";
      if (credits !== null) result.transferCreditsExcluded = Math.round((result.transferCreditsExcluded + credits) * 100) / 100;
    } else if (isInProgressCourse(course)) {
      reason = "in-progress";
      result.ungradedCoursesExcluded += 1;
    } else if (latest && latest !== course && getGradePoints(course.grade) !== null && !isPlannedCourse(course)) {
      reason = "retake";
      result.retakeAttemptsExcluded += 1;
    } else if (isPlannedCourse(course)) {
      reason = "planned";
      result.ungradedCoursesExcluded += 1;
    } else {
      const gradePoints = getGradePoints(course.grade);
      if (gradePoints !== null && credits !== null) {
        gradePointCredits += gradePoints * credits;
        result.gpaCredits += credits;
        result.countedCourses += 1;
        result.countedCourseIds[id] = true;
      } else if (isInProgressCourse(course)) {
        reason = "in-progress";
        result.ungradedCoursesExcluded += 1;
      } else {
        reason = "ungraded";
        result.ungradedCoursesExcluded += 1;
      }
    }

    if (reason) result.excludedCourseIds[id] = reason;
  });

  result.gpaCredits = Math.round(result.gpaCredits * 100) / 100;
  result.gpa = result.gpaCredits > 0 ? Math.round((gradePointCredits / result.gpaCredits) * 1000) / 1000 : null;
  return result;
}

function getGpaExclusionLabel(reason, course = {}) {
  if (reason === "transfer") return "Transfer — not in GPA";
  if (reason === "retake") return "Retake excluded";
  if (reason === "planned") return "Planned — not in GPA";
  if (reason === "in-progress") return "In progress";
  if (reason === "ungraded" && getGradePoints(course.grade) !== null && (normalizeCredits(course.credits) ?? getCourseCredits(course.course)) === null) return "No GPA credits";
  return reason ? "No final grade" : "";
}

function formatGpaValue(value) {
  return value === null || value === undefined ? "—" : Number(value).toFixed(2);
}

function shouldShowGpaExclusionBadge(reason, course = {}) {
  if (!reason) return false;
  if (reason === "retake" || reason === "ungraded") return true;
  if ((reason === "transfer" && !isTransferCourse(course)) || (reason === "planned" && !isPlannedCourse(course)) || (reason === "in-progress" && !isInProgressCourse(course))) {
    return true;
  }
  return false;
}

function buildSemesterGpaSummary(semester, cumulativeGpaSummary = null, allAttempts = []) {
  const termId = semester?.termId;
  const attempts = (Array.isArray(allAttempts) ? allAttempts : []).filter((attempt) => attempt?.termId === termId);
  const summary = {
    gpa: null,
    gpaCredits: 0,
    countedCourses: 0
  };
  if (!attempts.length) return summary;

  let qualityPoints = 0;
  attempts.forEach((attempt, index) => {
    const id = attempt.__gpaId || getCourseAttemptId(attempt, attempt.__gpaIndex ?? index);
    if (cumulativeGpaSummary?.excludedCourseIds?.[id]) return;
    const gradePoints = getGradePoints(attempt.grade);
    const credits = normalizeCredits(attempt.credits) ?? getCourseCredits(attempt.course);
    if (gradePoints === null || credits === null) return;
    qualityPoints += gradePoints * credits;
    summary.gpaCredits += credits;
    summary.countedCourses += 1;
  });

  summary.gpaCredits = Math.round(summary.gpaCredits * 100) / 100;
  summary.gpa = summary.gpaCredits > 0 ? Math.round((qualityPoints / summary.gpaCredits) * 1000) / 1000 : null;
  return summary;
}

function updateGpaSummaryCard(gpaSummary) {
  const card = document.getElementById("gpa-summary-card");
  if (!card || !gpaSummary) return;
  const setText = (id, value) => {
    const node = document.getElementById(id);
    if (node) node.textContent = value;
  };
  setText("gpa-value", formatGpaValue(gpaSummary.gpa));
  setText("gpa-credits-count", formatCredits(gpaSummary.gpaCredits) || "0");
  setText("gpa-courses-count", String(gpaSummary.countedCourses));
  setText("gpa-transfer-excluded", formatCredits(gpaSummary.transferCreditsExcluded) || "0");
  setText("gpa-retake-excluded", String(gpaSummary.retakeAttemptsExcluded));
  setText("gpa-ungraded-excluded", String(gpaSummary.ungradedCoursesExcluded));
  card.dataset.empty = gpaSummary.gpa === null ? "true" : "false";
}

function normalizeGradeInputValue(value) {
  return normalizePlainText(value).toUpperCase().replace(/\s+/g, "");
}

function isRecognizedGradeValue(value) {
  const normalized = normalizeGrade(normalizeGradeInputValue(value));
  return !normalized || VALID_GRADE_VALUES.has(normalized);
}

function syncStatusWithGrade(row) {
  // Keep the selected status intact. In-progress courses with a valid final
  // letter grade are still counted in GPA by calculateGPA().
  if (row) applyStatusAppearanceToRow(row);
}

function commitGradeInput(row, { showFeedback = false } = {}) {
  const input = row?.querySelector?.(".grade-input");
  if (!input) return { valid: true, grade: "" };
  const rawValue = input.value || "";
  const normalizedGrade = normalizeGrade(normalizeGradeInputValue(rawValue));
  if (!normalizedGrade) {
    input.value = "";
    return { valid: true, grade: "" };
  }
  if (!VALID_GRADE_VALUES.has(normalizedGrade)) {
    input.value = "";
    if (showFeedback) setStatus(`"${normalizePlainText(rawValue)}" is not a valid grade. That grade doesn't exist, so it was cleared.`);
    return { valid: false, grade: "" };
  }
  input.value = normalizedGrade;
  syncStatusWithGrade(row, normalizedGrade);
  return { valid: true, grade: normalizedGrade };
}

function createCourseRecordRow(semester, record = makeEmptyCourseRecord(), { draft = false, gpaExclusionReason = "", gpaExclusionText = "" } = {}) {
  const row = document.createElement("div");
  row.className = "course-record-row";
  if (draft) row.classList.add("draft");
  row.dataset.termId = semester.termId;
  row.dataset.course = normalizeCourseCode(record.course) || "";

  const course = normalizeCourseCode(record.course) || "";
  const grade = normalizeGrade(record.grade);
  const credits = normalizeCredits(record.credits);
  const creditsText = credits !== null ? formatCredits(credits) : "";
  const status = normalizeStatus(record.status) || DEFAULT_COURSE_STATUS;
  row.dataset.status = statusKey(status);
  if (gpaExclusionReason) row.dataset.gpaExcluded = gpaExclusionReason;

  row.innerHTML = `
    <div class="course-record-field course-record-course">
      <div class="course-picker">
        <input class="course-input" type="text" spellcheck="false" autocomplete="off" placeholder="CMPT 225" value="${escapeHtml(course ? formatCourseCode(course) : "")}">
        <div class="course-suggestions"></div>
      </div>
    </div>
    <label class="course-record-field course-record-credits">
      <input class="credits-input" type="number" min="0" max="30" step="0.5" placeholder="3" value="${escapeHtml(creditsText)}" aria-label="Credits">
    </label>
    <label class="course-record-field course-record-grade">
      <input class="grade-input" type="text" role="combobox" aria-expanded="false" aria-controls="grade-options-list" inputmode="text" spellcheck="false" autocomplete="off" autocapitalize="characters" placeholder="A-" value="${escapeHtml(grade)}" aria-label="Grade">
    </label>
    <button class="remove-record" type="button" aria-label="Remove course row">×</button>
  `;

  const courseField = row.querySelector(".course-record-course");
  if (courseField) {
    const statusLine = document.createElement("div");
    statusLine.className = "course-row-badges";

    const statusLabel = document.createElement("label");
    statusLabel.className = "status-inline";
    statusLabel.innerHTML = `<span class="field-label">Status</span><select class="status-input">${createStatusOptions(status)}</select>`;
    statusLine.appendChild(statusLabel);

    if (gpaExclusionReason && shouldShowGpaExclusionBadge(gpaExclusionReason, record)) {
      const badge = document.createElement("span");
      badge.className = "gpa-exclusion-badge";
      badge.dataset.reason = gpaExclusionReason;
      badge.textContent = gpaExclusionText || getGpaExclusionLabel(gpaExclusionReason, record);
      statusLine.appendChild(badge);
    }

    courseField.appendChild(statusLine);
  }

  const gradeInput = row.querySelector(".grade-input");
  if (gradeInput) gradeInput.value = grade;
  const statusInput = row.querySelector(".status-input");
  if (statusInput) statusInput.value = status;
  applyStatusAppearanceToRow(row);
  return row;
}

function refreshSemesterCardMeta(card, semester) {
  const records = getSemesterRecords(semester);
  const creditsKnown = records.filter((record) => normalizeCredits(record.credits) !== null).length;
  const gradesKnown = records.filter((record) => normalizeGrade(record.grade)).length;
  const meta = card.querySelector(".semester-meta");
  if (meta) {
    meta.textContent = `${records.length} course${records.length === 1 ? "" : "s"}${gradesKnown ? ` • ${gradesKnown} grade${gradesKnown === 1 ? "" : "s"}` : ""}${creditsKnown ? ` • ${creditsKnown} credit value${creditsKnown === 1 ? "" : "s"}` : ""}`;
  }
}

function appendCourseRecordRow(card, record = makeEmptyCourseRecord(), options = {}) {
  const termId = card?.dataset?.termId;
  const semester = getSemesterById(termId);
  if (!card || !semester) return null;
  expandedSemesterIds.add(termId);
  card.classList.add("expanded");
  const toggleButton = card.querySelector(".semester-toggle");
  if (toggleButton) {
    updateSemesterToggleButton(toggleButton, true, termId);
  }
  const rows = card.querySelector(".course-record-rows");
  rows?.classList.remove("is-collapsed-preview");
  rows?.style.removeProperty("--collapsed-course-rows-height");
  const collapsedNote = card.querySelector(".semester-collapse-note");
  if (collapsedNote) collapsedNote.hidden = true;
  const empty = card.querySelector(".empty-state");
  if (empty) empty.remove();
  const row = createCourseRecordRow(semester, record, options);
  rows?.appendChild(row);
  row.querySelector(".course-input")?.focus();
  return row;
}

async function saveCourseRecordFromRow(row, message = "Saved.") {
  if (!row) return;
  const semester = getSemesterById(row.dataset.termId);
  if (!semester) return;

  const input = row.querySelector(".course-input");
  const course = normalizeCourseCode(input?.value || "");
  if (!course) {
    if (row.classList.contains("draft")) return;
    setStatus("Type a valid course like CMPT 225.");
    return;
  }

  const previousCourse = normalizeCourseCode(row.dataset.course || "");
  const committedGrade = commitGradeInput(row, { showFeedback: false });
  const creditsInput = row.querySelector(".credits-input");
  let credits = normalizeCredits(creditsInput?.value || "");
  if (credits === null) credits = getCourseCredits(course);
  if (creditsInput && credits !== null && !creditsInput.value) creditsInput.value = formatCredits(credits);

  const record = {
    ...(normalizeCourseRecords(semester.courseRecords || []).find(item => item.course === (previousCourse || course)) || {}),
    course,
    grade: committedGrade.grade,
    credits,
    status: normalizeStatus(row.querySelector(".status-input")?.value || DEFAULT_COURSE_STATUS) || DEFAULT_COURSE_STATUS,
    source: "manual",
    updatedAt: new Date().toISOString()
  };

  const otherCourses = normalizeCourseList(semester.courses || []).filter((item) => item !== course && item !== previousCourse);
  const otherRecords = normalizeCourseRecords(semester.courseRecords || [], settings.takenCourseCreditCatalog || {}).filter((item) => item.course !== course && item.course !== previousCourse);
  semester.courses = normalizeCourseList([...otherCourses, course]);
  semester.courseRecords = normalizeCourseRecords([...otherRecords, record], settings.takenCourseCreditCatalog || {});

  if (credits !== null) {
    settings.takenCourseCreditCatalog = normalizeCourseCreditCatalog({
      ...(settings.takenCourseCreditCatalog || {}),
      [course]: credits
    });
  }

  row.dataset.course = course;
  row.classList.remove("draft");
  await saveSettings(message || `${formatCourseCode(course)} saved.`);
}

function updateSemesterToggleButton(button, isExpanded, termId) {
  if (!button) return;
  const label = termLabel(termId);
  button.setAttribute("aria-expanded", isExpanded ? "true" : "false");
  button.setAttribute("aria-label", isExpanded ? `Collapse ${label}` : `Expand ${label}`);
  button.title = isExpanded
    ? `Collapse ${label} back to the first ${SEMESTER_COLLAPSE_LIMIT} courses.`
    : `Show all courses in ${label}.`;
  const icon = button.querySelector(".semester-toggle-icon");
  if (icon) icon.textContent = isExpanded ? "↑" : "↓";
}

function applyCollapsedSemesterPreviewHeights(root = document) {
  const cards = [];
  if (root.matches?.(".semester-card.collapsible")) cards.push(root);
  cards.push(...Array.from(root.querySelectorAll?.(".semester-card.collapsible") || []));
  cards.forEach((card) => {
    const rows = card.querySelector(".course-record-rows");
    if (!rows) return;
    if (card.classList.contains("expanded")) {
      rows.classList.remove("is-collapsed-preview");
      rows.style.removeProperty("--collapsed-course-rows-height");
      return;
    }
    const rowItems = Array.from(rows.querySelectorAll(".course-record-row"));
    if (rowItems.length <= SEMESTER_COLLAPSE_LIMIT) {
      rows.classList.remove("is-collapsed-preview");
      rows.style.removeProperty("--collapsed-course-rows-height");
      return;
    }
    const lastVisible = rowItems[SEMESTER_COLLAPSE_LIMIT - 1];
    const rowsRect = rows.getBoundingClientRect();
    const lastRect = lastVisible.getBoundingClientRect();
    const previewPeek = 34;
    const height = Math.max(0, Math.ceil(lastRect.bottom - rowsRect.top + previewPeek));
    rows.style.setProperty("--collapsed-course-rows-height", `${height}px`);
    rows.classList.add("is-collapsed-preview");
  });
}

function renderSemesterCard(semester, gpaSummary = null, attemptOffset = 0, semesterGpaSummary = null) {
  const card = document.createElement("article");
  card.className = "semester-card";
  card.dataset.termId = semester.termId;

  const records = getSemesterRecords(semester);
  const creditsKnown = records.filter((record) => normalizeCredits(record.credits) !== null).length;
  const gradesKnown = records.filter((record) => normalizeGrade(record.grade)).length;
  const canCollapse = records.length > SEMESTER_COLLAPSE_LIMIT;
  const isExpanded = expandedSemesterIds.has(semester.termId);
  const hiddenCount = Math.max(0, records.length - SEMESTER_COLLAPSE_LIMIT);
  if (canCollapse) card.classList.add("collapsible");
  if (isExpanded) card.classList.add("expanded");

  const semesterGpa = semesterGpaSummary || { gpa: null, gpaCredits: 0, countedCourses: 0 };

  card.innerHTML = `
    <div class="semester-head">
      <div class="semester-copy">
        <h3 class="semester-title">${escapeHtml(termLabel(semester.termId))}</h3>
        <p class="semester-meta">${escapeHtml(`${records.length} course${records.length === 1 ? "" : "s"}${gradesKnown ? ` • ${gradesKnown} grade${gradesKnown === 1 ? "" : "s"}` : ""}${creditsKnown ? ` • ${creditsKnown} credit value${creditsKnown === 1 ? "" : "s"}` : ""}`)}</p>
        <div class="semester-gpa-inline" data-empty="${semesterGpa.gpa === null ? "true" : "false"}">
          <span class="semester-gpa-label">Term GPA</span>
          <span class="semester-gpa-value">${escapeHtml(formatGpaValue(semesterGpa.gpa))}</span>
          <span class="semester-gpa-meta">${escapeHtml(semesterGpa.countedCourses ? `${semesterGpa.countedCourses} counted • ${formatCredits(semesterGpa.gpaCredits) || "0"} credits` : "No GPA-counted courses")}</span>
        </div>
      </div>
      <div class="semester-actions">
        <button type="button" class="add-record">Add row</button>
        ${records.length ? `<button type="button" class="share-semester ghost" title="Copy ${escapeHtml(termLabel(semester.termId))} grades as a PNG">Copy grades</button>` : ""}
        ${canDeleteSemester(semester.termId) ? `<button type="button" class="delete-semester ghost" title="Delete ${escapeHtml(termLabel(semester.termId))}">Delete semester</button>` : ""}
      </div>
    </div>
    <div class="course-record-table" role="table" aria-label="${escapeHtml(termLabel(semester.termId))} courses">
      <div class="course-record-header" role="row">
        <span>Course</span>
        <span>Credits</span>
        <span>Grade</span>
        <span></span>
      </div>
      <div class="course-record-rows${canCollapse && !isExpanded ? " is-collapsed-preview" : ""}"></div>
      ${canCollapse ? `<button type="button" class="semester-toggle" aria-expanded="${isExpanded ? "true" : "false"}" aria-label="${isExpanded ? `Collapse ${termLabel(semester.termId)}` : `Expand ${termLabel(semester.termId)}`}" title="${isExpanded ? `Collapse ${termLabel(semester.termId)} back to the first ${SEMESTER_COLLAPSE_LIMIT} courses.` : `Show all courses in ${termLabel(semester.termId)}.`}"><span class="semester-toggle-icon" aria-hidden="true">${isExpanded ? "↑" : "↓"}</span></button>` : ""}
    </div>
    ${canCollapse ? `<p class="semester-collapse-note" ${isExpanded ? "hidden" : ""}>${hiddenCount} more course${hiddenCount === 1 ? "" : "s"} below. Use the arrow to expand.</p>` : ""}
  `;

  const rows = card.querySelector(".course-record-rows");
  if (!records.length) {
    const empty = document.createElement("span");
    empty.className = "empty-state";
    empty.textContent = "No courses in this semester yet. Click Add row.";
    rows.appendChild(empty);
  } else {
    records.forEach((record, index) => {
      const attempt = { ...record, termId: semester.termId, __gpaIndex: attemptOffset + index };
      attempt.__gpaId = getCourseAttemptId(attempt, attempt.__gpaIndex);
      const gpaExclusionReason = gpaSummary?.excludedCourseIds?.[attempt.__gpaId] || "";
      const row = createCourseRecordRow(semester, record, {
        gpaExclusionReason,
        gpaExclusionText: getGpaExclusionLabel(gpaExclusionReason, record)
      });
      if (canCollapse && index >= SEMESTER_COLLAPSE_LIMIT) {
        row.classList.add("is-extra");
      }
      rows.appendChild(row);
    });
  }

  return card;
}

function renderWatchlist() {
  const list = document.getElementById("watchlist-courses");
  document.getElementById("watchlist-count").textContent = settings.courseWatchlist.length;
  list.replaceChildren();
  for (const course of settings.courseWatchlist) {
    const item = document.createElement("li");
    const link = document.createElement("a");
    const label = formatCourseCode(course);
    const [subject, number] = label.split(" ");
    link.href = "https://coursys.sfu.ca/browse/#!" + new URLSearchParams({ subject, number });
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.title = `View ${label} in CourSys`;
    link.textContent = label + " ↗";
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "×";
    remove.title = `Remove ${label} from Course Watchlist`;
    remove.setAttribute("aria-label", remove.title);
    remove.addEventListener("click", () => updateWatchlist(course, false));
    item.append(link, remove);
    list.append(item);
  }
}

async function updateWatchlist(course, save) {
  const status = document.getElementById("watchlist-status");
  const input = document.getElementById("watchlist-code");
  const label = formatCourseCode(course);
  if (save && settings.courseWatchlist.includes(course)) {
    status.textContent = `${label} is already on your watchlist.`;
    return;
  }
  try {
    const next = await SFUSettingsStorage.setCourseWatched(course, save);
    settings.courseWatchlist = normalizeCourseList(next.courseWatchlist);
    renderWatchlist();
    if (save && normalizeCourseCode(input.value) === course) input.value = "";
    status.textContent = save ? `${label} saved.` : `${label} removed from your watchlist.`;
    input.focus({ preventScroll: true });
  } catch {
    status.textContent = "Could not update the watchlist. Try again.";
  }
}

function setupWatchlist() {
  const input = document.getElementById("watchlist-code");
  const status = document.getElementById("watchlist-status");
  input.addEventListener("input", () => {
    status.textContent = "";
    document.getElementById("watchlist-options").replaceChildren(
      ...searchCourses(input.value).map(item => new Option(item.label, item.label))
    );
  });
  document.getElementById("watchlist-form").addEventListener("submit", event => {
    event.preventDefault();
    const value = input.value.trim();
    if (!/^[a-z]{2,5}[\s._-]*\d{3}[a-z]?$/i.test(value)) {
      status.textContent = "Enter one course code, for example MATH 154.";
      input.focus();
      return;
    }
    updateWatchlist(normalizeCourseCode(value), true);
  });
}

function render() {
  renderWatchlist();
  populateStartControls();
  updateAutomaticYearIndicator();
  ensureSemesterRange();

  const list = document.getElementById("semester-list");
  if (!list) return;
  const allAttempts = getAllCourseAttempts();
  const gpaSummary = calculateGPA(allAttempts);
  updateGpaSummaryCard(gpaSummary);

  try { localStorage.setItem(semesterCountKey, String(semesters.length)); } catch {}
  list.innerHTML = "";
  let attemptOffset = 0;
  semesters.forEach((semester) => {
    const semesterGpaSummary = buildSemesterGpaSummary(semester, gpaSummary, allAttempts);
    list.appendChild(renderSemesterCard(semester, gpaSummary, attemptOffset, semesterGpaSummary));
    attemptOffset += getSemesterRecords(semester).length;
  });
  requestAnimationFrame(() => applyCollapsedSemesterPreviewHeights(list));

  const creditSummary = calculateEarnedCreditSummary(semesters, settings.takenCourseCreditCatalog || {});
  const totalCount = document.getElementById("total-count");
  if (totalCount) {
    totalCount.textContent = formatCredits(creditSummary.earnedCredits) || "0";
    totalCount.title = `${creditSummary.completedCourses} completed course${creditSummary.completedCourses === 1 ? "" : "s"}: ${formatCredits(creditSummary.takenCredits) || "0"} taken credits and ${formatCredits(creditSummary.transferCredits) || "0"} transfer credits.`;
  }

  const creditCount = document.getElementById("credit-count");
  if (creditCount) {
    creditCount.textContent = String(creditSummary.completedCourses);
    creditCount.title = `${creditSummary.completedCourses} unique completed course${creditSummary.completedCourses === 1 ? "" : "s"} count toward year standing.`;
  }
}

function setupStorageSync() {
  if (!chrome?.storage?.onChanged) return;
  SFUSettingsStorage.watch(nextSettings => {
    const next = normalizeSettings(nextSettings);
    // Preserve any unfinished semester rows when another tab toggles a bookmark.
    const { courseWatchlist: previousList, ...previous } = settings;
    const { courseWatchlist, ...rest } = next;
    if (JSON.stringify(previous) === JSON.stringify(rest)) {
      if (JSON.stringify(previousList) !== JSON.stringify(courseWatchlist)) {
        settings.courseWatchlist = courseWatchlist;
        renderWatchlist();
      }
      return;
    }
    settings = next;
    applyTheme();
    semesters = normalizeSemesters(settings.takenCourseSemesters);
    ensureSemesterRange();
    render();
  });
}

function setupListeners() {
  setupStorageSync();

  let previewResizeTimer = null;
  window.addEventListener("resize", () => {
    window.clearTimeout(previewResizeTimer);
    previewResizeTimer = window.setTimeout(() => applyCollapsedSemesterPreviewHeights(document), 120);
  });

  document.getElementById("open-course-history")?.addEventListener("click", requestCourseHistoryOpen);
  document.getElementById("start-term")?.addEventListener("change", () => changeStartTerm().catch(() => setStatus("Could not update starting semester.")));
  document.getElementById("start-year")?.addEventListener("change", () => changeStartTerm().catch(() => setStatus("Could not update starting semester.")));
  document.getElementById("add-next-term")?.addEventListener("click", () => addNextSemester().catch(() => setStatus("Could not add semester.")));
  document.getElementById("clear-all")?.addEventListener("click", () => clearAll().catch(() => setStatus("Could not clear courses.")));
  document.getElementById("close-page")?.addEventListener("click", () => window.close());

  document.getElementById("semester-list")?.addEventListener("input", (event) => {
    const gradeInput = event.target.closest?.(".grade-input");
    if (gradeInput) {
      const start = typeof gradeInput.selectionStart === "number" ? gradeInput.selectionStart : null;
      const end = typeof gradeInput.selectionEnd === "number" ? gradeInput.selectionEnd : null;
      const normalizedGradeText = normalizeGradeInputValue(gradeInput.value || "");
      if (gradeInput.value !== normalizedGradeText) {
        gradeInput.value = normalizedGradeText;
        if (start !== null && end !== null && typeof gradeInput.setSelectionRange === "function") {
          gradeInput.setSelectionRange(start, end);
        }
      }
      return;
    }

    const input = event.target.closest?.(".course-input");
    if (!input) return;
    const row = input.closest(".course-record-row");
    const course = normalizeCourseCode(input.value || "");
    const previousCourse = normalizeCourseCode(row?.dataset?.course || "");
    if (course) fillCreditsForRow(row, course, { replaceExisting: !!previousCourse && previousCourse !== course });
    renderSuggestions(input);
  });

  document.getElementById("semester-list")?.addEventListener("focusin", (event) => {
    const input = event.target.closest?.(".course-input");
    if (input) renderSuggestions(input);
  });

  document.getElementById("semester-list")?.addEventListener("change", (event) => {
    const field = event.target.closest?.(".course-input, .credits-input, .grade-input, .status-input");
    if (!field) return;
    const row = field.closest(".course-record-row");
    if (field.classList.contains("course-input")) {
      const course = normalizeCourseCode(field.value || "");
      const previousCourse = normalizeCourseCode(row?.dataset?.course || "");
      if (course) fillCreditsForRow(row, course, { replaceExisting: !!previousCourse && previousCourse !== course });
    }
    const gradeCommit = field.classList.contains("grade-input") ? commitGradeInput(row, { showFeedback: true }) : null;
    if (field.classList.contains("status-input")) applyStatusAppearanceToRow(row);
    const saveMessage = gradeCommit && !gradeCommit.valid ? "That grade doesn't exist. It was cleared." : "Course row saved.";
    saveCourseRecordFromRow(row, saveMessage).catch(() => setStatus("Could not save row."));
  });

  document.addEventListener("click", (event) => {
    if (!event.target.closest?.(".course-picker")) closeSuggestions();
  });

  document.getElementById("semester-list")?.addEventListener("click", (event) => {
    const shareButton = event.target.closest?.(".share-semester");
    if (shareButton) {
      const semester = getSemesterById(shareButton.closest(".semester-card")?.dataset.termId);
      if (!semester || !globalThis.SFUShareSnapshot) return;
      const allAttempts = getAllCourseAttempts();
      const cumulative = calculateGPA(allAttempts);
      const summary = buildSemesterGpaSummary(semester, cumulative, allAttempts);
      const records = allAttempts.filter(record => record.termId === semester.termId).map(record => {
        const reason = cumulative.excludedCourseIds[record.__gpaId];
        return { ...record, shareNote: reason ? getGpaExclusionLabel(reason, record) : "" };
      });
      try {
        SFUShareSnapshot.copy(SFUShareSnapshot.gradesModel(termLabel(semester.termId), records, summary), shareButton);
      } catch (error) { SFUShareSnapshot.showError(error); }
      return;
    }
    const suggestion = event.target.closest?.(".suggestion[data-course]");
    if (suggestion) {
      selectSuggestion(suggestion);
      return;
    }

    const toggleButton = event.target.closest?.(".semester-toggle");
    if (toggleButton) {
      const card = toggleButton.closest(".semester-card");
      const termId = card?.dataset?.termId;
      if (!termId) return;
      const rows = card.querySelector(".course-record-rows");
      const expanding = !expandedSemesterIds.has(termId);
      if (expanding) {
        expandedSemesterIds.add(termId);
        card.classList.add("expanded");
        rows?.classList.remove("is-collapsed-preview");
        rows?.style.removeProperty("--collapsed-course-rows-height");
        updateSemesterToggleButton(toggleButton, true, termId);
        const note = card.querySelector(".semester-collapse-note");
        if (note) note.hidden = true;
        setStatus(`${termLabel(termId)} expanded.`);
      } else {
        expandedSemesterIds.delete(termId);
        card.classList.remove("expanded");
        updateSemesterToggleButton(toggleButton, false, termId);
        const note = card.querySelector(".semester-collapse-note");
        if (note) note.hidden = false;
        applyCollapsedSemesterPreviewHeights(card);
        setStatus(`${termLabel(termId)} collapsed to the first ${SEMESTER_COLLAPSE_LIMIT} courses.`);
      }
      return;
    }

    const deleteSemesterButton = event.target.closest?.(".delete-semester");
    if (deleteSemesterButton) {
      const card = deleteSemesterButton.closest(".semester-card");
      deleteAddedSemester(card?.dataset?.termId).catch(() => setStatus("Could not delete semester."));
      return;
    }

    const addButton = event.target.closest?.(".add-record");
    if (addButton) {
      const card = addButton.closest(".semester-card");
      appendCourseRecordRow(card, makeEmptyCourseRecord(), { draft: true });
      return;
    }

    const removeButton = event.target.closest?.(".remove-record");
    if (removeButton) {
      const row = removeButton.closest(".course-record-row");
      const card = removeButton.closest(".semester-card");
      const course = normalizeCourseCode(row?.dataset.course || row?.querySelector(".course-input")?.value || "");
      if (!course) {
        row?.remove();
        const semester = getSemesterById(card?.dataset.termId);
        if (semester) refreshSemesterCardMeta(card, semester);
        return;
      }
      removeCourseFromSemester(card?.dataset.termId, course).catch(() => setStatus("Could not remove course."));
    }
  });

  document.getElementById("semester-list")?.addEventListener("keydown", (event) => {
    if (event.defaultPrevented) return;
    const row = event.target.closest?.(".course-record-row");
    if (!row) return;
    const isCourseInput = !!event.target.closest?.(".course-input");
    const buttons = getSuggestionButtons();

    if (isCourseInput && buttons.length && event.key === "ArrowDown") {
      event.preventDefault();
      setActiveSuggestion(activeSuggestionIndex + 1);
      return;
    }
    if (isCourseInput && buttons.length && event.key === "ArrowUp") {
      event.preventDefault();
      setActiveSuggestion(activeSuggestionIndex <= 0 ? buttons.length - 1 : activeSuggestionIndex - 1);
      return;
    }
    if (isCourseInput && buttons.length && (event.key === "Tab" || event.key === "Enter") && activeSuggestionIndex >= 0) {
      event.preventDefault();
      selectSuggestion(buttons[activeSuggestionIndex]);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const course = normalizeCourseCode(row.querySelector(".course-input")?.value || "");
      const previousCourse = normalizeCourseCode(row?.dataset?.course || "");
      if (course) fillCreditsForRow(row, course, { replaceExisting: !!previousCourse && previousCourse !== course });
      const gradeCommit = event.target.closest?.(".grade-input") ? commitGradeInput(row, { showFeedback: true }) : null;
      const saveMessage = gradeCommit && !gradeCommit.valid ? "That grade doesn't exist. It was cleared." : "Course row saved.";
      saveCourseRecordFromRow(row, saveMessage).catch(() => setStatus("Could not save row."));
    }
    if (event.key === "Escape") closeSuggestions();
  });
}

async function init() {
  setupGradePicker();
  setupListeners();
  let count = 2;
  try {
    const previous = Number(localStorage.getItem(semesterCountKey));
    if (Number.isInteger(previous) && previous > 0 && previous <= 250) count = previous;
  } catch {}
  showSemesterLoading(count, "Loading semesters…");
  await loadSettings();
  setupWatchlist();
  render();
  setStatus("Ready. Changes save automatically.");
}

init().catch(() => {
  document.querySelectorAll(".sfu-skeleton-value").forEach(value => value.replaceWith("—"));
  document.querySelector(".sfu-semester-loading")?.remove();
  setStatus("Could not load course planner.");
});
