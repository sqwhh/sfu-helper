"use strict";

const STORAGE_PREFIX = "course-rmp-helper-v2:";
const LOG_KEY = STORAGE_PREFIX + "action-log";
const SETTINGS_KEY = STORAGE_PREFIX + "settings";
const SUBJECT_PREFERENCES_KEY = STORAGE_PREFIX + "subject-preferences";
const DEFAULT_SETTINGS = {
  helperEnabled: true,
  rmpCourSysEnabled: true,
  rmpCalendarEnabled: true,
  rmpOutlinesEnabled: true,
  rmpGoSfuEnabled: true,
  rmpMyScheduleEnabled: true,
  displayMode: "rating",
  ratingScope: "overall",
  scorePillsEnabled: true,
  courSysScoreSortEnabled: true,
  courSysScoreSortScope: "overall",
  courseHoverEnabled: true,
  courseRankScope: "overall",
  courseRankHideUnrated: false,
  courseProfessorHighlightEnabled: true,
  courseProfessorHighlightLimit: 1,
  courseWarningEnabled: true,
  courSysSubjectSearchEnabled: true,
  takenCoursesHideEnabled: true,
  takenCourses: [],
  takenCoursesStartTerm: "",
  takenCourseSemesters: [],
  takenCourseCreditCatalog: {},
  theme: "auto",
  sfuDarkModeEnabled: false,
  cacheHours: 24,
  maxGraphqlPages: 25,
  graphqlPageSize: 20
};

let settings = { ...DEFAULT_SETTINGS };
const MAX_IMPORT_FILE_BYTES = 12 * 1024 * 1024;
let mediaQuery = null;
let statusTimer = null;

const BOOLEAN_CONTROLS = new Set([
  "helperEnabled",
  "rmpCourSysEnabled",
  "rmpCalendarEnabled",
  "rmpOutlinesEnabled",
  "rmpGoSfuEnabled",
  "rmpMyScheduleEnabled",
  "scorePillsEnabled",
  "courSysScoreSortEnabled",
  "courseHoverEnabled",
  "courseRankHideUnrated",
  "courseProfessorHighlightEnabled",
  "courseWarningEnabled",
  "courSysSubjectSearchEnabled",
  "takenCoursesHideEnabled",
  "sfuDarkModeEnabled"
]);

const SITE_CONTROLS = [
  "rmpCourSysEnabled",
  "rmpCalendarEnabled",
  "rmpOutlinesEnabled",
  "rmpGoSfuEnabled",
  "rmpMyScheduleEnabled"
];

const SITE_LABELS = {
  rmpCourSysEnabled: "CourSys",
  rmpCalendarEnabled: "Calendar",
  rmpOutlinesEnabled: "Outlines",
  rmpGoSfuEnabled: "goSFU Cart",
  rmpMyScheduleEnabled: "mySchedule"
};

let activeSiteControl = null;
let activeSiteLabel = "";
let activeExtensionPage = "";
let activeCourseManagerPage = false;

function normalizeBoolean(value, fallback) {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (["true", "on", "1", "yes"].includes(normalized)) return true;
    if (["false", "off", "0", "no"].includes(normalized)) return false;
  }
  return fallback;
}

function getCourseCodeInputForList(value) {
  if (value && typeof value === "object") {
    return value.course || value.code || value.courseCode || value.id || value.name || "";
  }
  return value;
}

function normalizeCourseCodeForList(value) {
  const match = String(getCourseCodeInputForList(value) || "").match(/\b([A-Z]{2,5})[\s._-]*([0-9]{3}[A-Z]?)(?![0-9])\b/i);
  if (!match) return null;
  return `${match[1]}${match[2]}`.toUpperCase();
}

function formatCourseCodeForList(value) {
  const normalized = normalizeCourseCodeForList(value);
  if (!normalized) return String(value || "").trim().toUpperCase();
  const match = normalized.match(/^([A-Z]{2,5})([0-9]{3}[A-Z]?)$/);
  return match ? `${match[1]} ${match[2]}` : normalized;
}

function extractCourseCodesForList(text) {
  const found = [];
  const pattern = /\b([A-Z]{2,5})[\s._-]*([0-9]{3}[A-Z]?)(?![0-9])\b/gi;
  let match;
  while ((match = pattern.exec(String(text || "")))) {
    const normalized = normalizeCourseCodeForList(`${match[1]}${match[2]}`);
    if (normalized && !found.includes(normalized)) found.push(normalized);
  }
  return found;
}

function normalizeCourseList(value) {
  const raw = Array.isArray(value) ? value : extractCourseCodesForList(value);
  const normalized = [];
  raw.forEach((item) => {
    const course = normalizeCourseCodeForList(item);
    if (course && !normalized.includes(course)) normalized.push(course);
  });
  return normalized.sort((a, b) => formatCourseCodeForList(a).localeCompare(formatCourseCodeForList(b)));
}

function normalizeCreditsForList(value) {
  if (value === null || value === undefined || value === "") return null;
  const text = String(value).replace(/,/g, ".").replace(/[^0-9.]/g, "");
  if (!text) return null;
  const credits = Number(text);
  if (!Number.isFinite(credits) || credits <= 0) return null;
  return Math.round(credits * 100) / 100;
}

function normalizeCourseCreditCatalog(value = {}) {
  const catalog = {};
  if (!value || typeof value !== "object") return catalog;
  Object.entries(value).forEach(([rawCourse, rawCredits]) => {
    const course = normalizeCourseCodeForList(rawCourse);
    const credits = normalizeCreditsForList(rawCredits);
    if (course && credits !== null) catalog[course] = credits;
  });
  return catalog;
}

function normalizeTakenCourseSemesters(value, catalog = {}) {
  const raw = Array.isArray(value) ? value : [];
  const used = new Set();
  const semesters = [];

  raw.forEach((item, index) => {
    if (!item || typeof item !== "object") return;
    const termId = String(item.termId || item.id || item.term || `custom-${index + 1}`).trim().toLowerCase();
    if (!termId || used.has(termId)) return;

    const courseRecords = Array.isArray(item.courseRecords)
      ? item.courseRecords.map((record) => ({
          ...(record && typeof record === "object" ? record : {}),
          course: normalizeCourseCodeForList(record),
          grade: String(record?.grade || "").trim().toUpperCase(),
          credits: normalizeCreditsForList(record?.credits ?? catalog[normalizeCourseCodeForList(record)]),
          status: String(record?.status || "").trim(),
          source: String(record?.source || "").trim(),
          updatedAt: String(record?.updatedAt || "").trim()
        })).filter((record) => record.course)
      : [];
    const courses = normalizeCourseList([
      ...(Array.isArray(item.courses) ? item.courses : extractCourseCodesForList(item.courses || "")),
      ...courseRecords.map((record) => record.course)
    ]);
    const label = String(item.label || termId).trim();
    semesters.push({ termId, label, courses, courseRecords });
    used.add(termId);
  });

  return semesters;
}

