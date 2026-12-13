"use strict";

importScripts(
  "core/settings-storage.js",
  "core/academic-store.js",
  "core/diagnostics.js",
  "core/api-operations.js",
  "core/public-cache.js",
  "core/derived-cache.js",
  "core/request-manager.js",
  "core/review-insights.js",
  "crowdmark/crowdmark-export-core.js",
  "crowdmark/crowdmark-background.js",
  "crowdmark/crowdmark-course-background.js"
);

chrome.sidePanel?.setPanelBehavior({ openPanelOnActionClick: false })
  .catch(error => console.error("Could not enable the SFU Helper side panel", error));

const ALLOWED_EXTENSION_PAGES = new Set(["taken-courses.html", "settings.html"]);
const STORAGE_PREFIX = "course-rmp-helper-v2:";
const LOG_KEY = STORAGE_PREFIX + "action-log-v3";
const LEGACY_LOG_KEY = STORAGE_PREFIX + "action-log";
const LOG_MODES = new Set(["production", "debug", "performance"]);
const LOG_MODE_KEY = STORAGE_PREFIX + "log-mode";
const logModeReady = chrome.storage.local.get(LOG_MODE_KEY).then(data => data[LOG_MODE_KEY]).catch(() => "production");
let logMode;
const LOG_SCHEMA_VERSION = "sfu-helper-log/v3";
const LOG_MAX_ENTRIES = 1200;
const LOG_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const LOG_FLUSH_DELAY_MS = 750;
const LOG_FLUSH_MAX_BATCH = 80;
let logWriteQueue = Promise.resolve();
let logFlushTimer = null;
let pendingLogEntries = [];

function normalizeLogEntry(entry) {
  const event = SFUDiagnostics.event(entry);
  const at = Date.now();
  return { ...event, schemaVersion: LOG_SCHEMA_VERSION, at, timestamp: new Date(at).toISOString() };
}

async function writeLogEntries(entries = []) {
  if (!entries.length) return;
  const now = Date.now();
  const stored = await chrome.storage.local.get(LOG_KEY);
  const existing = Array.isArray(stored[LOG_KEY]) ? stored[LOG_KEY] : [];
  const next = existing
    .filter((item) => item?.schemaVersion === LOG_SCHEMA_VERSION && item.at >= now - LOG_MAX_AGE_MS)
    .concat(entries)
    .slice(-LOG_MAX_ENTRIES);
  try {
    await chrome.storage.local.set({ [LOG_KEY]: next });
  } catch {
    // If extension storage is full, keep a smaller emergency log instead of losing all diagnostics.
    const compact = next.slice(-700);
    try {
      await chrome.storage.local.set({ [LOG_KEY]: compact });
    } catch {
      // Logging must never break the extension.
    }
  }
}

function flushLogEntries() {
  if (logFlushTimer) {
    clearTimeout(logFlushTimer);
    logFlushTimer = null;
  }

  if (!pendingLogEntries.length) return logWriteQueue;
  const batch = pendingLogEntries.splice(0, pendingLogEntries.length);
  logWriteQueue = logWriteQueue.then(() => writeLogEntries(batch)).catch(() => {});
  return logWriteQueue;
}

async function appendLogEntry(entry = {}) {
  const normalized = normalizeLogEntry(entry);
  const mode = logMode ?? await logModeReady;
  const warning = normalized.level === "warn" || normalized.level === "error";
  if (!warning && mode !== "debug" && !(mode === "performance" && /^(network|cache)\./.test(normalized.action))) return;
  pendingLogEntries.push(normalized);

  if (pendingLogEntries.length >= LOG_FLUSH_MAX_BATCH) {
    return flushLogEntries();
  }

  if (!logFlushTimer) {
    logFlushTimer = setTimeout(() => {
      flushLogEntries();
    }, LOG_FLUSH_DELAY_MS);
  }

  return logWriteQueue;
}

