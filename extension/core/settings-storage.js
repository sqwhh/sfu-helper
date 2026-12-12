"use strict";

// Both document_start groups declare this dependency and share one settings snapshot.
globalThis.SFUSettingsStorage ||= (() => {
  const prefix = "course-rmp-helper-v2:";
  const key = prefix + "settings";
  const revision = prefix + "academic-revision";
  const appearanceKey = prefix + "appearance-v1";
  const academicFields = new Set([
    "courseWatchlist", "takenCourses", "takenCoursesStartTerm", "takenCourseSemesters", "takenCourseCreditCatalog",
    "takenCourseDetails", "courseCreditCatalog", "earnedCredits", "studentYearLevel"
  ]);
  const protectedKeys = new Set(["academic-requirements", "course-history-open-request", "course-details", "wqb-course-data", "program-progress-preferences"]
    .map(name => prefix + name));
  const appearanceFields = [
    "helperEnabled", "sfuDarkModeEnabled", "rmpCourSysEnabled", "rmpGoSfuEnabled",
    "rmpMyScheduleEnabled", "rmpOutlinesEnabled", "rmpCalendarEnabled"
  ];

  // Same four-month terms as Course Planner, independent of the offering being viewed.
  function plannerTerm(offset = 0, date = new Date()) {
    const index = Math.floor(date.getMonth() / 4) + offset;
    return date.getFullYear() + Math.floor(index / 3) + "-" + ["spring", "summer", "fall"][index % 3];
  }

  function upcomingTerms(date = new Date()) {
    return [1, 2, 3].map(offset => plannerTerm(offset, date));
  }

  // The planner's flat index includes future courses. Only hide a planned code
  // in CourSys if there is also a separate non-planned attempt.
  function coursesToHide(codes, semesters = []) {
    const planned = new Set();
    const attempted = new Set();
    for (const semester of semesters) {
      for (const item of semester.courseRecords || []) {
        const course = String(item?.course || item?.code || item?.courseCode || item || "")
          .replace(/[\s._-]/g, "").toUpperCase();
        if (/^(planned|plan|future)$/i.test(item?.status)) planned.add(course);
        else attempted.add(course);
      }
    }
    return codes.filter(code => !planned.has(code) || attempted.has(code));
  }

  function appearance(settings) {
    const preferences = {};
    for (const field of appearanceFields) {
      const value = settings?.[field];
      if (typeof value === "boolean") preferences[field] = value;
      else if (typeof value === "string") {
        const normalized = value.trim().toLowerCase();
        if (["true", "on", "1", "yes"].includes(normalized)) preferences[field] = true;
        if (["false", "off", "0", "no"].includes(normalized)) preferences[field] = false;
      }
    }
    return preferences;
  }

  async function send(message) {
    const response = await chrome.runtime.sendMessage(message);
    if (!response?.ok) throw new Error("Extension storage operation failed");
    return response;
  }

  const restricted = name => name === key || protectedKeys.has(name);
  let settingsSnapshot = {};
  let revisionSnapshot;

  async function get(input) {
    const keys = Array.isArray(input) ? input : [input];
    const privateKeys = keys.filter(restricted);
    const publicKeys = keys.filter(name => !restricted(name));
    const [privateResponse, publicData] = await Promise.all([
      privateKeys.length ? send({ type: "SFU_STORAGE_GET", keys: privateKeys }) : null,
      publicKeys.length ? chrome.storage.local.get(publicKeys) : {}
    ]);
    if (privateKeys.includes(key)) settingsSnapshot = privateResponse.data[key] || {};
    if (privateResponse) revisionSnapshot = privateResponse.revision;
    return { ...publicData, ...privateResponse?.data };
  }

  async function set(data, { automatic = false } = {}) {
    const entries = Object.entries(data);
    const publicData = Object.fromEntries(entries.filter(([name]) => !restricted(name)));
    const privateData = Object.fromEntries(entries.filter(([name]) => restricted(name)));
    if (privateData[key]) {
      privateData[key] = Object.fromEntries(Object.entries(privateData[key]).filter(([field, value]) =>
        JSON.stringify(value) !== JSON.stringify(settingsSnapshot[field])));
    }
    if (Object.keys(privateData).length) {
      const response = await send({ type: "SFU_STORAGE_SET", data: privateData, revision: revisionSnapshot, automatic });
      revisionSnapshot = response.revision;
      if (privateData[key]) settingsSnapshot = { ...settingsSnapshot, ...privateData[key] };
    }
    if (Object.keys(publicData).length) await chrome.storage.local.set(publicData);
  }

  async function remove(key) {
    if (!protectedKeys.has(key)) return chrome.storage.local.remove(key);
    const response = await send({ type: "SFU_STORAGE_REMOVE", key });
    revisionSnapshot = response.revision;
  }

  async function setCourseWatched(course, watched) {
    await send({ type: "SFU_WATCH_COURSE", course, remove: !watched });
    return read();
  }

  function watch(callback, readSettings = read) {
    let version = 0;
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || (!changes[key] && !changes[revision])) return;
      const current = ++version;
      readSettings().then(settings => {
        if (current === version) callback(settings);
      }).catch(() => {});
    });
  }

  const read = async () => (await get(key))[key] || {};
  const readTakenCodes = async () => (await send({ type: "SFU_STORAGE_GET", keys: [key], view: "taken-codes" })).data[key];


  async function migrateOrigin() {
    const raw = localStorage.getItem(key);
    if (raw === null) return;
    // The worker serializes migrations from different origins and verifies its write.
    const response = await chrome.runtime.sendMessage({ type: "SFU_SETTINGS_MIGRATE_V1", raw });
    if (!response?.ok) throw new Error("Could not migrate legacy settings");
    if (localStorage.getItem(key) === raw) localStorage.removeItem(key);
  }

  return { setCourseWatched, plannerTerm, upcomingTerms, coursesToHide, key, revision, appearanceKey, appearance, academicFields, protectedKeys, get, set, remove, read, readTakenCodes, watch, migrateOrigin };
})();