function normalizeSettings(value = {}) {
  const merged = { ...DEFAULT_SETTINGS, ...value };
  delete merged.courseDiggersEnabled; // Legacy control removed in v3.4.8; CourseDiggers now lives only inside Course R.
  delete merged.courseHoverLimit; // v3.7.1+: Course R always shows up to five ranked professors.
  ["coursePlannerProgramUrl","coursePlannerProgramSavedAt","coursePlannerMinorUrl","coursePlannerMinorSavedAt","coursePlannerSecondMajorUrl","coursePlannerSecondMajorSavedAt","coursePlannerAdditionalProgramUrl","coursePlannerAdditionalProgramType","coursePlannerAdditionalProgramSavedAt","coursePlannerAdditionalPrograms","smartPlannerSavedPlans"].forEach((key) => delete merged[key]);

  if (!["rating", "button", "off"].includes(merged.displayMode)) merged.displayMode = DEFAULT_SETTINGS.displayMode;
  if (!["overall", "course"].includes(merged.ratingScope)) merged.ratingScope = DEFAULT_SETTINGS.ratingScope;
  if (!["overall", "course"].includes(merged.courseRankScope)) merged.courseRankScope = DEFAULT_SETTINGS.courseRankScope;
  merged.courseProfessorHighlightLimit = 1;
  // Legacy alias: CourSys professor sort uses the same source as Ratings source.
  merged.courSysScoreSortScope = merged.ratingScope;
  if (!["auto", "light", "dark"].includes(merged.theme)) merged.theme = DEFAULT_SETTINGS.theme;

  merged.helperEnabled = normalizeBoolean(merged.helperEnabled, DEFAULT_SETTINGS.helperEnabled);
  merged.rmpCourSysEnabled = normalizeBoolean(merged.rmpCourSysEnabled, DEFAULT_SETTINGS.rmpCourSysEnabled);
  merged.rmpCalendarEnabled = normalizeBoolean(merged.rmpCalendarEnabled, DEFAULT_SETTINGS.rmpCalendarEnabled);
  merged.rmpOutlinesEnabled = normalizeBoolean(merged.rmpOutlinesEnabled, DEFAULT_SETTINGS.rmpOutlinesEnabled);
  merged.rmpGoSfuEnabled = normalizeBoolean(merged.rmpGoSfuEnabled, DEFAULT_SETTINGS.rmpGoSfuEnabled);
  merged.rmpMyScheduleEnabled = normalizeBoolean(merged.rmpMyScheduleEnabled, DEFAULT_SETTINGS.rmpMyScheduleEnabled);
  merged.scorePillsEnabled = normalizeBoolean(merged.scorePillsEnabled, DEFAULT_SETTINGS.scorePillsEnabled);
  merged.courSysScoreSortEnabled = normalizeBoolean(merged.courSysScoreSortEnabled, DEFAULT_SETTINGS.courSysScoreSortEnabled);
  merged.courseHoverEnabled = normalizeBoolean(merged.courseHoverEnabled, DEFAULT_SETTINGS.courseHoverEnabled);
  merged.courseRankHideUnrated = normalizeBoolean(merged.courseRankHideUnrated, DEFAULT_SETTINGS.courseRankHideUnrated);
  merged.courseProfessorHighlightEnabled = normalizeBoolean(merged.courseProfessorHighlightEnabled, DEFAULT_SETTINGS.courseProfessorHighlightEnabled);
  merged.courseProfessorHighlightLimit = 1;
  merged.courseWarningEnabled = normalizeBoolean(merged.courseWarningEnabled, DEFAULT_SETTINGS.courseWarningEnabled);
  merged.courSysSubjectSearchEnabled = normalizeBoolean(merged.courSysSubjectSearchEnabled, DEFAULT_SETTINGS.courSysSubjectSearchEnabled);
  merged.takenCoursesHideEnabled = normalizeBoolean(merged.takenCoursesHideEnabled, DEFAULT_SETTINGS.takenCoursesHideEnabled);
  merged.sfuDarkModeEnabled = normalizeBoolean(merged.sfuDarkModeEnabled, DEFAULT_SETTINGS.sfuDarkModeEnabled);
  merged.takenCourseCreditCatalog = normalizeCourseCreditCatalog(merged.takenCourseCreditCatalog || merged.courseCreditCatalog || {});
  merged.takenCourseSemesters = normalizeTakenCourseSemesters(merged.takenCourseSemesters, merged.takenCourseCreditCatalog);
  merged.takenCoursesStartTerm = String(merged.takenCoursesStartTerm || DEFAULT_SETTINGS.takenCoursesStartTerm).trim().toLowerCase();
  merged.takenCourses = normalizeCourseList([
    ...normalizeCourseList(merged.takenCourses),
    ...merged.takenCourseSemesters.flatMap((semester) => [
      ...(semester.courses || []),
      ...(semester.courseRecords || []).map((record) => record.course)
    ])
  ]);
  merged.cacheHours = Number(merged.cacheHours) > 0 ? Number(merged.cacheHours) : DEFAULT_SETTINGS.cacheHours;
  merged.maxGraphqlPages = Number(merged.maxGraphqlPages) > 0 ? Number(merged.maxGraphqlPages) : DEFAULT_SETTINGS.maxGraphqlPages;
  merged.graphqlPageSize = Number(merged.graphqlPageSize) > 0 ? Number(merged.graphqlPageSize) : DEFAULT_SETTINGS.graphqlPageSize;

  return merged;
}

async function loadSettings() {
  const result = await chrome.storage.local.get(SETTINGS_KEY);
  settings = normalizeSettings(result[SETTINGS_KEY] || {});
  return settings;
}

async function saveSettings() {
  await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
}

async function appendPopupLog(action, details = {}, level = "info") {
  try {
    await chrome.runtime.sendMessage({
      type: "SFU_RMP_APPEND_LOG",
      entry: {
        at: Date.now(),
        level,
        source: "settings",
        component: "settings",
        page: "settings",
        path: "settings.html",
        action,
        details
      }
    });
  } catch {
    // Logging must not block popup actions.
  }
}

function redactUrl(value) {
  try {
    const url = new URL(String(value || ""));
    const sensitive = /token|key|pass|password|auth|session|sid|jwt|secret|code/i;
    for (const key of Array.from(url.searchParams.keys())) {
      if (sensitive.test(key)) url.searchParams.set(key, "[redacted]");
    }
    return url.href;
  } catch {
    return String(value || "").slice(0, 700);
  }
}

function sanitizeForReport(value, depth = 0) {
  if (value === undefined || value === null) return value;
  if (depth > 4) return String(value).slice(0, 500);
  if (["number", "boolean", "string"].includes(typeof value)) {
    return typeof value === "string" && new RegExp("^https?://", "i").test(value) ? redactUrl(value) : value;
  }
  if (Array.isArray(value)) {
    const limit = depth <= 1 ? 5000 : 800;
    return value.slice(0, limit).map((item) => sanitizeForReport(item, depth + 1));
  }
  if (typeof value === "object") {
    const output = {};
    for (const [key, child] of Object.entries(value)) {
      if (/password|token|secret|authorization|cookie|jwt/i.test(key)) {
        output[key] = "[redacted]";
      } else {
        output[key] = sanitizeForReport(child, depth + 1);
      }
    }
    return output;
  }
  return String(value).slice(0, 500);
}

async function getStoredLogs() {
  try {
    const response = await chrome.runtime.sendMessage({ type: "SFU_RMP_GET_LOGS" });
    if (response && response.ok && Array.isArray(response.entries)) return response.entries;
  } catch {
    // Fall back to direct storage read below.
  }
  const stored = await chrome.storage.local.get(LOG_KEY);
  return Array.isArray(stored[LOG_KEY]) ? stored[LOG_KEY] : [];
}

async function getStorageDebugStats() {
  const allValues = await chrome.storage.local.get(null);
  const keys = Object.keys(allValues);
  let approxBytes = 0;
  keys.forEach((key) => {
    try {
      approxBytes += key.length + JSON.stringify(allValues[key]).length;
    } catch {
      approxBytes += key.length;
    }
  });
  return {
    totalKeys: keys.length,
    helperKeys: keys.filter((key) => key.startsWith(STORAGE_PREFIX)).length,
    approxBytes,
    hasSettings: Object.prototype.hasOwnProperty.call(allValues, SETTINGS_KEY),
    logEntries: Array.isArray(allValues[LOG_KEY]) ? allValues[LOG_KEY].length : 0
  };
}