function logFetchResult(provider, response, elapsedMs) {
  const failed = !response.ok || response.graphqlError;
  return appendLogEntry({
    action: "network.fetch",
    level: failed ? "warn" : "debug",
    details: {
      provider,
      status: response.status,
      ok: Boolean(response.ok),
      timedOut: Boolean(response.timedOut),
      cacheHit: response.cacheHit === true,
      graphqlError: response.graphqlError === true,
      durationMs: elapsedMs,
      responseBytes: response.responseText?.length || 0
    }
  });
}

self.addEventListener("error", event => {
  event.preventDefault();
  void appendLogEntry({ level: "error", action: "runtime.error" });
});
self.addEventListener("unhandledrejection", event => {
  event.preventDefault();
  void appendLogEntry({ level: "error", action: "runtime.unhandledRejection" });
});
void appendLogEntry({ action: "extension.backgroundStarted" });
void chrome.storage.local.remove(LEGACY_LOG_KEY).catch(() => {});

const REMOVED_FEATURE_STORAGE_PREFIXES = [
  "course-rmp-helper-v2:smart-planner-v2:",
  "course-rmp-helper-v2:dependency-map-v8:",
  "course-rmp-helper-v2:dependency-offerings-v2:",
  "course-rmp-helper-v2:subject-catalog-v1:"
];
const REMOVED_FEATURE_STORAGE_KEYS = new Set([
  "course-rmp-helper-v2:smart-planner-preferences-v1",
  "course-rmp-helper-v2:smart-planner-draft-v1",
  "course-rmp-helper-v2:smart-planner-electives-v1",
  "course-rmp-helper-v2:myschedule-import-v1"
]);
const REMOVED_SETTINGS_FIELDS = [
  "coursePlannerProgramUrl","coursePlannerProgramSavedAt","coursePlannerMinorUrl","coursePlannerMinorSavedAt",
  "coursePlannerSecondMajorUrl","coursePlannerSecondMajorSavedAt","coursePlannerAdditionalProgramUrl",
  "coursePlannerAdditionalProgramType","coursePlannerAdditionalProgramSavedAt","coursePlannerAdditionalPrograms",
  "smartPlannerSavedPlans"
];

async function cleanupRemovedPlannerData() {
  try {
    const all = await chrome.storage.local.get(null);
    const keys = Object.keys(all || {}).filter((key) => REMOVED_FEATURE_STORAGE_KEYS.has(key) || REMOVED_FEATURE_STORAGE_PREFIXES.some((prefix) => key.startsWith(prefix)));
    const settingsKey = STORAGE_PREFIX + "settings";
    const storedSettings = all?.[settingsKey];
    if (storedSettings && typeof storedSettings === "object") {
      const next = { ...storedSettings };
      let changed = false;
      REMOVED_SETTINGS_FIELDS.forEach((key) => {
        if (Object.prototype.hasOwnProperty.call(next, key)) {
          delete next[key];
          changed = true;
        }
      });
      if (changed) await chrome.storage.local.set({ [settingsKey]: next });
    }
    if (keys.length) await chrome.storage.local.remove(keys);
  } catch {
    // Cleanup is best-effort and must never block the extension.
  }
}

chrome.runtime.onInstalled.addListener(() => {
  cleanupRemovedPlannerData();
});

