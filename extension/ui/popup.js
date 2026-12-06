"use strict";

const STORAGE_PREFIX = "course-rmp-helper-v2:";
const SETTINGS_KEY = STORAGE_PREFIX + "settings";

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

let settings = { ...DEFAULT_SETTINGS };
let activeSiteControl = null;
let activeSiteLabel = "";
let activeExtensionPage = "";
let activeTabLabel = "";
let activeTabHost = "";
let activeCourseManagerPage = false;
let mediaQuery = null;

function normalizeBoolean(value, fallback) {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (["true", "on", "1", "yes"].includes(normalized)) return true;
    if (["false", "off", "0", "no"].includes(normalized)) return false;
  }
  return fallback;
}

function getCourseCodeInput(value) {
  if (value && typeof value === "object") return value.course || value.code || value.courseCode || value.id || value.name || "";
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
  if (!value || typeof value !== "object") return catalog;
  Object.entries(value).forEach(([rawCourse, rawCredits]) => {
    const course = normalizeCourseCode(rawCourse);
    const credits = normalizeCredits(rawCredits);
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
          course: normalizeCourseCode(record),
          grade: String(record?.grade || "").trim().toUpperCase(),
          credits: normalizeCredits(record?.credits ?? catalog[normalizeCourseCode(record)]),
          status: String(record?.status || "").trim(),
          source: String(record?.source || "").trim(),
          updatedAt: String(record?.updatedAt || "").trim()
        })).filter((record) => record.course)
      : [];
    const courses = normalizeCourseList([
      ...(Array.isArray(item.courses) ? item.courses : extractCourseCodes(item.courses || "")),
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
  merged.courseProfessorHighlightEnabled = normalizeBoolean(merged.courseProfessorHighlightEnabled, DEFAULT_SETTINGS.courseProfessorHighlightEnabled);
  merged.courseWarningEnabled = normalizeBoolean(merged.courseWarningEnabled, DEFAULT_SETTINGS.courseWarningEnabled);
  merged.courSysSubjectSearchEnabled = normalizeBoolean(merged.courSysSubjectSearchEnabled, DEFAULT_SETTINGS.courSysSubjectSearchEnabled);
  merged.takenCoursesHideEnabled = normalizeBoolean(merged.takenCoursesHideEnabled, DEFAULT_SETTINGS.takenCoursesHideEnabled);
  merged.sfuDarkModeEnabled = normalizeBoolean(merged.sfuDarkModeEnabled, DEFAULT_SETTINGS.sfuDarkModeEnabled);

  merged.courseProfessorHighlightLimit = 1;
  merged.courSysScoreSortScope = merged.ratingScope;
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
        source: "popup",
        component: "popup",
        page: "popup",
        path: "popup.html",
        action,
        details
      }
    });
  } catch {
    // Logging must not block the popup.
  }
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
    // Unsupported or extension URL.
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

function getTabPresentation(tab) {
  const urlText = String(tab?.url || "");
  let host = "";
  try { host = new URL(urlText).hostname; } catch { host = ""; }
  const title = String(tab?.title || "").trim();
  return {
    label: title && !/^new tab$/i.test(title) ? title.slice(0, 64) : (host || "Current page"),
    host
  };
}

function getControlValue(control) {
  if (!control) return "off";
  if (BOOLEAN_CONTROLS.has(control)) return settings[control] ? "on" : "off";
  return settings[control];
}

function renderSegments() {
  document.querySelectorAll(".segment").forEach((segment) => {
    const control = segment.dataset.control;
    const currentValue = String(getControlValue(control));
    segment.querySelectorAll("button").forEach((button) => {
      const isActive = button.dataset.value === currentValue;
      button.classList.toggle("active", isActive);
      button.setAttribute("aria-pressed", isActive ? "true" : "false");
    });
  });
}