async function getActiveTabDebugContext() {
  const tab = await getActiveTab();
  const base = tab ? {
    idAvailable: Boolean(tab.id),
    url: tab.url ? redactUrl(tab.url) : "",
    title: tab.title ? String(tab.title).slice(0, 180) : ""
  } : { idAvailable: false };

  const response = await sendToActiveTab({ type: "SFU_RMP_GET_DEBUG_CONTEXT" });
  return {
    tab: base,
    content: response && response.ok ? response.context : null,
    contentReachable: Boolean(response && response.ok)
  };
}

function buildDebugAnalysis(logs, activeContext) {
  const entries = Array.isArray(logs) ? logs : [];
  const byAction = entries.reduce((acc, entry) => {
    const key = entry?.action || entry?.event || "unknown";
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});
  const rmpEvents = entries.filter((entry) => /rmp|ratemyprofessors/i.test(`${entry?.action || ""} ${entry?.component || ""} ${entry?.page || ""} ${entry?.path || ""}`));
  const graphqlEvents = entries.filter((entry) => entry?.details?.graphqlRequest || entry?.action === "rmp.graphql.response");
  const rmpFetches = entries.filter((entry) => entry?.action === "network.fetch" && /ratemyprofessors\.com/i.test(entry?.details?.host || entry?.page || ""));
  const missing = entries.filter((entry) => entry?.action === "rmp.matchMissing");
  const matched = entries.filter((entry) => entry?.action === "rmp.match");
  const warnings = entries.filter((entry) => entry?.level === "warn" || entry?.level === "error");
  const graphqlErrorEvents = graphqlEvents.filter((entry) => {
    const errors = entry?.details?.graphqlResponse?.errors || entry?.details?.summary?.errors || [];
    return Array.isArray(errors) && errors.length;
  });
  return {
    note: "Use this section first. It summarizes why RMP did or did not load.",
    totalLogs: entries.length,
    actionCounts: byAction,
    rmp: {
      events: rmpEvents.length,
      matched: matched.length,
      matchMissing: missing.length,
      networkFetches: rmpFetches.length,
      graphqlEvents: graphqlEvents.length,
      graphqlErrorEvents: graphqlErrorEvents.length,
      recentMissing: missing.slice(-20).map((entry) => entry.details),
      recentMatches: matched.slice(-20).map((entry) => entry.details),
      recentGraphqlErrors: graphqlErrorEvents.slice(-20).map((entry) => ({
        at: entry.timestamp,
        operation: entry.details?.graphqlRequest?.operation || entry.details?.operation || "",
        variables: entry.details?.graphqlRequest?.variables || entry.details?.variables || {},
        errors: entry.details?.graphqlResponse?.errors || entry.details?.summary?.errors || []
      })),
      recentRmpFetches: rmpFetches.slice(-25).map((entry) => ({
        at: entry.timestamp,
        path: entry.path,
        status: entry.details?.status,
        ok: entry.details?.ok,
        durationMs: entry.details?.durationMs,
        query: entry.details?.query,
        graphqlRequest: entry.details?.graphqlRequest,
        graphqlResponse: entry.details?.graphqlResponse,
        rmpHtml: entry.details?.rmpHtml
      }))
    },
    activePageRenderedRmp: activeContext?.content?.rmpRendered || [],
    warnings: warnings.slice(-30).map((entry) => ({
      at: entry.timestamp,
      action: entry.action || entry.event,
      component: entry.component,
      details: entry.details
    }))
  };
}