const featureOrigins = new Set([
  "https://coursys.sfu.ca", "https://www.sfu.ca", "https://sfu.ca", "https://go.sfu.ca",
  "https://sims.erp.sfu.ca", "https://myschedule.erp.sfu.ca"
]);
const appearanceOrigins = new Set([
  "https://app.crowdmark.com", "https://coursediggers.com", "https://www.coursediggers.com"
]);
const ownPages = new Set(["popup.html", "settings.html", "taken-courses.html"]);
const migrationVersionKey = STORAGE_PREFIX + "academic-storage-version";
const { key: settingsKey, revision: revisionKey, academicFields, protectedKeys } = SFUSettingsStorage;
const academicVisitOrigins = new Set(["https://go.sfu.ca", "https://sims.erp.sfu.ca"]);
const calendarOrigins = new Set(["https://sfu.ca", "https://www.sfu.ca"]);
const emptyAcademicSettings = {
  courseWatchlist: [], takenCourses: [], takenCoursesStartTerm: "", takenCourseSemesters: [], takenCourseCreditCatalog: {},
  takenCourseDetails: {}, courseCreditCatalog: {}, earnedCredits: 0, studentYearLevel: 1
};
const academicReport = STORAGE_PREFIX + "academic-requirements";
const historyRequest = STORAGE_PREFIX + "course-history-open-request";
const wqbData = STORAGE_PREFIX + "wqb-course-data";
const record = value => value && typeof value === "object" && !Array.isArray(value);
const revisionFor = store => store.revision ?? 0;

const publicPreferenceFields = new Set([
  "cacheHours", "courSysScoreSortEnabled", "courSysScoreSortScope", "courSysSubjectSearchEnabled",
  "courseHoverEnabled", "courseProfessorHighlightEnabled", "courseProfessorHighlightLimit",
  "courseAiSummaryEnabled", "courseRankHideUnrated", "courseRankScope", "courseWarningEnabled", "displayMode", "graphqlPageSize",
  "helperEnabled", "maxGraphqlPages", "ratingScope", "rmpCalendarEnabled", "rmpCourSysEnabled",
  "rmpGoSfuEnabled", "rmpMyScheduleEnabled", "rmpOutlinesEnabled", "scorePillsEnabled",
  "sfuDarkModeEnabled", "takenCoursesHideEnabled", "theme"
]);

function scalarPreference(value) {
  return typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))
    || (typeof value === "string" && /^[a-z0-9.-]{1,24}$/i.test(value.trim()));
}

function splitSettings(settings) {
  const entries = Object.entries(settings || {}).filter(([key]) => !REMOVED_SETTINGS_FIELDS.includes(key));
  const academicSettings = Object.fromEntries(entries.filter(([key]) => academicFields.has(key)));
  if (academicSettings.takenCourseCreditCatalog === undefined && academicSettings.courseCreditCatalog !== undefined) {
    academicSettings.takenCourseCreditCatalog = academicSettings.courseCreditCatalog;
  }
  return {
    publicSettings: Object.fromEntries(entries.filter(([key, value]) => publicPreferenceFields.has(key) && scalarPreference(value))),
    academicSettings
  };
}

async function state() {
  const store = await SFUAcademicStore.read();
  const local = await chrome.storage.local.get([settingsKey, migrationVersionKey, ...protectedKeys]);
  if (store.pendingLegacyPreferences) {
    await chrome.storage.local.set({
      [settingsKey]: store.pendingLegacyPreferences, [revisionKey]: revisionFor(store)
    });
    const confirmed = (await chrome.storage.local.get(settingsKey))[settingsKey];
    if (JSON.stringify(confirmed) !== JSON.stringify(store.pendingLegacyPreferences)) throw new Error("Legacy preference verification failed");
    delete store.pendingLegacyPreferences;
    await SFUAcademicStore.write(store);
    return { store, settings: confirmed, hasSettings: true };
  }
  if (local[migrationVersionKey] === 2) return { store, settings: local[settingsKey] || {}, hasSettings: local[settingsKey] !== undefined };

  const { publicSettings, academicSettings } = splitSettings(local[settingsKey]);
  const extras = Object.fromEntries([...protectedKeys].filter(key => local[key] !== undefined).map(key => [key, local[key]]));
  const carried = {
    ...store, hadLegacySettings: local[settingsKey] !== undefined,
    settings: { ...academicSettings, ...store.settings }, extras: { ...extras, ...store.extras }
  };
  await SFUAcademicStore.write(carried);
  const verified = await SFUAcademicStore.read();
  if (JSON.stringify(verified) !== JSON.stringify(carried)) throw new Error("Storage migration verification failed");
  await chrome.storage.local.remove([...protectedKeys]);
  const update = { [migrationVersionKey]: 2, [revisionKey]: revisionFor(verified) };
  if (local[settingsKey] !== undefined) update[settingsKey] = publicSettings;
  await chrome.storage.local.set(update);
  return { store: verified, settings: publicSettings, hasSettings: local[settingsKey] !== undefined };
}