function renderCourseManagerSummary() {
  const courses = normalizeCourseList(settings.takenCourses);
  const count = document.getElementById("taken-course-count");
  const manageButton = document.getElementById("manage-taken-courses");
  if (count) {
    count.textContent = courses.length ? `${courses.length} saved course${courses.length === 1 ? "" : "s"}` : "No courses saved";
    count.title = courses.length ? courses.map(formatCourseCode).join(", ") : "No saved courses yet.";
  }
  if (manageButton) {
    const label = manageButton.querySelector("[data-tool-label]");
    if (label) label.textContent = activeCourseManagerPage ? "Open planner tab" : "Course planner";
    else manageButton.setAttribute("aria-label", activeCourseManagerPage ? "Open planner tab" : "Course planner");
    manageButton.setAttribute("aria-current", activeCourseManagerPage ? "page" : "false");
  }
}

function renderCurrentPage() {
  const pill = document.getElementById("current-site-pill");
  const title = document.getElementById("current-page-title");
  const detail = document.getElementById("current-page-detail");
  const toggle = document.getElementById("current-site-toggle");
  const supported = Boolean(activeSiteControl);

  if (toggle) {
    toggle.hidden = !supported;
    toggle.dataset.control = activeSiteControl || "";
    toggle.querySelectorAll("button").forEach((button) => {
      button.disabled = !activeSiteControl;
      button.setAttribute("aria-disabled", activeSiteControl ? "false" : "true");
    });
  }

  if (activeExtensionPage) {
    if (title) title.textContent = activeExtensionPage;
    if (detail) detail.textContent = activeExtensionPage === "Course Planner"
      ? "The current tab is your course planner."
      : activeExtensionPage === "Settings"
        ? "The current tab is SFU Helper settings."
        : "The current tab is an SFU Helper page.";
    if (pill) {
      pill.textContent = "SFU Helper";
      pill.className = "status-pill manager";
    }
    return;
  }

  if (supported) {
    const label = activeSiteLabel || SITE_LABELS[activeSiteControl] || "SFU page";
    const enabled = Boolean(settings[activeSiteControl]);
    const active = settings.helperEnabled && enabled;
    if (title) title.textContent = label;
    if (detail) detail.textContent = !settings.helperEnabled ? "Turn SFU Helper on to use page controls."
      : enabled ? "SFU Helper is active on this site." : "Page controls are off for this site.";
    if (pill) {
      pill.textContent = active ? "Active" : "Paused";
      pill.className = active ? "status-pill supported" : "status-pill neutral";
    }
    return;
  }

  if (activeTabHost === "app.crowdmark.com") {
    if (title) title.textContent = "Crowdmark";
    if (detail) detail.textContent = settings.helperEnabled
      ? "Open a course or assignment to use its export tools."
      : "Turn SFU Helper on to use export tools.";
    if (pill) {
      pill.textContent = settings.helperEnabled ? "Exports" : "Paused";
      pill.className = settings.helperEnabled ? "status-pill supported" : "status-pill neutral";
    }
    return;
  }

  if (title) title.textContent = activeTabLabel || "Current page";
  if (detail) detail.textContent = activeTabHost
    ? `${activeTabHost} is not a page with SFU Helper course controls.`
    : "Open CourSys, SFU Calendar, Outlines, goSFU, or mySchedule for page controls.";
  if (pill) {
    pill.textContent = "Not supported";
    pill.className = "status-pill neutral";
  }
}

function render() {
  const app = document.getElementById("app");
  if (app) app.dataset.helperEnabled = settings.helperEnabled ? "true" : "false";
  applyTheme();
  renderCurrentPage();
  renderSegments();
  renderCourseManagerSummary();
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
  const status = document.getElementById("status");
  if (status) status.textContent = text;
}

function setCacheStatus(text) {
  const status = document.getElementById("cache-status");
  if (status) status.textContent = text;
}