async function downloadDebugReport() {
  const startedAt = Date.now();
  setCacheStatus("Preparing debug report…");

  await appendPopupLog("debugReport.requested", { format: "json", source: "popup" });
  const [logs, storageStats, activeContext] = await Promise.all([
    getStoredLogs(),
    getStorageDebugStats().catch((error) => ({ error: String(error && error.message ? error.message : error) })),
    getActiveTabDebugContext().catch((error) => ({ error: String(error && error.message ? error.message : error), contentReachable: false }))
  ]);

  const manifest = chrome.runtime.getManifest ? chrome.runtime.getManifest() : {};
  const sortedLogs = logs
    .filter((entry) => entry && Number(entry.at))
    .sort((a, b) => Number(a.at) - Number(b.at));

  const report = sanitizeForReport({
    schemaVersion: "sfu-helper-debug-report/v1",
    generatedAt: new Date().toISOString(),
    generatedBy: "SFU Helper settings",
    purpose: "Attach this JSON file to a bug report. It contains structured extension events, environment info, sanitized settings, and page debug state.",
    privacy: {
      note: "Obvious tokens/password/session-like query parameters are redacted. Review the file before sending if the page URL or course filters are sensitive."
    },
    extension: {
      name: manifest.name || "SFU Helper",
      version: manifest.version || "unknown",
      manifestVersion: manifest.manifest_version || null
    },
    browser: {
      userAgent: navigator.userAgent,
      language: navigator.language,
      platform: navigator.platform,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "",
      online: navigator.onLine
    },
    settingsPage: {
      settings: normalizeSettings(settings),
      theme: getEffectiveTheme(),
      reportBuildDurationMs: Date.now() - startedAt
    },
    activePage: activeContext,
    storage: storageStats,
    logSummary: {
      count: sortedLogs.length,
      firstAt: sortedLogs[0]?.timestamp || (sortedLogs[0] ? new Date(Number(sortedLogs[0].at)).toISOString() : null),
      lastAt: sortedLogs.at(-1)?.timestamp || (sortedLogs.at(-1) ? new Date(Number(sortedLogs.at(-1).at)).toISOString() : null),
      errors: sortedLogs.filter((entry) => entry.level === "error" || /error|exception|quota|failed/i.test(entry.event || entry.action || "")).length,
      warnings: sortedLogs.filter((entry) => entry.level === "warn").length
    },
    debugAnalysis: buildDebugAnalysis(sortedLogs, activeContext),
    logs: sortedLogs
  });

  const text = JSON.stringify(report, null, 2);
  const blob = new Blob([text], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const nowIso = new Date().toISOString().replace(/[:.]/g, "-");
  const a = document.createElement("a");
  a.href = url;
  a.download = `sfu-helper-debug-report-${manifest.version || "unknown"}-${nowIso}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  await appendPopupLog("debugReport.downloaded", { entries: sortedLogs.length, bytes: text.length, durationMs: Date.now() - startedAt });
  setCacheStatus(`Debug report downloaded: ${sortedLogs.length} event${sortedLogs.length === 1 ? "" : "s"}.`);
}

async function resetActionLog() {
  if (!window.confirm("Reset the stored debug log? This cannot be undone.")) {
    setCacheStatus("Log reset cancelled.");
    return;
  }
  await chrome.storage.local.remove(LOG_KEY);
  try {
    await chrome.runtime.sendMessage({ type: "SFU_RMP_RESET_LOG" });
  } catch {
    // Ignore if service worker is not ready.
  }
  setCacheStatus("Log reset.");
}

function getEffectiveTheme() {
  if (settings.theme === "light" || settings.theme === "dark") return settings.theme;
  return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function applyTheme() {
  const effectiveTheme = getEffectiveTheme();
  document.documentElement.dataset.theme = effectiveTheme;
  document.body.dataset.theme = effectiveTheme;
  document.getElementById("app").dataset.theme = effectiveTheme;
}

function getExtensionPageFromUrl(urlText = "") {
  const rawUrl = String(urlText || "");
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== "chrome-extension:") return "";
    if (/(^|\/)taken-courses\.html$/i.test(url.pathname)) return "Course Planner";
    if (/(^|\/)settings\.html$/i.test(url.pathname)) return "Settings";
    return "SFU Helper";
  } catch {
    return "";
  }
}

function isCourseManagerUrl(urlText = "") {
  return getExtensionPageFromUrl(urlText) === "Course Planner";
}

function inferSiteControlFromUrl(urlText = "", titleText = "") {
  const rawUrl = String(urlText || "");
  const rawTitle = String(titleText || "");
  const combined = `${rawUrl} ${rawTitle}`.toLowerCase();

  // Title fallback matters on Chrome builds where tab.url is hidden without a fresh activeTab grant.
  if (/myschedule/.test(combined)) return "rmpMyScheduleEnabled";
  if (/course\s+outlines?/.test(combined) || /\/outlines\.html/i.test(rawUrl)) return "rmpOutlinesEnabled";
  if (/my\s+course\s+history|course\s+history/.test(combined)) return "rmpGoSfuEnabled";
  if (/enrollment\s+course\s+cart|course\s+cart/.test(combined) || /ssr_ssenrl_cart/i.test(rawUrl)) return "rmpGoSfuEnabled";
  if (/spring\s+calendar|summer\s+calendar|fall\s+calendar|\/students\/calendar\//i.test(combined)) return "rmpCalendarEnabled";

  try {
    const url = new URL(rawUrl);
    const host = url.hostname.toLowerCase();
    const path = url.pathname.toLowerCase();

    if (host === "coursys.sfu.ca") return "rmpCourSysEnabled";
    if (host === "myschedule.erp.sfu.ca") return "rmpMyScheduleEnabled";
    if (host === "sims.erp.sfu.ca" || host === "go.sfu.ca") return "rmpGoSfuEnabled";
    if (host === "www.sfu.ca" && path.startsWith("/outlines.html")) return "rmpOutlinesEnabled";
    if (host === "www.sfu.ca" && path.startsWith("/students/calendar/")) return "rmpCalendarEnabled";
  } catch {
    // Ignore unsupported or extension URLs.
  }
  return null;
}

function inferSiteLabelFromUrl(urlText = "", titleText = "", control = null) {
  const combined = `${String(urlText || "")} ${String(titleText || "")}`.toLowerCase();
  if (control === "rmpGoSfuEnabled") {
    if (/my\s+course\s+history|course\s+history/.test(combined)) return "goSFU · My Course History";
    if (/course\s+cart|ssr_ssenrl_cart|enrollment\s+course\s+cart/.test(combined)) return "goSFU · Course Cart";
    return "goSFU";
  }
  if (control === "rmpCalendarEnabled") return "SFU Calendar";
  if (control === "rmpOutlinesEnabled") return "Course Outlines";
  return SITE_LABELS[control] || "";
}

function pluralize(count, one, many = `${one}s`) {
  return `${count} ${count === 1 ? one : many}`;
}

function getKnownCourseCredits() {
  const catalog = normalizeCourseCreditCatalog(settings.takenCourseCreditCatalog || {});
  const courses = normalizeCourseList(settings.takenCourses);
  return courses.reduce((total, course) => {
    const credits = normalizeCreditsForList(catalog[course]);
    return credits === null ? total : total + credits;
  }, 0);
}

function getRatingSummaryText() {
  const displayLabel = {
    rating: "Rating badges",
    button: "Buttons only",
    off: "Hidden"
  }[settings.displayMode] || "Rating badges";
  const scopeLabel = settings.ratingScope === "course" ? "course source" : "overall source";
  return `${displayLabel}, ${scopeLabel}`;
}

function renderOverviewSummary() {
  const enabledPages = SITE_CONTROLS.filter((control) => Boolean(settings[control])).length;
  const helperSummary = document.getElementById("summary-helper");
  const sitesSummary = document.getElementById("summary-sites");
  const ratingSummary = document.getElementById("summary-rating");
  const themeSummary = document.getElementById("summary-theme");

  if (helperSummary) helperSummary.textContent = settings.helperEnabled ? "On" : "Off";
  if (sitesSummary) sitesSummary.textContent = `${enabledPages}/${SITE_CONTROLS.length} enabled`;
  if (ratingSummary) ratingSummary.textContent = getRatingSummaryText();
  if (themeSummary) themeSummary.textContent = settings.theme === "auto" ? `Auto (${getEffectiveTheme()})` : settings.theme.charAt(0).toUpperCase() + settings.theme.slice(1);
}

function renderSiteCards() {
  document.querySelectorAll(".site-card[data-site-control]").forEach((card) => {
    const control = card.dataset.siteControl;
    const isCurrent = control === activeSiteControl;
    const isEnabled = Boolean(settings[control]);
    card.classList.toggle("current-site", isCurrent);
    card.dataset.pageDisabled = isEnabled ? "false" : "true";
    card.setAttribute("aria-current", isCurrent ? "page" : "false");
    card.setAttribute("aria-label", `${SITE_LABELS[control] || "Supported page"}${isCurrent ? ", current page" : ""}, ${isEnabled ? "enabled" : "disabled"}`);
  });

  const allOnButton = document.getElementById("enable-all-sites");
  const allOffButton = document.getElementById("disable-all-sites");
  if (allOnButton) allOnButton.disabled = SITE_CONTROLS.every((control) => Boolean(settings[control]));
  if (allOffButton) allOffButton.disabled = SITE_CONTROLS.every((control) => !settings[control]);

  const currentPill = document.getElementById("current-site-pill");
  const activeCopy = document.getElementById("active-page-copy");
  if (currentPill) {
    if (activeSiteControl) {
      currentPill.hidden = false;
      const currentLabel = activeSiteLabel || SITE_LABELS[activeSiteControl] || "SFU page";
      currentPill.textContent = `Current: ${currentLabel}`;
      currentPill.title = `${currentLabel} is the active tab.`;
    } else {
      currentPill.hidden = true;
      currentPill.textContent = "Current page";
      currentPill.removeAttribute("title");
    }
  }
  if (activeCopy) {
    activeCopy.textContent = activeExtensionPage
      ? `${activeExtensionPage} is open in the active tab.`
      : activeSiteControl
        ? `${activeSiteLabel || SITE_LABELS[activeSiteControl] || "This SFU page"} is detected. Use the highlighted site switch below to control it.`
        : "Open an SFU page to see which site switch controls it.";
  }

  renderOverviewSummary();
}
function renderTakenCourses() {
  const courses = normalizeCourseList(settings.takenCourses);
  const manageButton = document.getElementById("manage-taken-courses");
  if (manageButton) {
    manageButton.classList.toggle("current-manager", activeCourseManagerPage);
    manageButton.setAttribute("aria-current", activeCourseManagerPage ? "page" : "false");
    manageButton.title = activeCourseManagerPage ? "Course planner is open in the current tab." : "Open the semester course planner.";
  }
  const count = document.getElementById("taken-course-count");
  if (count) {
    count.textContent = courses.length ? `${courses.length} saved` : "0 saved";
    count.title = courses.length ? courses.map(formatCourseCodeForList).join(", ") : "No saved courses yet.";
  }

  const creditSummary = document.getElementById("taken-course-credit-summary");
  if (creditSummary) {
    const credits = getKnownCourseCredits();
    creditSummary.textContent = credits > 0 ? `${credits.toFixed(credits % 1 ? 1 : 0)} credits tracked` : "Credits tracked when available";
    creditSummary.title = "Uses saved Course Planner credit data when available.";
  }

  renderOverviewSummary();

  const chips = document.getElementById("taken-course-chips");
  if (!chips) return;
  chips.innerHTML = "";

  if (!courses.length) {
    const empty = document.createElement("span");
    empty.className = "taken-course-empty";
    empty.textContent = "No courses saved yet.";
    chips.appendChild(empty);
    return;
  }

  courses.forEach((course) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "taken-course-chip";
    chip.dataset.course = course;
    chip.title = `Remove ${formatCourseCodeForList(course)}`;
    chip.textContent = `${formatCourseCodeForList(course)} ×`;
    chips.appendChild(chip);
  });
}

function openTakenCoursesDialog() {
  try {
    chrome.tabs.create({ url: chrome.runtime.getURL("taken-courses.html") });
  } catch {
    setCacheStatus("Could not open course planner.");
  }
}

function closeTakenCoursesDialog() {
  const dialog = document.getElementById("taken-courses-dialog");
  if (dialog) dialog.hidden = true;
}

async function saveTakenCourses(nextCourses, successMessage = "Taken courses updated.") {
  settings = normalizeSettings({
    ...settings,
    takenCourses: nextCourses,
    takenCoursesHideEnabled: nextCourses.length ? true : settings.takenCoursesHideEnabled
  });
  renderControls();
  setCacheStatus("Courses updating…");

  await saveSettings();
  await appendPopupLog("settings.takenCoursesUpdate", {
    count: settings.takenCourses.length,
    hidden: settings.takenCoursesHideEnabled
  });

  let response = await sendToActiveTab({ type: "SFU_RMP_SETTINGS_UPDATED", settings });
  if (!response) {
    await new Promise((resolve) => window.setTimeout(resolve, 120));
    response = await sendToActiveTab({ type: "SFU_RMP_SETTINGS_UPDATED", settings });
  }
  markCurrentSiteFromContentResponse(response);
  setStatus(response && response.status ? response.status : "Taken courses saved.");
  setCacheStatus(successMessage);
}

async function addTakenCoursesFromInput() {
  const input = document.getElementById("taken-course-input");
  const incoming = extractCourseCodesForList(input?.value || "");
  if (!incoming.length) {
    setCacheStatus("Type course codes like CMPT 225 first.");
    return;
  }
  const merged = normalizeCourseList([...(settings.takenCourses || []), ...incoming]);
  if (input) input.value = "";
  await saveTakenCourses(merged, `Saved ${merged.length} course${merged.length === 1 ? "" : "s"}.`);
}

async function removeTakenCourse(course) {
  const normalized = normalizeCourseCodeForList(course);
  if (!normalized) return;
  const next = normalizeCourseList(settings.takenCourses).filter((item) => item !== normalized);
  await saveTakenCourses(next, `${formatCourseCodeForList(normalized)} removed.`);
}

function markCurrentSiteFromTab(tab) {
  activeExtensionPage = getExtensionPageFromUrl(tab?.url || "");
  activeCourseManagerPage = activeExtensionPage === "Course Planner";
  activeSiteControl = activeExtensionPage ? null : inferSiteControlFromUrl(tab?.url || "", tab?.title || "");
  activeSiteLabel = activeSiteControl ? inferSiteLabelFromUrl(tab?.url || "", tab?.title || "", activeSiteControl) : "";
  renderSiteCards();
  renderTakenCourses();
}

function markCurrentSiteFromContentResponse(response) {
  const siteKey = response?.siteInfo?.key;
  if (siteKey && SITE_CONTROLS.includes(siteKey)) {
    const responseLabel = String(response?.siteInfo?.label || SITE_LABELS[siteKey] || "SFU page");
    const keepMoreSpecificTabLabel = activeSiteControl === siteKey && /^goSFU · /i.test(activeSiteLabel) && responseLabel === "goSFU";
    activeSiteControl = siteKey;
    if (!keepMoreSpecificTabLabel) activeSiteLabel = responseLabel;
    activeExtensionPage = "";
    activeCourseManagerPage = false;
    renderSiteCards();
    return true;
  }
  return false;
}

function getControlValue(control) {
  if (BOOLEAN_CONTROLS.has(control)) return settings[control] ? "on" : "off";
  return settings[control];
}

function renderControls() {
  document.querySelectorAll(".segment").forEach((segment) => {
    const control = segment.dataset.control;
    const currentValue = String(getControlValue(control));
    segment.querySelectorAll("button").forEach((button) => {
      const isActive = button.dataset.value === currentValue;
      button.classList.toggle("active", isActive);
      button.setAttribute("aria-pressed", isActive ? "true" : "false");
    });
  });

  const hideUnrated = document.getElementById("course-rank-hide-unrated");
  if (hideUnrated) hideUnrated.checked = settings.courseRankHideUnrated;

  const app = document.getElementById("app");
  if (app) app.dataset.helperEnabled = settings.helperEnabled ? "true" : "false";
  applyTheme();
  renderOverviewSummary();
  renderSiteCards();
  renderTakenCourses();
}

async function getActiveTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0] || null;
}

async function sendToTab(tab, message) {
  if (!tab || !tab.id) return null;
  try {
    return await chrome.tabs.sendMessage(tab.id, message);
  } catch {
    return null;
  }
}

async function sendToActiveTab(message) {
  const tab = await getActiveTab();
  return sendToTab(tab, message);
}

function setStatus(text) {
  document.getElementById("status").textContent = text;
}

function setCacheStatus(text) {
  document.getElementById("cache-status").textContent = text;
}

async function refreshPageStatus() {
  const tab = await getActiveTab();
  markCurrentSiteFromTab(tab);
  const response = await sendToTab(tab, { type: "SFU_RMP_GET_STATUS" });
  markCurrentSiteFromContentResponse(response);

  // Popup/chrome.storage is the source of truth for settings.
  // The page content script can be stale, so never overwrite popup settings
  // with settings returned from SFU_RMP_GET_STATUS.
  const currentLabel = activeSiteControl ? `${SITE_LABELS[activeSiteControl]} detected. ` : "";
  setStatus(response && response.status ? response.status : `${currentLabel}Open a supported SFU page for page controls.`);
}

async function updateSetting(control, value) {
  if (BOOLEAN_CONTROLS.has(control)) settings[control] = value === "on";
  if (control === "displayMode") settings.displayMode = value;
  if (control === "ratingScope") {
    settings.ratingScope = value;
    settings.courSysScoreSortScope = value;
  }
  if (control === "courseRankScope") settings.courseRankScope = value;
  if (control === "courSysScoreSortScope") {
    settings.ratingScope = value;
    settings.courSysScoreSortScope = value;
  }
  if (control === "theme") settings.theme = value;

  settings = normalizeSettings(settings);
  renderControls();
  setCacheStatus(control === "theme" ? "Theme updated." : "Settings updating…");

  await saveSettings();
  await appendPopupLog("settings.update", { control, value, settings: normalizeSettings(settings) });

  let response = await sendToActiveTab({ type: "SFU_RMP_SETTINGS_UPDATED", settings });
  if (!response) {
    await new Promise((resolve) => window.setTimeout(resolve, 120));
    response = await sendToActiveTab({ type: "SFU_RMP_SETTINGS_UPDATED", settings });
  }
  markCurrentSiteFromContentResponse(response);
  setStatus(response && response.status ? response.status : "Settings saved.");
  setCacheStatus(control === "theme" ? "Theme updated." : "Settings updated.");
}

async function updateMultipleSettings(nextValues, successMessage = "Settings updated.") {
  settings = normalizeSettings({ ...settings, ...nextValues });
  renderControls();
  setCacheStatus("Settings updating…");

  await saveSettings();
  await appendPopupLog("settings.bulkUpdate", { controls: nextValues, settings: normalizeSettings(settings) });

  let response = await sendToActiveTab({ type: "SFU_RMP_SETTINGS_UPDATED", settings });
  if (!response) {
    await new Promise((resolve) => window.setTimeout(resolve, 120));
    response = await sendToActiveTab({ type: "SFU_RMP_SETTINGS_UPDATED", settings });
  }
  markCurrentSiteFromContentResponse(response);
  setStatus(response && response.status ? response.status : "Settings saved.");
  setCacheStatus(successMessage);
}

async function saveSettingsAndNotify(action, details = {}, successMessage = "Settings updated.") {
  settings = normalizeSettings(settings);
  renderControls();
  setCacheStatus("Settings updating…");

  await saveSettings();
  await appendPopupLog(action, { ...details, settings: normalizeSettings(settings) });

  let response = await sendToActiveTab({ type: "SFU_RMP_SETTINGS_UPDATED", settings });
  if (!response) {
    await new Promise((resolve) => window.setTimeout(resolve, 120));
    response = await sendToActiveTab({ type: "SFU_RMP_SETTINGS_UPDATED", settings });
  }
  markCurrentSiteFromContentResponse(response);
  setStatus(response && response.status ? response.status : "Settings saved.");
  setCacheStatus(successMessage);
}

function getManifestVersion() {
  try {
    return chrome.runtime.getManifest?.().version || "unknown";
  } catch {
    return "unknown";
  }
}

function buildExportFilename(prefix) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  return `${prefix}-${getManifestVersion()}-${timestamp}.json`;
}

function downloadJson(filename, payload) {
  const text = JSON.stringify(payload, null, 2);
  const blob = new Blob([text], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return text.length;
}

function getCourseManagerData(source = settings) {
  const normalized = normalizeSettings(source);
  return {
    takenCourses: normalized.takenCourses,
    takenCoursesStartTerm: normalized.takenCoursesStartTerm,
    takenCourseSemesters: normalized.takenCourseSemesters,
    takenCourseCreditCatalog: normalized.takenCourseCreditCatalog,
    takenCourseDetails: normalized.takenCourseDetails || {}
  };
}

async function exportSettings() {
  const subjectPreferences=await chrome.storage.local.get(SUBJECT_PREFERENCES_KEY);
  const payload = {
    schemaVersion: "sfu-helper-settings-export/v1",
    exportedAt: new Date().toISOString(),
    extensionVersion: getManifestVersion(),
    settings: normalizeSettings(settings),
    subjectPreferences: subjectPreferences[SUBJECT_PREFERENCES_KEY] || {pinnedSubjects:[]}
  };
  const bytes = downloadJson(buildExportFilename("sfu-helper-settings"), payload);
  await appendPopupLog("settings.export", { bytes });
  setCacheStatus("Settings exported.");
}

async function exportCourseManagerData() {
  const exportButton = document.getElementById("export-course-data");
  if (exportButton) exportButton.disabled = true;
  try {
    const keys = ["course-rmp-helper-v2:course-details", "course-rmp-helper-v2:academic-requirements", "course-rmp-helper-v2:program-progress-preferences", "course-rmp-helper-v2:wqb-course-data"];
    const extras = await chrome.storage.local.get(keys);
    const source = { ...settings, takenCourseDetails: { ...(window.SFUCalendarProgramCatalog?.courses || {}), ...(window.SFUWqbCatalog?.courses || {}), ...(extras[keys[0]] || {}), ...(settings.takenCourseDetails || {}) } };
    const enriched = await window.SFUCourseData.enrich(source, (done,total) => setCacheStatus(`Collecting course information ${done}/${total}…`));
    await chrome.storage.local.set({ [keys[0]]: enriched.settings.takenCourseDetails });
    const courseData = getCourseManagerData(enriched.settings);
    courseData.courseAttempts = enriched.records;
    if(window.SFUWqb){
      const hydrated=await window.SFUWqb.hydrate(enriched.settings,extras[keys[3]] || {},(done,total)=>setCacheStatus(`Collecting WQB designations ${done}/${total}…`));
      courseData.courseAttempts=hydrated.records;
      courseData.wqbCourseData=hydrated.cache;
      courseData.wqbPolicy={source:window.SFUWqb.RULES,minimumGrade:'C-',note:'Designations belong to the course actually taken, not to equivalent courses. W transfer credit requires an approved designation. Upper-division W must be taken at SFU within the major. A course can fill only one breadth category.'};
      courseData.takenCourseSemesters=courseData.takenCourseSemesters.map(s=>({...s,courseRecords:(s.courseRecords || []).map(r=>({...r,wqbDetails:hydrated.cache[window.SFUWqb.key({...r,termId:s.termId,termLabel:s.label})] || window.SFUWqb.facts({...r,termId:s.termId,termLabel:s.label},hydrated.cache)}))}));
      await chrome.storage.local.set({[keys[3]]:hydrated.cache});
    }
    courseData.academicRequirements = extras[keys[1]] || null;
    const attemptKeys = new Set(enriched.records.map(record => `${record.termId}|${record.course}`));
    courseData.unmappedReportAttempts = (courseData.academicRequirements?.courses || []).filter(record => !attemptKeys.has(`${record.termId}|${record.course}`));
    courseData.programProgressPreferences = extras[keys[2]] || {};
    const payload = {
      schemaVersion: "sfu-helper-course-manager-export/v2",
      exportedAt: new Date().toISOString(), extensionVersion: getManifestVersion(),
      courseManager: courseData,
      catalogCoverage: { calendar: "2026/fall", missingCatalogDetails: enriched.missingCatalogDetails, wqb:window.SFUWqb?{api:'https://www.sfu.ca/bin/wcm/course-outlines',catalogCourseCount:Object.keys(window.SFUWqbCatalog?.courses || {}).length,subjectCount:window.SFUWqbCatalog?.subjects?.length || 0,unverifiedAttempts:courseData.courseAttempts.filter(r=>!r.wqbDetails?.verified).map(r=>({course:r.course,termId:r.termId,source:r.wqbDetails?.source}))}:null, note: "Every saved attempt is retained with its recorded fields. Retired/unavailable courses keep imported information; missing facts are not guessed. Current calendar descriptions and offerings can differ from the term originally taken." }
    };
    const bytes = downloadJson(buildExportFilename("sfu-helper-course-manager"), payload);
    await appendPopupLog("courseManager.export", { bytes, courses: courseData.takenCourses.length });
    setCacheStatus(`Exported all course attempts and available course information${enriched.missingCatalogDetails.length ? ` · ${enriched.missingCatalogDetails.length} courses lack current catalog descriptions` : ""}.`);
  } finally { if (exportButton) exportButton.disabled = false; }
}

function readJsonFile(file) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error("No file selected."));
      return;
    }
    if (Number(file.size || 0) > MAX_IMPORT_FILE_BYTES) {
      reject(new Error("That JSON file is too large. Please import a file under 12 MB."));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        resolve(JSON.parse(String(reader.result || "{}")));
      } catch (error) {
        reject(new Error("That file is not valid JSON."));
      }
    };
    reader.onerror = () => reject(new Error("Could not read that file."));
    reader.readAsText(file);
  });
}

function extractSettingsPayload(payload) {
  if (payload && typeof payload === "object" && payload.settings && typeof payload.settings === "object") return payload.settings;
  if (payload && typeof payload === "object" && payload.schemaVersion && payload.courseManager) return null;
  return payload && typeof payload === "object" ? payload : null;
}

function extractCourseManagerPayload(payload) {
  if (payload && typeof payload === "object" && payload.courseManager && typeof payload.courseManager === "object") return payload.courseManager;
  if (payload && typeof payload === "object" && (payload.takenCourses || payload.takenCourseSemesters || payload.takenCourseCreditCatalog)) return payload;
  if (payload && typeof payload === "object" && payload.settings && typeof payload.settings === "object") return payload.settings;
  return null;
}

async function importSettingsFromFile(file) {
  if (!file) return;
  const payload = await readJsonFile(file);
  const imported = extractSettingsPayload(payload);
  if (!imported) throw new Error("This looks like a Course Planner export. Use Import courses instead.");
  if (!window.confirm("Import settings from this file? This replaces SFU Helper preferences, including Course Planner data if the file contains it.")) {
    setCacheStatus("Settings import cancelled.");
    return;
  }
  settings = normalizeSettings({ ...settings, ...imported });
  if(Array.isArray(payload.subjectPreferences?.pinnedSubjects))await chrome.storage.local.set({[SUBJECT_PREFERENCES_KEY]:{pinnedSubjects:[...new Set(payload.subjectPreferences.pinnedSubjects.map(s=>String(s).trim().toUpperCase()).filter(s=>/^[A-Z]{2,6}$/.test(s)))]}});
  await saveSettingsAndNotify("settings.import", { source: "file" }, "Settings imported.");
}

async function importCourseManagerDataFromFile(file) {
  if (!file) return;
  if (/\.html?$/i.test(file.name)) {
    if (file.size > MAX_IMPORT_FILE_BYTES) throw new Error("Choose a file smaller than 12 MB.");
    const snapshot = window.SFUAcademicRequirements.parseHtml(await file.text());
    await window.SFUAcademicRequirements.save(snapshot);
    await loadSettings(); renderControls();
    setCacheStatus(`Imported ${snapshot.courses.length} course attempts and the official requirements report. Reload the calendar page to update highlights.`);
    return;
  }
  const payload = await readJsonFile(file);
  const imported = extractCourseManagerPayload(payload);
  if (!imported) throw new Error("No Course Planner data found in that file.");
  if (!window.confirm("Replace current Course Planner data with this file? Other SFU Helper preferences will be preserved.")) {
    setCacheStatus("Course Planner import cancelled.");
    return;
  }
  const courseData = getCourseManagerData({ ...getCourseManagerData(settings), ...imported });
  settings = normalizeSettings({ ...settings, ...courseData });
  const extras = {};
  if (imported.academicRequirements?.requirements) extras["course-rmp-helper-v2:academic-requirements"] = imported.academicRequirements;
  if (imported.programProgressPreferences) extras["course-rmp-helper-v2:program-progress-preferences"] = imported.programProgressPreferences;
  if (imported.wqbCourseData) extras["course-rmp-helper-v2:wqb-course-data"] = imported.wqbCourseData;
  if (Object.keys(extras).length) await chrome.storage.local.set(extras);
  await saveSettingsAndNotify("courseManager.import", { courses: settings.takenCourses.length }, "Course Planner data imported.");
}

async function resetPreferencesToDefaults() {
  if (!window.confirm("Reset SFU Helper preferences to defaults? Course Planner data will be preserved.")) {
    setCacheStatus("Reset cancelled.");
    return;
  }
  const courseData = getCourseManagerData(settings);
  settings = normalizeSettings({ ...DEFAULT_SETTINGS, ...courseData });
  await chrome.storage.local.remove(SUBJECT_PREFERENCES_KEY);
  await saveSettingsAndNotify("settings.resetPreferences", { preservedCourseCount: courseData.takenCourses.length }, "Preferences reset. Course Planner data preserved.");
}

function filterSettings(query) {
  const normalizedQuery = String(query || "").trim().toLowerCase();
  const sections = Array.from(document.querySelectorAll("[data-settings-section]"));
  let visibleSections = 0;

  sections.forEach((section) => {
    const items = Array.from(section.querySelectorAll("[data-setting-item]"));
    let sectionMatches = !normalizedQuery || `${section.textContent} ${section.dataset.searchText || ""}`.toLowerCase().includes(normalizedQuery);
    let visibleItems = 0;

    items.forEach((item) => {
      const text = `${item.textContent || ""} ${item.dataset.searchText || ""}`.toLowerCase();
      const match = !normalizedQuery || text.includes(normalizedQuery);
      item.dataset.filterHidden = match ? "false" : "true";
      if (match) visibleItems += 1;
    });

    if (items.length) sectionMatches = visibleItems > 0 || sectionMatches;
    section.dataset.filterHidden = sectionMatches ? "false" : "true";
    if (sectionMatches) visibleSections += 1;
  });

  const empty = document.getElementById("search-empty");
  if (empty) empty.hidden = !normalizedQuery || visibleSections > 0;
}

async function setAllSiteControls(enabled) {
  const nextValues = Object.fromEntries(SITE_CONTROLS.map((control) => [control, enabled]));
  await updateMultipleSettings(nextValues, enabled ? "All supported pages enabled." : "All supported pages disabled.");
}

async function clearRmpCache() {
  if (!window.confirm("Clear cached RMP and CourseDiggers lookup data? Saved settings and Course Planner data will stay untouched.")) {
    setCacheStatus("Cache clear cancelled.");
    return;
  }
  const allValues = await chrome.storage.local.get(null);
  const preserved = new Set(['settings','action-log','subject-preferences','academic-requirements','program-progress-preferences','wqb-course-data','course-details','course-card-layout'].map(name=>STORAGE_PREFIX+name));
  const keysToDelete = Object.keys(allValues).filter(key=>key.startsWith(STORAGE_PREFIX)&&!preserved.has(key));
  if (keysToDelete.length) await chrome.storage.local.remove(keysToDelete);

  try {
    await chrome.runtime.sendMessage({ type: "SFU_RMP_CLEAR_BACKGROUND_MEMORY_CACHE" });
  } catch {
    // Ignore if service worker is not ready.
  }

  await appendPopupLog("cache.clear", { removed: keysToDelete.length, scope: "extension+content" });
  const response = await sendToActiveTab({ type: "SFU_RMP_CLEAR_CONTENT_MEMORY_CACHE" });
  setStatus(response && response.status ? response.status : "Cache cleared.");
  setCacheStatus(`Cache cleared${keysToDelete.length ? `: ${keysToDelete.length} item(s).` : "."}`);
}

function setupListeners() {
  document.querySelectorAll(".segment button").forEach((button) => {
    button.addEventListener("click", () => {
      if (button.disabled) return;
      const segment = button.closest(".segment");
      const control = segment.dataset.control;
      segment.querySelectorAll("button").forEach((item) => item.classList.toggle("active", item === button));
      updateSetting(control, button.dataset.value).catch(() => {
        setCacheStatus("Could not save setting. Try reopening the popup.");
        renderControls();
      });
    });
  });

  const hideUnrated = document.getElementById("course-rank-hide-unrated");
  hideUnrated?.addEventListener("change", () => {
    updateSetting("courseRankHideUnrated", hideUnrated.checked ? "on" : "off").catch(() => {
      setCacheStatus("Could not save setting.");
      renderControls();
    });
  });

  const settingsSearch = document.getElementById("settings-search");
  if (settingsSearch) settingsSearch.addEventListener("input", () => filterSettings(settingsSearch.value));

  const exportSettingsButton = document.getElementById("export-settings");
  const importSettingsButton = document.getElementById("import-settings");
  const importSettingsInput = document.getElementById("import-settings-input");
  const exportCourseDataButton = document.getElementById("export-course-data");
  const importCourseDataButton = document.getElementById("import-course-data");
  const importCourseDataInput = document.getElementById("import-course-data-input");
  const resetDefaultsButton = document.getElementById("reset-settings-defaults");

  if (exportSettingsButton) exportSettingsButton.addEventListener("click", () => exportSettings().catch((error) => setCacheStatus(error.message || "Could not export settings.")));
  if (importSettingsButton && importSettingsInput) importSettingsButton.addEventListener("click", () => importSettingsInput.click());
  if (importSettingsInput) importSettingsInput.addEventListener("change", () => {
    const file = importSettingsInput.files && importSettingsInput.files[0];
    importSettingsFromFile(file).catch((error) => setCacheStatus(error.message || "Could not import settings.")).finally(() => { importSettingsInput.value = ""; });
  });
  if (exportCourseDataButton) exportCourseDataButton.addEventListener("click", () => exportCourseManagerData().catch((error) => setCacheStatus(error.message || "Could not export courses.")));
  if (importCourseDataButton && importCourseDataInput) importCourseDataButton.addEventListener("click", () => importCourseDataInput.click());
  if (importCourseDataInput) importCourseDataInput.addEventListener("change", () => {
    const file = importCourseDataInput.files && importCourseDataInput.files[0];
    importCourseManagerDataFromFile(file).catch((error) => setCacheStatus(error.message || "Could not import courses.")).finally(() => { importCourseDataInput.value = ""; });
  });
  if (resetDefaultsButton) resetDefaultsButton.addEventListener("click", () => resetPreferencesToDefaults().catch((error) => setCacheStatus(error.message || "Could not reset preferences.")));

  const clearCacheButton = document.getElementById("clear-cache");
  const downloadLogButton = document.getElementById("download-log");
  const resetLogButton = document.getElementById("reset-log");
  if (clearCacheButton) clearCacheButton.addEventListener("click", clearRmpCache);
  if (downloadLogButton) downloadLogButton.addEventListener("click", downloadDebugReport);
  if (resetLogButton) resetLogButton.addEventListener("click", resetActionLog);

  const enableAllSites = document.getElementById("enable-all-sites");
  const disableAllSites = document.getElementById("disable-all-sites");
  if (enableAllSites) {
    enableAllSites.addEventListener("click", () => setAllSiteControls(true).catch(() => {
      setCacheStatus("Could not update site controls.");
      renderControls();
    }));
  }
  if (disableAllSites) {
    disableAllSites.addEventListener("click", () => setAllSiteControls(false).catch(() => {
      setCacheStatus("Could not update site controls.");
      renderControls();
    }));
  }
  const manageTakenCourses = document.getElementById("manage-taken-courses");
  const manageTakenCoursesInline = document.getElementById("manage-taken-courses-inline");
  const closeTakenCourses = document.getElementById("close-taken-courses");
  const doneTakenCourses = document.getElementById("done-taken-courses");
  const addTakenCourses = document.getElementById("add-taken-courses");
  const clearTakenCourses = document.getElementById("clear-taken-courses");
  const takenCourseInput = document.getElementById("taken-course-input");
  const takenCourseChips = document.getElementById("taken-course-chips");
  const takenCoursesDialog = document.getElementById("taken-courses-dialog");

  if (manageTakenCourses) manageTakenCourses.addEventListener("click", openTakenCoursesDialog);
  if (manageTakenCoursesInline) manageTakenCoursesInline.addEventListener("click", openTakenCoursesDialog);
  if (closeTakenCourses) closeTakenCourses.addEventListener("click", closeTakenCoursesDialog);
  if (doneTakenCourses) doneTakenCourses.addEventListener("click", closeTakenCoursesDialog);
  if (addTakenCourses) addTakenCourses.addEventListener("click", () => addTakenCoursesFromInput().catch(() => setCacheStatus("Could not save courses.")));
  if (clearTakenCourses) clearTakenCourses.addEventListener("click", () => saveTakenCourses([], "Taken courses cleared.").catch(() => setCacheStatus("Could not clear courses.")));
  if (takenCourseInput) {
    takenCourseInput.addEventListener("keydown", (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        addTakenCoursesFromInput().catch(() => setCacheStatus("Could not save courses."));
      }
    });
  }
  if (takenCourseChips) {
    takenCourseChips.addEventListener("click", (event) => {
      const chip = event.target.closest(".taken-course-chip[data-course]");
      if (!chip) return;
      removeTakenCourse(chip.dataset.course).catch(() => setCacheStatus("Could not remove course."));
    });
  }
  if (takenCoursesDialog) {
    takenCoursesDialog.addEventListener("click", (event) => {
      if (event.target === takenCoursesDialog) closeTakenCoursesDialog();
    });
  }

  if (window.matchMedia) {
    mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => {
      if (settings.theme === "auto") applyTheme();
    };

    if (typeof mediaQuery.addEventListener === "function") mediaQuery.addEventListener("change", update);
    else if (typeof mediaQuery.addListener === "function") mediaQuery.addListener(update);
  }
}

function setupStorageSync() {
  if (!chrome?.storage?.onChanged) return;
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local") return;
    const change = changes[SETTINGS_KEY];
    if (!change || !change.newValue) return;
    settings = normalizeSettings(change.newValue);
    renderControls();
  });
}

function setupSettingsSectionNavigation() {
  const links = Array.from(document.querySelectorAll(".settings-nav a[href^=\"#\"]"));
  const sections = links.map((link) => document.querySelector(link.getAttribute("href"))).filter(Boolean);
  if (!links.length || !sections.length || typeof IntersectionObserver !== "function") return;

  const setCurrent = (sectionId) => {
    links.forEach((link) => {
      const current = link.getAttribute("href") === `#${sectionId}`;
      if (current) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    });
  };

  const observer = new IntersectionObserver((entries) => {
    const visible = entries
      .filter((entry) => entry.isIntersecting)
      .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
    if (visible?.target?.id) setCurrent(visible.target.id);
  }, { rootMargin: "-18% 0px -68% 0px", threshold: [0.01, 0.2, 0.5] });

  sections.forEach((section) => observer.observe(section));
  setCurrent(sections[0].id);
}