function fullSettings(context) {
  return context.role === "extension" || academicVisitOrigins.has(context.origin);
}

function canAccessExtra(key, context, write) {
  if (!protectedKeys.has(key)) return false;
  if (context.role === "extension") return true;
  if (key === academicReport) return academicVisitOrigins.has(context.origin) || (!write && calendarOrigins.has(context.origin));
  if (key === historyRequest) return academicVisitOrigins.has(context.origin);
  return (key === wqbData || key === STORAGE_PREFIX + "program-progress-preferences") && calendarOrigins.has(context.origin);
}

function academicCode(item) {
  const raw = typeof item === "string" ? item : item?.course || item?.code || item?.courseCode;
  const match = typeof raw === "string" && raw.match(/\b([a-z]{2,6})[\s._-]*(\d{3}[a-z]?)\b/i);
  return match ? (match[1] + match[2]).toUpperCase() : "";
}

function academicCodes(settings) {
  const codes = new Set();
  const add = item => {
    const code = academicCode(item);
    if (code) codes.add(code);
  };
  const courses = settings?.takenCourses;
  if (Array.isArray(courses)) courses.forEach(add);
  else if (typeof courses === "string") (courses.match(/\b[a-z]{2,6}[\s._-]*\d{3}[a-z]?\b/gi) || []).forEach(add);
  const semesters = settings?.takenCourseSemesters;
  if (Array.isArray(semesters)) {
    for (const semester of semesters) {
      for (const field of ["courses", "courseRecords", "courseDetails", "items"]) {
        if (Array.isArray(semester?.[field])) semester[field].forEach(add);
      }
    }
  }
  return [...codes];
}

function academicProjection(settings, context) {
  if (fullSettings(context)) return settings;
  const semesters = settings?.takenCourseSemesters;
  const recordFields = new Set(["course", "code", "courseCode", "grade", "credits", "status", "source",
    "wqb", "wqbVerified", "wqbSource", "section", "wqbDetails"]);
  const projectRecord = value => typeof value === "string" ? value : Object.fromEntries(
    Object.entries(value || {}).filter(([key]) => recordFields.has(key))
  );
  const projectList = value => Array.isArray(value) ? value.map(projectRecord) : [];
  const details = Object.fromEntries(Object.entries(settings.takenCourseDetails || {}).map(([course, detail]) =>
    [course, Object.fromEntries(Object.entries(detail || {}).filter(([key]) =>
      ["credits", "wqb", "wqbSource", "wqbVerified", "designation"].includes(key)))]
  ));
  return {
    courseWatchlist: academicCodes({takenCourses: settings.courseWatchlist}),
    takenCourses: academicCodes(settings),
    takenCourseSemesters: (Array.isArray(semesters) ? semesters : []).filter(record).map(semester => ({
      termId: semester.termId, label: semester.label, courses: projectList(semester.courses),
      courseRecords: projectList(semester.courseRecords), courseDetails: projectList(semester.courseDetails),
      items: projectList(semester.items)
    })),
    takenCourseCreditCatalog: settings.takenCourseCreditCatalog || settings.courseCreditCatalog || {},
    takenCourseDetails: details
  };
}