function markCurrentSiteFromTab(tab) {
  const presentation = getTabPresentation(tab);
  activeTabLabel = presentation.label;
  activeTabHost = presentation.host;
  activeExtensionPage = getExtensionPageFromUrl(tab?.url || "");
  activeCourseManagerPage = activeExtensionPage === "Course Planner";
  activeSiteControl = activeExtensionPage ? null : inferSiteControlFromUrl(tab?.url || "", tab?.title || "");
  activeSiteLabel = activeSiteControl ? inferSiteLabelFromUrl(tab?.url || "", tab?.title || "", activeSiteControl) : "";
  render();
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
    render();
    return true;
  }
  return false;
}

async function refreshPageStatus() {
  const tab = await getActiveTab();
  markCurrentSiteFromTab(tab);
  const response = await sendToTab(tab, { type: "SFU_RMP_GET_STATUS" });
  markCurrentSiteFromContentResponse(response);
  setStatus(response?.status || "");
}

async function persistAndNotify(action, details = {}) {
  settings = normalizeSettings(settings);
  render();
  setCacheStatus("Saving…");
  await saveSettings();
  await appendPopupLog(action, { ...details, settings: normalizeSettings(settings) });

  let response = await sendToActiveTab({ type: "SFU_RMP_SETTINGS_UPDATED", settings });
  if (!response) {
    await new Promise((resolve) => window.setTimeout(resolve, 120));
    response = await sendToActiveTab({ type: "SFU_RMP_SETTINGS_UPDATED", settings });
  }
  markCurrentSiteFromContentResponse(response);
  setStatus(response?.status || "");
  setCacheStatus("Saved.");
}

async function updateSetting(control, value) {
  if (!control) return;
  if (BOOLEAN_CONTROLS.has(control)) settings[control] = value === "on";
  if (control === "displayMode") settings.displayMode = value;
  if (control === "ratingScope") {
    settings.ratingScope = value;
    settings.courSysScoreSortScope = value;
  }
  if (control === "theme") settings.theme = value;
  await persistAndNotify("settings.quickUpdate", { control, value });
}

function openCourseManager() {
  try {
    chrome.tabs.create({ url: chrome.runtime.getURL("taken-courses.html") });
    window.close();
  } catch {
    setCacheStatus("Could not open Course Planner.");
  }
}


function openSettings() {
  try {
    if (chrome.runtime.openOptionsPage) {
      chrome.runtime.openOptionsPage();
    } else {
      chrome.tabs.create({ url: chrome.runtime.getURL("settings.html") });
    }
    window.close();
  } catch {
    setCacheStatus("Could not open Settings.");
  }
}

function setupListeners() {
  document.addEventListener("click", (event) => {
    const segmentButton = event.target.closest(".segment button[data-value]");
    if (segmentButton) {
      if (segmentButton.disabled) return;
      const segment = segmentButton.closest(".segment");
      const control = segment?.dataset.control || "";
      if (!control) return;
      segment.querySelectorAll("button").forEach((button) => button.classList.toggle("active", button === segmentButton));
      updateSetting(control, segmentButton.dataset.value).catch(() => {
        setCacheStatus("Could not save setting.");
        render();
      });
      return;
    }

    if (event.target.closest("#manage-taken-courses")) openCourseManager();
    if (event.target.closest("#open-settings") || event.target.closest("#open-settings-sites")) openSettings();
  });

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
    render();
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

async function init() {
  setupListeners();
  setupStorageSync();
  await loadSettings();
  render();
  await sendToActiveTab({ type: "SFU_RMP_SETTINGS_UPDATED", settings });
  await refreshPageStatus();
}

setupPopupErrorLogging();
init().then(() => appendPopupLog("popup.opened", { quickPopup: true, settings: normalizeSettings(settings) })).catch((error) => {
  appendPopupLog("popup.initFailed", {
    message: error && error.message ? error.message : String(error),
    stack: error && error.stack ? error.stack : ""
  }, "error");
  setStatus("Could not load settings.");
});