async function init() {
  setupSettingsSectionNavigation();
  setupListeners();
  setupStorageSync();
  await loadSettings();
  renderControls();

  // Push the saved extension settings to any already-open supported SFU page once.
  // This prevents stale content-script localStorage from fighting the popup UI.
  await sendToActiveTab({ type: "SFU_RMP_SETTINGS_UPDATED", settings });
  await refreshPageStatus();
  statusTimer = window.setInterval(() => {
    if (document.visibilityState !== "hidden") refreshPageStatus();
  }, 5000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "hidden") refreshPageStatus();
  });
}

function setupPopupErrorLogging() {
  window.addEventListener("error", (event) => {
    appendPopupLog("runtime.error", {
      message: event.message || "error",
      filename: event.filename || "",
      line: event.lineno || 0,
      column: event.colno || 0,
      stack: event.error && event.error.stack ? String(event.error.stack).slice(0, 2500) : ""
    }, "error");
  });
  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason;
    appendPopupLog("runtime.unhandledRejection", {
      message: reason && reason.message ? reason.message : String(reason || ""),
      stack: reason && reason.stack ? String(reason.stack).slice(0, 2500) : ""
    }, "error");
  });
}

window.addEventListener("unload", () => {
  if (statusTimer) window.clearInterval(statusTimer);
});

setupPopupErrorLogging();
init().then(() => appendPopupLog("settings.opened", { settings: normalizeSettings(settings) })).catch((error) => {
  document.querySelectorAll(".sfu-skeleton-value").forEach(value => value.replaceWith("Unavailable"));
  appendPopupLog("settings.initFailed", { message: error && error.message ? error.message : String(error), stack: error && error.stack ? error.stack : "" }, "error");
});