async function watchCourse({ course, remove = false }) {
  if (typeof course !== "string" || !/^[A-Z]{2,5}\d{3}[A-Z]?$/.test(course) || typeof remove !== "boolean") return rejectRequest();
  const { store } = await state();
  const settings = store.settings || {};
  const saved = new Set(academicCodes({ takenCourses: settings.courseWatchlist }));
  if (remove) {
    if (!saved.delete(course)) return { ok: true };
  } else {
    if (saved.has(course)) return { ok: true };
    saved.add(course);
  }
  const revision = revisionFor(store) + 1;
  await SFUAcademicStore.write({ ...store, settings: { ...settings, courseWatchlist: [...saved] }, revision });
  await chrome.storage.local.set({ [revisionKey]: revision });
  return { ok: true };
}

// Ordinary course pages only see a projection of academic data. Edit one planned course
// against the latest private record without accepting a replacement history.
async function planCourse({ course, termId, remove = false }) {
  if (typeof course !== "string" || !/^[A-Z]{2,5}\d{3}[A-Z]?$/.test(course)
      || !SFUSettingsStorage.upcomingTerms().includes(termId)) return rejectRequest();
  const { store } = await state();
  const settings = store.settings || {};
  const semesters = settings.takenCourseSemesters || [];
  const existing = semesters.find(item => item.termId === termId);
  const semester = existing || { termId };
  const courses = Array.isArray(semester.courses) ? semester.courses : academicCodes({takenCourses: semester.courses});
  const records = semester.courseRecords || [];
  const matches = item => academicCode(item) === course;
  const updated = { ...semester };
  if (remove === true) {
    // Recheck the stored status in case a different tab edited the plan.
    const targets = records.filter(matches);
    if (!targets.length) return { ok: true };
    if (targets.some(item => item.status !== "Planned" || item.grade) ||
        courses.some(item => matches(item) && typeof item !== "string") ||
        [...(semester.courseDetails || []), ...(semester.items || [])].some(matches)) return rejectRequest();
    updated.courses = courses.filter(item => !matches(item));
    updated.courseRecords = records.filter(item => !matches(item));
  } else {
    if (remove !== false) return rejectRequest();
    if (academicCodes({ takenCourseSemesters: [semester] }).includes(course)) return { ok: true };
    const credits = settings.takenCourseCreditCatalog?.[course] ?? settings.courseCreditCatalog?.[course] ?? null;
    const planned = { course, credits, grade: "", status: "Planned", source: "manual", updatedAt: new Date().toISOString() };
    updated.courses = [...courses, course];
    updated.courseRecords = [...records, planned];
  }
  const revision = revisionFor(store) + 1;
  const next = {
    ...settings,
    takenCourseSemesters: existing
      ? semesters.map(item => item === semester ? updated : item)
      : [...semesters, updated]
  };
  // Keep the flat index if another semester still contains this course.
  if (remove) next.takenCourses = academicCodes({takenCourses: settings.takenCourses}).filter(code => code !== course);
  next.takenCourses = academicCodes(next);
  if (!semesters.length && !settings.takenCoursesStartTerm) next.takenCoursesStartTerm = SFUSettingsStorage.plannerTerm();
  await SFUAcademicStore.write({ ...store, settings: next, revision });
  await chrome.storage.local.set({ [revisionKey]: revision });
  return { ok: true };
}

async function commitStorage(previous, changes, context, expectedRevision, automatic) {
  const patch = splitSettings(changes[settingsKey]);
  const extras = Object.fromEntries(Object.entries(changes).filter(([name]) => name !== settingsKey));
  if (Object.keys(extras).some(name => !canAccessExtra(name, context, true))) return rejectRequest();
  const academic = fullSettings(context) ? patch.academicSettings : {};
  if (automatic && previous.store.deleted) return rejectRequest();
  const privateUpdate = Object.keys(academic).length > 0 || Object.keys(extras).length > 0;
  let version = revisionFor(previous.store);
  if (privateUpdate) {
    if (expectedRevision !== version) return rejectRequest();
    version++;
    await SFUAcademicStore.write({
      ...previous.store, revision: version, deleted: previous.store.deleted && !Object.hasOwn(extras, academicReport),
      settings: { ...previous.store.settings, ...academic }, extras: { ...previous.store.extras, ...extras }
    });
  }
  const update = {};
  if (Object.keys(patch.publicSettings).length) update[settingsKey] = { ...previous.settings, ...patch.publicSettings };
  if (privateUpdate) update[revisionKey] = version;
  if (Object.keys(update).length) await chrome.storage.local.set(update);
  return { ok: true, revision: version };
}

let migrationQueue = Promise.resolve();

function serialStorageChange(action) {
  const next = migrationQueue.then(action);
  migrationQueue = next.catch(() => {});
  return next;
}

function senderContext(sender) {
  if (sender.id !== chrome.runtime.id || typeof sender.url !== "string") return null;
  try {
    const url = new URL(sender.url);
    const own = chrome.runtime.getURL("");
    if (sender.url === own + "course-panel.html") return { role: "feature", origin: url.origin };
    if (sender.url.startsWith(own) && ownPages.has(url.pathname.slice(1))
        && (!sender.origin || sender.origin === own.slice(0, -1))) return { role: "extension" };
    if (!Number.isInteger(sender.tab?.id) || !Number.isInteger(sender.frameId) || sender.frameId < 0) return null;
    const inherited = sender.frameId > 0 && /^about:(blank|srcdoc)$/.test(sender.url);
    const origin = inherited ? sender.origin : url.origin;
    if (!origin || (!inherited && sender.origin && sender.origin !== origin)) return null;
    if (origin === "https://app.crowdmark.com" && sender.frameId === 0) return { role: "crowdmark", origin };
    if (featureOrigins.has(origin) && (sender.frameId === 0
        || origin === "https://go.sfu.ca" || origin === "https://sims.erp.sfu.ca")) return { role: "feature", origin };
    const site = new URL(origin);
    if (appearanceOrigins.has(origin) || (site.protocol === "https:" && !site.port
        && (site.hostname === "sfu.ca" || site.hostname.endsWith(".sfu.ca")))) return { role: "appearance", origin };
  } catch {}
  return null;
}

void serialStorageChange(state).catch(() => {});

const authorized = (roles, run) => ({ roles: new Set(roles.split(" ")), run });
const rejectRequest = () => ({ ok: false, status: 0, error: "Request rejected", responseText: "" });

async function fetchPublic(operation, message) {
  if (!operation || !Number.isInteger(message.timeout) || message.timeout < 0 || message.timeout > 30000
      || typeof message.bypassCache !== "boolean"
      || ![0, 1].includes(message.priority)) return rejectRequest();
  const started = performance.now();
  const response = await SFURequests.request(operation, message);
  const provider = operation.kind.startsWith("courseDiggers") ? "coursediggers"
    : operation.kind === "coursys" ? "coursys" : operation.method === "POST" || operation.kind === "rmpHtml" ? "rmp" : "calendar";
  void logFetchResult(provider, response, performance.now() - started);
  return { ...response, finalUrl: operation.url };
}

const routes = new Map([
  ["SFU_OPEN_COURSE_PANEL", authorized("feature", async (message, sender) => {
    const windowId = sender.tab?.windowId;
    if (!Number.isInteger(windowId) || !/^[A-Z]{2,5}\d{3}[A-Z]?$/.test(message.course)) return rejectRequest();
    // Open before awaiting storage so the click still carries user activation.
    const opening = chrome.sidePanel.open({ windowId });
    const { course, term, campus, instructors, siteKey } = message;
    await Promise.all([opening, chrome.storage.session.set({
      [`course-panel:${windowId}`]: { course, term, campus, instructors, siteKey }
    })]);
    return { ok: true };
  })],
  ["SFU_WATCH_COURSE", authorized("extension feature", message => serialStorageChange(() => watchCourse(message)))],
  ["SFU_PLAN_COURSE", authorized("feature", message => serialStorageChange(() => planCourse(message)))],
  ["SFU_REVIEW_INSIGHTS", authorized("feature", SFUReviewStore)],
  ["SFU_HELPER_OPEN_EXTENSION_PAGE", authorized("feature", async message => {
    if (!ALLOWED_EXTENSION_PAGES.has(message.page)) return rejectRequest();
    const tab = await chrome.tabs.create({ url: chrome.runtime.getURL(message.page), active: true });
    return { ok: true, tabId: tab?.id || 0 };
  })],
  ["SFU_PUBLIC_GET", authorized("feature", message => {
    const operation = SFUApiOperations.getOperation(message.url);
    if (operation?.kind !== message.operation) return rejectRequest();
    return fetchPublic(operation, message);
  })],
  ["SFU_RMP_GRAPHQL", authorized("feature", message => {
    const operation = SFUApiOperations.graphqlOperation(message.operation, message.variables);
    return fetchPublic(operation, message);
  })],
  ["SFU_DERIVED_CACHE_GET", authorized("feature", async ({ key }) => {
    return { ok: true, entry: await SFUDerivedCache.get(key) };
  })],
  ["SFU_DERIVED_CACHE_PUT", authorized("feature", async ({ key, data, startedAt }) => {
    const saved = await SFUDerivedCache.put(key, data, Date.now(), startedAt);
    return { ok: true, saved };
  })],
  ["SFU_STORAGE_GET", authorized("extension feature", (message, sender, context) => serialStorageChange(async () => {
    if (!Array.isArray(message.keys) || message.keys.length > protectedKeys.size + 1
        || message.keys.some(key => key !== settingsKey && !canAccessExtra(key, context, false))) return rejectRequest();
    const current = await state();
    const data = Object.fromEntries(message.keys.filter(key => key !== settingsKey && current.store.extras?.[key] !== undefined)
      .map(key => [key, current.store.extras[key]]));
    if (message.keys.includes(settingsKey)) {
      const projected = academicProjection({ ...emptyAcademicSettings, ...current.store.settings }, context);
      data[settingsKey] = message.view === "taken-codes"
        ? { takenCourses: SFUSettingsStorage.coursesToHide(projected.takenCourses, projected.takenCourseSemesters),
          takenCoursesHideEnabled: current.settings.takenCoursesHideEnabled,
          helperEnabled: current.settings.helperEnabled }
        : { ...current.settings, ...projected };
    }
    return { ok: true, data, revision: revisionFor(current.store) };
  }))],
  ["SFU_STORAGE_SET", authorized("extension feature", (message, sender, context) => serialStorageChange(async () => {
    if (!record(message.data) || JSON.stringify(message.data).length > 6 * 1024 * 1024
        || (settingsKey in message.data && !record(message.data[settingsKey]))) return rejectRequest();
    return commitStorage(await state(), message.data, context, message.revision, message.automatic === true);
  }))],
  ["SFU_STORAGE_REMOVE", authorized("extension feature", (message, sender, context) => serialStorageChange(async () => {
    if (!canAccessExtra(message.key, context, true)) return rejectRequest();
    const { store } = await state();
    if (!Object.hasOwn(store.extras || {}, message.key)) return { ok: true, revision: revisionFor(store) };
    delete store.extras[message.key];
    store.revision = revisionFor(store) + 1;
    await SFUAcademicStore.write(store);
    await chrome.storage.local.set({ [revisionKey]: store.revision });
    return { ok: true, revision: store.revision };
  }))],
  ["SFU_SETTINGS_MIGRATE_V1", authorized("feature appearance crowdmark", (message, sender, context) => serialStorageChange(async () => {
    const { raw } = message;
    if (typeof raw !== "string" || raw.length > 4 * 1024 * 1024) return rejectRequest();
    const current = await state();
    // Existing extension settings or a deletion take precedence over old mirrors.
    if (current.store.hadLegacySettings || current.store.deleted || Object.keys(current.store.settings || {}).length) {
      return { ok: true };
    }
    if (!featureOrigins.has(context.origin)) return { ok: false };
    let legacy;
    try { legacy = JSON.parse(raw); } catch { return rejectRequest(); }
    if (!record(legacy)) return rejectRequest();
    const { academicSettings, publicSettings } = splitSettings(legacy);
    const preferences = { ...publicSettings, ...current.settings };
    await SFUAcademicStore.write({ ...current.store, revision: revisionFor(current.store) + 1, settings: academicSettings,
      pendingLegacyPreferences: preferences });
    const verified = await state();
    return { ok: JSON.stringify(verified.store.settings) === JSON.stringify(academicSettings)
      && JSON.stringify(verified.settings) === JSON.stringify(preferences) };
  }))],
  ["SFU_ACADEMIC_DELETE", authorized("extension", () => serialStorageChange(async () => {
    const { store } = await state();
    const revision = revisionFor(store) + 1;
    await SFUAcademicStore.write({ revision, deleted: true, settings: {}, extras: {} });
    await chrome.storage.local.set({ [revisionKey]: revision, [STORAGE_PREFIX + "academic-auto-sync-paused"]: true });
    return { ok: true };
  }))],
  ["SFU_RMP_APPEND_LOG", authorized("extension feature", async message => {
    await appendLogEntry(message.entry);
    return { ok: true };
  })],
  ["SFU_RMP_GET_LOGS", authorized("extension", async () => {
    await flushLogEntries();
    const stored = await chrome.storage.local.get(LOG_KEY);
    const entries = Array.isArray(stored[LOG_KEY]) ? stored[LOG_KEY]
      .filter(entry => entry?.schemaVersion === LOG_SCHEMA_VERSION && entry.at >= Date.now() - LOG_MAX_AGE_MS)
      .map(entry => ({ ...SFUDiagnostics.event(entry), at: entry.at })) : [];
    return { ok: true, mode: logMode ?? await logModeReady ?? "production", entries };
  })],
  ["SFU_LOG_SET_MODE", authorized("extension", async ({ mode }) => {
    if (!LOG_MODES.has(mode)) return rejectRequest();
    await chrome.storage.local.set({ [LOG_MODE_KEY]: mode });
    logMode = mode;
    return { ok: true };
  })],
  ["SFU_RMP_RESET_LOG", authorized("extension", async () => {
    clearTimeout(logFlushTimer);
    logFlushTimer = null;
    pendingLogEntries = [];
    logWriteQueue = logWriteQueue.catch(() => {}).then(() => chrome.storage.local.remove([LOG_KEY, LEGACY_LOG_KEY]));
    await logWriteQueue;
    return { ok: true };
  })],
  ["SFU_RMP_CLEAR_BACKGROUND_MEMORY_CACHE", authorized("extension", async () => {
    await Promise.all([SFURequests.clear(), SFUDerivedCache.clear()]);
    await chrome.storage.local.set({ [STORAGE_PREFIX + "cache-revision"]: Date.now() });
    return { ok: true };
  })],
  ["SFU_CROWD_IMAGE", authorized("crowdmark", message => crowdmarkImageBytes(message.url))]
]);

for (const action of ["CHECK", "START", "STOP", "DISCARD", "PACK", "LIST", "PAGE", "WORK_DONE", "GET_PAGE", "FINISH"]) {
  routes.set("SFU_CM_COURSE_" + action, authorized("crowdmark", cmCourseMessage));
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== "object" || Array.isArray(message)) return false;
  const route = routes.get(message.type);
  if (!route) return false;
  const context = senderContext(sender);
  if (!route.roles.has(context?.role)) {
    sendResponse(rejectRequest());
    return false;
  }
  // Dispatch synchronously to preserve the user gesture for sidePanel.open.
  async function dispatch() {
    return route.run(message, sender, context);
  }
  dispatch().then(sendResponse, error => {
    const crowdmarkError = context.role === "crowdmark" && message.type.startsWith("SFU_CM_COURSE_");
    sendResponse(crowdmarkError ? { ok: false, error: error?.message || "Export failed" } : rejectRequest());
  });
  return true;
});
