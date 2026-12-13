"use strict";

function isSfuHelperHtmlDocument() {
  try {
    const contentType = String(document.contentType || "").toLowerCase();
    if (contentType && !["text/html", "application/xhtml+xml"].includes(contentType)) return false;

    const rootName = String(document.documentElement?.nodeName || "").toLowerCase();
    if (rootName && rootName !== "html") return false;

    return true;
  } catch {
    return false;
  }
}

(async () => {
  if (!isSfuHelperHtmlDocument()) return;

  const inCoursePanel = location.protocol === "chrome-extension:" && location.pathname === "/course-panel.html";
  let panelSelection = null;
  let initialSettings = {};
  try {
    if (!inCoursePanel) await SFUSettingsStorage.migrateOrigin();
    initialSettings = await SFUSettingsStorage.read();
  } catch {
    initialSettings = await SFUSettingsStorage.read().catch(() => ({}));
  }

(function () {
    "use strict";

    const SCHOOL_ID = "1482";
    const SCHOOL_GLOBAL_ID = "U2Nob29sLTE0ODI=";
    const RMP_SCHOOLS = [
        { key: "burnaby", label: "Simon Fraser University", id: "1482", globalId: "U2Nob29sLTE0ODI=" },
        { key: "surrey", label: "Simon Fraser University - Surrey", id: "4267", globalId: "U2Nob29sLTQyNjc=" }
    ];
    const STORAGE_PREFIX = "course-rmp-helper-v2:";
    const SETTINGS_STORAGE_KEY = STORAGE_PREFIX + "settings";
    const COURSE_HISTORY_IMPORT_URL = "https://sims.erp.sfu.ca/psp/csprd/EMPLOYEE/SA/c/SA_LEARNER_SERVICES.SSS_MY_ACAD.GBL?Page=SSS_MY_ACAD&Action=U&ExactKeys=Y";
    const COURSE_HISTORY_OPEN_REQUEST_KEY = STORAGE_PREFIX + "course-history-open-request";
    const SUBJECT_PREFERENCES_KEY = STORAGE_PREFIX + "subject-preferences";
    const ALLOWED_EXTENSION_PAGES = new Set(["taken-courses.html", "settings.html"]);

    function openExtensionPage(page) {
        const safePage = String(page || "").split(/[?#]/, 1)[0].replace(/^\/+/, "");
        if (!ALLOWED_EXTENSION_PAGES.has(safePage)) {
            return Promise.reject(new Error("Extension page is not allowed."));
        }

        return new Promise((resolve, reject) => {
            sendRuntimeMessageCompat({
                type: "SFU_HELPER_OPEN_EXTENSION_PAGE",
                page: safePage
            }, (response, error) => {
                if (error || !response?.ok) {
                    reject(error || new Error(response?.error || "Could not open extension page."));
                    return;
                }
                resolve(response);
            });
        });
    }

    const DEFAULT_SETTINGS = {
        helperEnabled: true,          // master on/off switch for all page additions
        rmpCourSysEnabled: true,      // SFU Helper on CourSys browse pages
        rmpCalendarEnabled: true,     // SFU Helper on SFU Calendar pages
        rmpOutlinesEnabled: true,     // SFU Helper on SFU Course Outlines pages
        rmpGoSfuEnabled: true,        // SFU Helper on goSFU/PeopleSoft Course Cart
        rmpMyScheduleEnabled: true,   // SFU Helper on mySchedule results
        displayMode: "rating",       // "rating", "button", or "off"
        ratingScope: "overall",      // "overall" or "course"
        scorePillsEnabled: true,      // score pills are independent from display mode
        courSysScoreSortEnabled: true, // show/hide CourSys professor score sorting controls
        courSysScoreSortScope: "overall", // overall or course scope for CourSys score sorting
        courseHoverEnabled: true,     // course R course-ranking button on/off
        courseRankScope: "overall",   // "overall" or "course" for course ranking cards and highlights
        courseRankHideUnrated: false,
        courseAiSummaryEnabled: false,
        courseProfessorHighlightEnabled: true, // soft green/red glow behind best/worst professors for a visible course
        courseProfessorHighlightLimit: 1,      // legacy setting kept fixed: glow highlights only one best and one weakest professor
        courseWarningEnabled: true,   // warn when professor is good overall but weak for this course
        courSysSubjectSearchEnabled: true, // Replace CourSys subject dropdown with searchable suggestions
        takenCoursesHideEnabled: true, // Hide CourSys rows for courses the user already took
        takenCourses: [],             // Compact normalized course codes such as CMPT225
        takenCoursesStartTerm: "",    // Starting term used by the internal Taken courses manager
        courseWatchlist: [],
        takenCourseSemesters: [],      // Semester grouped taken courses for the internal manager
        takenCourseCreditCatalog: {},  // Course -> credits database, populated by imports and optional built-in data
        theme: "auto",               // "auto", "light", or "dark"
        sfuDarkModeEnabled: false,    // Dark Reader dark mode for supported SFU pages
        cacheHours: 24,
        maxGraphqlPages: 25,
        graphqlPageSize: 20
    };

    const memoryCache = new Map();
    const derivedCache = new Map();
    let derivedCacheClearedAt = 0;
    const MEMORY_CACHE_LIMIT = 700;
    const RMP_GRAPHQL_RATE_LIMIT_COOLDOWN_MS = 2 * 60 * 1000;
    const RMP_GRAPHQL_REQUEST_SPACING_MS = 220;
    const RMP_PROFILE_BATCH_SIZE = 6;
    const RMP_RATINGS_BATCH_SIZE = 4;
    const RMP_BATCH_FLUSH_MS = 18;
    const RMP_PROFILE_CACHE_MS = 48 * 60 * 60 * 1000;
    const RMP_PROFILE_MISSING_CACHE_MS = 6 * 60 * 60 * 1000;
    const RMP_COURSE_CACHE_MS = 7 * 24 * 60 * 60 * 1000;
    const RMP_LAZY_ROOT_MARGIN = "600px 0px";
    const RMP_SKELETON_DELAY_MS = 120;
    const RMP_DISPLAY_TIMEOUT_MS = 35000;
    const RMP_RANKING_DISPLAY_TIMEOUT_MS = 60000;
    let rmpGraphqlRateLimitedUntil = 0;
    let rmpGraphqlNextAllowedAt = 0;
    let rmpGraphqlRateLimitLogged = false;
    const rmpProfessorSearchBatchState = { queue: [], timer: null, pending: new Map() };
    const rmpRatingsPageBatchState = { queue: [], timer: null, pending: new Map() };
    const rmpLazyTasks = new WeakMap();
    let rmpLazyObserver = null;

    function isRmpGraphqlRateLimited() {
        return Date.now() < rmpGraphqlRateLimitedUntil;
    }

    function getRmpGraphqlRateLimitRemainingMs() {
        return Math.max(0, rmpGraphqlRateLimitedUntil - Date.now());
    }

    function markRmpGraphqlRateLimited(reason = "rate-limit") {
        rmpGraphqlRateLimitedUntil = Math.max(rmpGraphqlRateLimitedUntil, Date.now() + RMP_GRAPHQL_RATE_LIMIT_COOLDOWN_MS);
        if (!rmpGraphqlRateLimitLogged) {
            rmpGraphqlRateLimitLogged = true;
            appendActionLog("rmp.graphql.cooldown", {
                reason,
                cooldownMs: getRmpGraphqlRateLimitRemainingMs()
            }, "warn", "rmp");
            window.setTimeout(() => { rmpGraphqlRateLimitLogged = false; }, RMP_GRAPHQL_RATE_LIMIT_COOLDOWN_MS);
        }
    }

    function makeSkippedGraphqlResponse(operationName, variables, reason = "cooldown") {
        return {
            data: null,
            errors: [{ message: reason === "cooldown" ? "RMP GraphQL cooldown active" : "RMP GraphQL skipped" }],
            sfuHelperSkipped: true,
            sfuHelperOperation: operationName,
            sfuHelperVariables: variables
        };
    }

    function waitForRmpGraphqlSlot() {
        const now = Date.now();
        const waitMs = Math.max(0, rmpGraphqlNextAllowedAt - now);
        rmpGraphqlNextAllowedAt = Math.max(now, rmpGraphqlNextAllowedAt) + RMP_GRAPHQL_REQUEST_SPACING_MS;
        if (!waitMs) return Promise.resolve();
        return new Promise((resolve) => window.setTimeout(resolve, waitMs));
    }

    function triggerRmpLazyTask(element) {
        const task = element ? rmpLazyTasks.get(element) : null;
        if (!task) return;
        rmpLazyTasks.delete(element);
        try { rmpLazyObserver?.unobserve(element); } catch {}
        Promise.resolve().then(task).catch(() => {});
    }

    function getRmpLazyObserver() {
        if (rmpLazyObserver || typeof IntersectionObserver === "undefined") return rmpLazyObserver;
        rmpLazyObserver = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
                if (entry.isIntersecting || entry.intersectionRatio > 0) triggerRmpLazyTask(entry.target);
            });
        }, { root: null, rootMargin: RMP_LAZY_ROOT_MARGIN, threshold: 0.01 });
        return rmpLazyObserver;
    }

    function runRmpTaskWhenNearViewport(element, task, options = {}) {
        if (!element || typeof task !== "function") return;
        if (options.eager || typeof IntersectionObserver === "undefined") {
            Promise.resolve().then(task).catch(() => {});
            return;
        }
        rmpLazyTasks.set(element, task);
        const activate = () => triggerRmpLazyTask(element);
        element.addEventListener("pointerenter", activate, { once: true, passive: true });
        element.addEventListener("focusin", activate, { once: true });
        element.addEventListener("click", activate, { once: true, capture: true });
        window.setTimeout(() => {
            if (!rmpLazyTasks.has(element)) return;
            const observer = getRmpLazyObserver();
            if (!observer) {
                activate();
                return;
            }
            try { observer.observe(element); } catch { activate(); }
        }, 0);
    }

    async function withRmpSkeleton(element, request, timeout = RMP_DISPLAY_TIMEOUT_MS) {
        element.setAttribute("aria-busy", "true");
        const unavailable = Symbol();
        const timer = window.setTimeout(() => {
            if (element.isConnected) element.dataset.sfuRmpSkeleton = "true";
        }, RMP_SKELETON_DELAY_MS);
        try {
            const result = await withTimeout(request, timeout, unavailable);
            if (result === unavailable) throw new Error("RMP data unavailable");
            return result;
        } finally {
            window.clearTimeout(timer);
            element.removeAttribute("aria-busy");
            if (element.dataset.sfuRmpSkeleton) globalThis.sfuRevealSkeleton?.(element);
            delete element.dataset.sfuRmpSkeleton;
            delete element.dataset.sfuRmpPlaceholder;
        }
    }

    function setMemoryCache(key, value) {
        if (memoryCache.has(key)) memoryCache.delete(key);
        memoryCache.set(key, value);
        while (memoryCache.size > MEMORY_CACHE_LIMIT) {
            const oldestKey = memoryCache.keys().next().value;
            if (oldestKey === undefined) break;
            memoryCache.delete(oldestKey);
        }
        return value;
    }

    const courSysRowInstructorLogSeen = new Set();
    const inlineInstructorForecastStates = new WeakMap();
    const inlineInstructorHistoryPromises = new Map();
    const inlineInstructorHistoryQueue = [];
    let inlineInstructorHistoryActive = 0;
    const courseHoverState = {
        target: null,
        card: null,
        openTimer: null,
        closeTimer: null,
        currentCourseCode: null,
        currentTerm: null,
        currentCampus: "",
        currentInstructorNames: [],
        ranking: null,
        requestId: 0,
        layoutHandlersInstalled: false,
        layoutFrame: 0
    };
    const courseHoverPrefetchState = {
        seen: new Set(),
        queue: [],
        active: 0,
        timer: null,
        maxCourses: 10,
        concurrency: 1
    };
    let courSysScoreSortMode = "off"; // off | desc | asc
    let courSysScoreSortTimer = null;
    let courSysScoreSortApplying = false;
    // Prevent disabled-page cleanup from repeatedly restoring/reloading CourSys DataTables.
    // A HAR showed an infinite native draw loop (length=20, start=0) caused by cleanup calling
    // clearScoreSortBridge(true) on every MutationObserver pass while the helper was off.
    let pageAdditionsRemovalState = "active"; // active | removed
    let courSysScoreSortRestoreInFlight = false;
    let courSysScoreSortPending = false;
    let courSysScoreSortNeedsRefresh = false;
    let courSysScoreSortGeneration = 0;
    let courSysScoreSortHydrating = false;
    let courSysScoreSortCompletePulse = false;
    let courSysScoreSortCompletePulseTimer = null;
    let courSysScoreSortParameterDrawTimer = null;
    let courSysDataTablesBridgePromise = null;
    let courSysTakenCourseFilterApplying = false;
    let courSysTakenCourseFilterPending = false;
    let courSysTakenCourseFilterGeneration = 0;
    let courSysTakenCourseFilterRequestKey = "";
    let courSysTakenCoursePreview = null;
    let processTableScheduleTimer = null;
    let processTableWatchdogTimer = null;
    let processTableScheduled = false;
    let processTableRunning = false;
    let processTablePending = false;
    let processTableDeferredWhileHidden = false;
    let processTableLastRunAt = 0;
    let cachedSettingsValue = null;
    let courseHistoryImportStatusTimer = null;
    let courseHistoryWidgetPlacementFrame = 0;
    const COURSE_HISTORY_IMPORT_DISMISSED_KEY = "sfu-helper-course-history-import-dismissed";

    function isCourseHistoryImportWidgetDismissed() {
        try { return window.sessionStorage?.getItem(COURSE_HISTORY_IMPORT_DISMISSED_KEY) === "1"; }
        catch (_) { return false; }
    }

    function dismissCourseHistoryImportWidget(widget = document.getElementById("sfu-course-history-import-widget")) {
        try { window.sessionStorage?.setItem(COURSE_HISTORY_IMPORT_DISMISSED_KEY, "1"); }
        catch (_) {}
        widget?.remove();
        appendActionLog("takenCourses.importCourseHistory.widgetDismissed", { url: getSafeCurrentUrl() });
    }


    function normalizeBoolean(value, fallback) {
        if (typeof value === "boolean") return value;
        if (typeof value === "string") {
            const normalized = value.trim().toLowerCase();
            if (["true", "on", "1", "yes"].includes(normalized)) return true;
            if (["false", "off", "0", "no"].includes(normalized)) return false;
        }
        return fallback;
    }

    function getCourseCodeInputForSettings(value) {
        if (value && typeof value === "object") {
            return value.course || value.code || value.courseCode || value.id || value.name || "";
        }
        return value;
    }

    function normalizeCourseCodeForSettings(value) {
        const match = String(getCourseCodeInputForSettings(value) || "").match(/\b([A-Z]{2,5})[\s._-]*([0-9]{3}[A-Z]?)(?![0-9])\b/i);
        if (!match) return null;
        return `${match[1]}${match[2]}`.toUpperCase();
    }

    function formatCourseCodeForSettings(value) {
        const normalized = normalizeCourseCodeForSettings(value);
        if (!normalized) return String(value || "").trim().toUpperCase();
        const match = normalized.match(/^([A-Z]{2,5})([0-9]{3}[A-Z]?)$/);
        return match ? `${match[1]} ${match[2]}` : normalized;
    }

    function extractCourseCodesForSettings(text) {
        const found = [];
        const pattern = /\b([A-Z]{2,5})[\s._-]*([0-9]{3}[A-Z]?)(?![0-9])\b/gi;
        let match;
        while ((match = pattern.exec(String(text || "")))) {
            const normalized = normalizeCourseCodeForSettings(`${match[1]}${match[2]}`);
            if (normalized && !found.includes(normalized)) found.push(normalized);
        }
        return found;
    }

    function normalizeCourseListForSettings(value) {
        const raw = Array.isArray(value) ? value : extractCourseCodesForSettings(value);
        const normalized = [];
        raw.forEach((item) => {
            const course = normalizeCourseCodeForSettings(item);
            if (course && !normalized.includes(course)) normalized.push(course);
        });
        return normalized.sort((a, b) => formatCourseCodeForSettings(a).localeCompare(formatCourseCodeForSettings(b)));
    }

    function normalizePlainTextForSettings(value) {
        return String(value ?? "").replace(/\u00a0/g, " ").replace(/&nbsp;/gi, " ").replace(/\s+/g, " ").trim();
    }

    function normalizeGradeForSettings(value) {
        const grade = normalizePlainTextForSettings(value).toUpperCase();
        if (!grade || grade === "N/A" || grade === "NONE") return "";
        return grade.slice(0, 24);
    }

    function normalizeStatusForSettings(value) {
        const raw = normalizePlainTextForSettings(value);
        if (!raw) return "";
        const compact = raw.toLowerCase().replace(/[\s_-]+/g, " ").trim();
        if (["taken", "complete", "completed", "graded", "enrolled"].includes(compact)) return "Taken";
        if (["planned", "plan", "future"].includes(compact)) return "Planned";
        if (["transfer", "transferred", "transfer credit", "transfer credits"].includes(compact)) return "Transfer";
        if (["in progress", "progress", "current", "currently taking"].includes(compact)) return "In Progress";
        return raw.slice(0, 40);
    }

    function normalizeCreditsForSettings(value) {
        if (value === null || value === undefined || value === "") return null;
        const text = String(value).replace(/,/g, ".").replace(/[^0-9.]/g, "");
        if (!text) return null;
        const credits = Number(text);
        if (!Number.isFinite(credits) || credits <= 0) return null;
        return Math.round(credits * 100) / 100;
    }

    function normalizeCourseCreditCatalogForSettings(value = {}) {
        const catalog = {};
        const addEntries = (source) => {
            if (!source || typeof source !== "object") return;
            Object.entries(source).forEach(([rawCourse, rawCredits]) => {
                const course = normalizeCourseCodeForSettings(rawCourse);
                const credits = normalizeCreditsForSettings(rawCredits);
                if (course && credits !== null) catalog[course] = credits;
            });
        };
        addEntries(typeof window !== "undefined" ? (window.SFU_COURSE_CREDITS || window.SFU_COURSE_CREDIT_CATALOG) : null);
        addEntries(value);
        return catalog;
    }

    function getCreditsFromCatalogForSettings(course, catalog = {}) {
        const normalized = normalizeCourseCodeForSettings(course);
        if (!normalized) return null;
        return normalizeCreditsForSettings(catalog[normalized]);
    }

    function normalizeTakenCourseRecordForSettings(item, catalog = {}) {
        const course = normalizeCourseCodeForSettings(item);
        if (!course) return null;
        const record = item && typeof item === "object" ? item : {};
        const explicitCredits = normalizeCreditsForSettings(record.credits ?? record.units ?? record.creditHours);
        const catalogCredits = getCreditsFromCatalogForSettings(course, catalog);
        return {
            ...record,
            course,
            grade: normalizeGradeForSettings(record.grade ?? record.letterGrade ?? record.mark),
            credits: explicitCredits !== null ? explicitCredits : catalogCredits,
            status: normalizeStatusForSettings(record.status),
            source: normalizeStatusForSettings(record.source),
            updatedAt: normalizeStatusForSettings(record.updatedAt)
        };
    }

    function normalizeTakenCourseRecordsForSettings(value, catalog = {}) {
        const raw = Array.isArray(value) ? value : [];
        const map = new Map();
        raw.forEach((item) => {
            const record = normalizeTakenCourseRecordForSettings(item, catalog);
            if (!record) return;
            const existing = map.get(record.course) || { course: record.course, grade: "", credits: null, status: "", source: "", updatedAt: "" };
            map.set(record.course, {
                ...existing, ...record,
                course: record.course,
                grade: record.grade || existing.grade || "",
                credits: record.credits !== null ? record.credits : (existing.credits !== null ? existing.credits : getCreditsFromCatalogForSettings(record.course, catalog)),
                status: record.status || existing.status || "",
                source: record.source || existing.source || "",
                updatedAt: record.updatedAt || existing.updatedAt || ""
            });
        });
        return Array.from(map.values()).sort((a, b) => formatCourseCodeForSettings(a.course).localeCompare(formatCourseCodeForSettings(b.course), undefined, { numeric: true }));
    }

    function extractCreditCatalogFromSemestersForSettings(semesters = []) {
        const catalog = {};
        semesters.forEach((semester) => {
            (semester.courseRecords || []).forEach((record) => {
                const course = normalizeCourseCodeForSettings(record.course);
                const credits = normalizeCreditsForSettings(record.credits);
                if (course && credits !== null) catalog[course] = credits;
            });
        });
        return catalog;
    }

    function normalizeTakenCourseSemestersForSettings(value, catalog = {}) {
        const raw = Array.isArray(value) ? value : [];
        const used = new Set();
        const semesters = [];

        raw.forEach((item, index) => {
            if (!item || typeof item !== "object") return;
            const termId = String(item.termId || item.id || item.term || `custom-${index + 1}`).trim().toLowerCase();
            if (!termId || used.has(termId)) return;

            const courseObjects = Array.isArray(item.courses) ? item.courses.filter((course) => course && typeof course === "object") : [];
            const baseCourses = normalizeCourseListForSettings(item.courses || []);
            const explicitRecords = normalizeTakenCourseRecordsForSettings([
                ...courseObjects,
                ...(Array.isArray(item.courseRecords) ? item.courseRecords : []),
                ...(Array.isArray(item.courseDetails) ? item.courseDetails : []),
                ...(Array.isArray(item.items) ? item.items : [])
            ], catalog);
            const courses = normalizeCourseListForSettings([
                ...baseCourses,
                ...explicitRecords.map((record) => record.course)
            ]);
            const courseRecords = normalizeTakenCourseRecordsForSettings([
                ...courses.map((course) => ({ course, credits: getCreditsFromCatalogForSettings(course, catalog) })),
                ...explicitRecords
            ], catalog);
            const label = String(item.label || termId).trim();
            semesters.push({ termId, label, courses, courseRecords });
            used.add(termId);
        });

        return semesters;
    }

    function getTakenCoursesFromSettingsValue(value = {}) {
        const catalog = normalizeCourseCreditCatalogForSettings(value.takenCourseCreditCatalog || value.courseCreditCatalog || {});
        const semesters = normalizeTakenCourseSemestersForSettings(value.takenCourseSemesters, catalog);
        return normalizeCourseListForSettings([
            ...normalizeCourseListForSettings(value.takenCourses),
            ...semesters.flatMap((semester) => [
                ...(semester.courses || []),
                ...(semester.courseRecords || []).map((record) => record.course)
            ])
        ]);
    }

    function normalizeSettings(value = {}) {
        const merged = { ...DEFAULT_SETTINGS, ...(value || {}) };
        delete merged.courseHoverLimit; // v3.7.1+: Course R always shows up to five ranked professors.

        if (!["rating", "button", "off"].includes(merged.displayMode)) merged.displayMode = DEFAULT_SETTINGS.displayMode;
        if (!["overall", "course"].includes(merged.ratingScope)) merged.ratingScope = DEFAULT_SETTINGS.ratingScope;
        if (!["overall", "course"].includes(merged.courseRankScope)) merged.courseRankScope = DEFAULT_SETTINGS.courseRankScope;
        merged.courseProfessorHighlightLimit = 1;
        // Legacy alias: CourSys professor sort now uses the same source as Ratings source.
        merged.courSysScoreSortScope = merged.ratingScope;
        if (!["auto", "light", "dark"].includes(merged.theme)) merged.theme = DEFAULT_SETTINGS.theme;

        const baseCreditCatalog = normalizeCourseCreditCatalogForSettings(merged.takenCourseCreditCatalog || merged.courseCreditCatalog || {});
        const normalizedSemesters = normalizeTakenCourseSemestersForSettings(merged.takenCourseSemesters, baseCreditCatalog);
        const takenCourseCreditCatalog = normalizeCourseCreditCatalogForSettings({
            ...baseCreditCatalog,
            ...extractCreditCatalogFromSemestersForSettings(normalizedSemesters)
        });

        return {
            helperEnabled: normalizeBoolean(merged.helperEnabled, DEFAULT_SETTINGS.helperEnabled),
            rmpCourSysEnabled: normalizeBoolean(merged.rmpCourSysEnabled, DEFAULT_SETTINGS.rmpCourSysEnabled),
            rmpCalendarEnabled: normalizeBoolean(merged.rmpCalendarEnabled, DEFAULT_SETTINGS.rmpCalendarEnabled),
            rmpOutlinesEnabled: normalizeBoolean(merged.rmpOutlinesEnabled, DEFAULT_SETTINGS.rmpOutlinesEnabled),
            rmpGoSfuEnabled: normalizeBoolean(merged.rmpGoSfuEnabled, DEFAULT_SETTINGS.rmpGoSfuEnabled),
            rmpMyScheduleEnabled: normalizeBoolean(merged.rmpMyScheduleEnabled, DEFAULT_SETTINGS.rmpMyScheduleEnabled),
            displayMode: merged.displayMode,
            ratingScope: merged.ratingScope,
            scorePillsEnabled: normalizeBoolean(merged.scorePillsEnabled, DEFAULT_SETTINGS.scorePillsEnabled),
            courSysScoreSortEnabled: normalizeBoolean(merged.courSysScoreSortEnabled, DEFAULT_SETTINGS.courSysScoreSortEnabled),
            courSysScoreSortScope: merged.courSysScoreSortScope,
            courseHoverEnabled: normalizeBoolean(merged.courseHoverEnabled, DEFAULT_SETTINGS.courseHoverEnabled),
            courseRankScope: merged.courseRankScope,
            courseAiSummaryEnabled: normalizeBoolean(merged.courseAiSummaryEnabled, false),
            courseRankHideUnrated: normalizeBoolean(merged.courseRankHideUnrated, DEFAULT_SETTINGS.courseRankHideUnrated),
            courseProfessorHighlightEnabled: normalizeBoolean(merged.courseProfessorHighlightEnabled, DEFAULT_SETTINGS.courseProfessorHighlightEnabled),
            courseProfessorHighlightLimit: 1,
            courseWarningEnabled: normalizeBoolean(merged.courseWarningEnabled, DEFAULT_SETTINGS.courseWarningEnabled),
            courSysSubjectSearchEnabled: normalizeBoolean(merged.courSysSubjectSearchEnabled, DEFAULT_SETTINGS.courSysSubjectSearchEnabled),
            takenCoursesHideEnabled: normalizeBoolean(merged.takenCoursesHideEnabled, DEFAULT_SETTINGS.takenCoursesHideEnabled),
            sfuDarkModeEnabled: normalizeBoolean(merged.sfuDarkModeEnabled, DEFAULT_SETTINGS.sfuDarkModeEnabled),
            courseWatchlist: normalizeCourseListForSettings(merged.courseWatchlist),
            takenCourses: getTakenCoursesFromSettingsValue({ ...merged, takenCourseSemesters: normalizedSemesters, takenCourseCreditCatalog }),
            takenCoursesStartTerm: String(merged.takenCoursesStartTerm || DEFAULT_SETTINGS.takenCoursesStartTerm).trim().toLowerCase(),
            takenCourseSemesters: normalizeTakenCourseSemestersForSettings(normalizedSemesters, takenCourseCreditCatalog),
            takenCourseCreditCatalog,
            takenCourseDetails: merged.takenCourseDetails && typeof merged.takenCourseDetails === "object" ? merged.takenCourseDetails : {},
            theme: merged.theme,
            cacheHours: Number(merged.cacheHours) > 0 ? Number(merged.cacheHours) : DEFAULT_SETTINGS.cacheHours,
            maxGraphqlPages: Number(merged.maxGraphqlPages) > 0 ? Number(merged.maxGraphqlPages) : DEFAULT_SETTINGS.maxGraphqlPages,
            graphqlPageSize: Number(merged.graphqlPageSize) > 0 ? Number(merged.graphqlPageSize) : DEFAULT_SETTINGS.graphqlPageSize
        };
    }

    function loadSettings() {
        if (!cachedSettingsValue) cachedSettingsValue = normalizeSettings(initialSettings);
        return cachedSettingsValue;
    }

    function saveSettings(settings, options = {}) {
        const normalized = normalizeSettings(settings);
        cachedSettingsValue = normalized;
        if (options.sync !== false) {
            SFUSettingsStorage.set({ [SETTINGS_STORAGE_KEY]: normalized }).catch(() => {});
        }
    }

    function settingsValueEquals(a, b) {
        if (a === b) return true;
        if (Array.isArray(a) || Array.isArray(b) || (a && typeof a === "object") || (b && typeof b === "object")) {
            try {
                return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
            } catch {
                return false;
            }
        }
        return a === b;
    }

    function getChangedSettingsKeys(before, after) {
        const normalizedBefore = normalizeSettings(before);
        const normalizedAfter = normalizeSettings(after);
        return Object.keys(DEFAULT_SETTINGS).filter((key) => !settingsValueEquals(normalizedBefore[key], normalizedAfter[key]));
    }

    function getSettingControlValue(settings, controlName) {
        const normalized = normalizeSettings(settings);
        if ([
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
            "takenCoursesHideEnabled",
            "sfuDarkModeEnabled"
        ].includes(controlName)) {
            return normalized[controlName] ? "on" : "off";
        }
        if (controlName === "courSysScoreSortScope") return String(normalized.ratingScope || "overall");
        return String(normalized[controlName] ?? "");
    }

    function renderSettingsMenuControls(settings = loadSettings()) {
        processCourSysHideTakenControl(settings);
        document.querySelectorAll(".sfu-rmp-segment[data-sfu-rmp-control]").forEach((segment) => {
            const controlName = segment.dataset.sfuRmpControl;
            const value = getSettingControlValue(settings, controlName);
            segment.querySelectorAll("button[data-value]").forEach((button) => {
                button.classList.toggle("active", String(button.dataset.value) === value);
                button.setAttribute("aria-pressed", String(button.dataset.value) === value ? "true" : "false");
            });
        });

        const takenStatus = document.getElementById("sfu-taken-courses-status");
        if (takenStatus) {
            const count = normalizeCourseListForSettings(settings.takenCourses).length;
            takenStatus.innerHTML = `<strong>${count}</strong> course${count === 1 ? "" : "s"} saved. Manage the list from the extension popup.`;
        }
    }

    function applySettingsUpdate(nextSettings) {
        const before = loadSettings();
        const openCardState = courseHoverState.card && !courseHoverState.card.hidden
            ? { target: courseHoverState.target, courseCode: courseHoverState.currentCourseCode }
            : null;
        const after = normalizeSettings({ ...before, ...(nextSettings || {}) });
        const changedKeys = getChangedSettingsKeys(before, after);

        saveSettings(after, { sync: false });
        renderSettingsMenuControls(after);
        window.SFUCalendarPrerequisites?.refresh(after, Boolean(after.helperEnabled && after.rmpCalendarEnabled));
        const historyChanged = changedKeys.some(key=>/^takenCourse/.test(key));
        if (historyChanged || changedKeys.includes("courseWatchlist")) {
            const planner = openCardState && courseHoverState.card.querySelector('[data-course-card-section="planner"]');
            if (planner) renderCoursePlan(planner, openCardState.courseCode);
            if (!historyChanged && changedKeys.length === 1) return changedKeys;
        }
        if (historyChanged) {
            if (openCardState) window.SFUPrerequisiteTree?.refresh(courseHoverState.card, after);
            document.querySelectorAll(".sfu-course-r-pill").forEach(pill=>getCoursePrerequisites(pill.dataset.sfuCourseRankCourse,pill).then(data=>paintPrerequisiteBadge(pill,window.SFUPrerequisites.evaluate(data.text,loadSettings()))));
            if (courseHoverState.card && !courseHoverState.card.hidden) updateCoursePrerequisiteSummary(courseHoverState.card,courseHoverState.currentCourseCode);
        }

        if (!changedKeys.length) {
            lockAllHelperPillPaint(document);
            return changedKeys;
        }

        appendActionLog("settings.updated", { changed: changedKeys });

        if (changedKeys.includes("courseAiSummaryEnabled")) {
            const { card, target } = courseHoverState;
            card?.toggleAttribute("data-show-ai-summary", after.courseAiSummaryEnabled);
            if (openCardState) positionCourseHoverCard(target, card);
            if (changedKeys.length === 1) return changedKeys;
        }

        if (changedKeys.length === 1 && changedKeys[0] === "courseRankHideUnrated") {
            if (openCardState && courseHoverState.ranking && !courseHoverState.card.querySelector(".sfu-rmp-scope-skeleton")) {
                const { card, ranking } = courseHoverState;
                renderCourseHoverRanking(card, openCardState.courseCode, ranking);
                positionCourseHoverCard(openCardState.target, card);
            }
            return changedKeys;
        }

        if (changedKeys.every(key => key === "courseRankScope" || key === "courseProfessorHighlightEnabled")) {
            if (changedKeys.includes("courseRankScope")) refreshOpenCourseRankingCard();
            refreshCourseProfessorHighlightsOnPage();
            return changedKeys;
        }

        if (inCoursePanel) {
            applyTheme();
            updatePanelSelection(panelSelection, true);
            return changedKeys;
        }

        const scoreSortOnlyKeys = new Set(["courSysScoreSortEnabled"]);
        const takenCoursesOnlyKeys = new Set(["takenCoursesHideEnabled", "takenCourses", "takenCoursesStartTerm", "takenCourseSemesters", "takenCourseCreditCatalog"]);
        if (changedKeys.every((key) => takenCoursesOnlyKeys.has(key))) {
            applyTakenCourseVisibility();
            updateScanStatus();
            lockAllHelperPillPaint(document);
            return changedKeys;
        }

        if (changedKeys.every((key) => scoreSortOnlyKeys.has(key))) {
            if (changedKeys.includes("courSysScoreSortEnabled") && !after.courSysScoreSortEnabled) {
                resetCourSysScoreSortForNativeSort().finally(() => removeCourSysScoreSortControl()).catch(() => removeCourSysScoreSortControl());
                return changedKeys;
            }

            ensureCourSysScoreSortControl();
            updateCourSysScoreSortControl();
            lockAllHelperPillPaint(document);
            return changedKeys;
        }

        if (changedKeys.length === 1 && changedKeys[0] === "theme") {
            applyTheme();
        } else if (changedKeys.includes("ratingScope") && changedKeys.every((key) => key === "ratingScope" || key === "courSysScoreSortScope")) {
            refreshRatingSourceWithoutDroppingScoreSort({ startSortIfOff: false });
        } else {
            resetRenderedCells();
            window.setTimeout(() => {
                processTable();
                ensureCourSysScoreSortControl();
                if (changedKeys.includes("ratingScope") && after.courSysScoreSortEnabled && courSysScoreSortMode !== "off") {
                    courSysScoreSortNeedsRefresh = true;
                    applyCourSysScoreSort();
                }
            }, 0);
            if (openCardState?.courseCode && after.helperEnabled && after.courseHoverEnabled && isRmpEnabledForCurrentPage()) {
                window.setTimeout(() => {
                    const target = document.querySelector(`[data-sfu-course-rank-course="${openCardState.courseCode}"]`) || openCardState.target;
                    if (target) showCourseHoverCard(target, openCardState.courseCode);
                }, 0);
            }
        }

        window.setTimeout(() => lockAllHelperPillPaint(document), 80);
        return changedKeys;
    }

    function cleanText(text) {
        return String(text || "")
            .replace(/\u00a0/g, " ")
            .replace(/\s+/g, " ")
            .trim();
    }

    function escapeHtml(value) {
        return String(value ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function sanitizeHtmlFragment(value) {
        const template = document.createElement("template");
        template.innerHTML = String(value ?? "");
        template.content.querySelectorAll("script, style, iframe, object, embed, link, meta, base").forEach((node) => node.remove());
        template.content.querySelectorAll("*").forEach((element) => {
            Array.from(element.attributes || []).forEach((attribute) => {
                const name = attribute.name.toLowerCase();
                const attrValue = String(attribute.value || "").trim();
                if (name.startsWith("on")) {
                    element.removeAttribute(attribute.name);
                    return;
                }
                if (["href", "src", "xlink:href", "formaction"].includes(name) && /^javascript:/i.test(attrValue)) {
                    element.removeAttribute(attribute.name);
                }
            });
        });
        return template.innerHTML;
    }

    function stripInstructorArtifacts(text) {
        return cleanText(String(text || "")
            .replace(/<br\s*\/?\s*>/gi, "\n")
            .replace(/★\s*\??[0-5](?:\.\d+)?\s*D\s*\??[0-5](?:\.\d+)?(?:\s*N\s*\d+)?/gi, " ")
            .replace(/\b[A-Z]{2,5}\s*\d{3}[A-Z]?\s*:\s*no\s+data\b/gi, " ")
            .replace(/\b(?:CD|RMP|score|no\s+data)\b/gi, " ")
            .replace(/\b\d{1,3}\s*\/\s*100\b/gi, " ")
            .replace(/⚠\s*course/gi, " ")
            .replace(/⚠/g, " ")
            .replace(/\uFE0E/g, " ")
            .replace(/\b\d{1,3}\b(?=\s*(?:$|[;|/]|Burnaby|Surrey|Vancouver|Harbour|Off-campus|Campus))/gi, " ")
            .replace(/\s+/g, " "));
    }

    function getInstructorTextFromCell(cell) {
        if (!cell) return "";

        const renderedNames = Array.from(cell.querySelectorAll?.(".sfu-rmp-name") || [])
            .map((node) => cleanText(node.textContent || ""))
            .filter(Boolean);
        if (renderedNames.length) return renderedNames.join("\n");

        try {
            const clone = cell.cloneNode(true);
            clone.querySelectorAll?.([
                ".sfu-rmp-rating-badge",
                ".sfu-rmp-score-pill",
                ".sfu-rmp-course-warning-pill",
                ".sfu-rmp-metrics-line",
                ".sfu-cd-pill",
                ".sfu-course-r-pill",
                ".sfu-instructor-prediction"
            ].join(",")).forEach((node) => node.remove());

            clone.querySelectorAll?.(".sfu-rmp-prof-wrapper").forEach((wrapper) => {
                const name = cleanText(wrapper.querySelector?.(".sfu-rmp-name")?.textContent || wrapper.dataset?.sfuRmpRawName || wrapper.textContent || "");
                wrapper.replaceWith(document.createTextNode(name));
            });

            return cleanText(clone.innerText || clone.textContent || "");
        } catch {
            return cleanText(cell.innerText || cell.textContent || "");
        }
    }

    function canonicalizeInstructorName(name) {
        let cleaned = stripInstructorArtifacts(name)
            .replace(/^\s*\d+\.\s*/, "")
            .replace(/\b(instructor|instructors)\b:?/ig, " ")
            .replace(/\s+/g, " ")
            .trim();

        if (!cleaned) return "";

        if (cleaned.includes(",")) {
            const [lastPart, ...restParts] = cleaned.split(",");
            const last = cleanText(lastPart);
            const first = cleanText(restParts.join(" "));
            if (first && last) return cleanText(`${first} ${last}`);
        }

        return cleaned;
    }

    function stripAccents(text) {
        return String(text || "")
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "");
    }

    function removeParentheses(text) {
        return String(text || "").replace(/\([^)]*\)/g, " ");
    }

    function normalizeForTokens(text) {
        return stripAccents(text)
            .toLowerCase()
            .replace(/\([^)]*\)/g, " ")
            .replace(/[^a-z0-9\s]/g, " ")
            .replace(/\b[a-z]\b/g, " ")
            .replace(/\s+/g, " ")
            .trim();
    }

    function getTokens(text) {
        return normalizeForTokens(text)
            .split(" ")
            .filter((token) => token.length >= 2);
    }

    function unique(values) {
        return Array.from(new Set(values.map(cleanText).filter(Boolean)));
    }

    function numberOrNull(value) {
        return SFURatings.number(value);
    }

    function safeBtoa(value) {
        return btoa(unescape(encodeURIComponent(value)));
    }

    function teacherGlobalIdFromLegacyId(legacyId) {
        return legacyId ? safeBtoa(`Teacher-${legacyId}`) : null;
    }

    function parseProfessorIdFromUrl(url) {
        const match = String(url || "").match(/\/professor\/(\d+)/);
        return match ? match[1] : null;
    }

    function profileUrlFromLegacyId(legacyId) {
        return `https://www.ratemyprofessors.com/professor/${legacyId}`;
    }

    function getSearchUrl(query, schoolId = SCHOOL_ID) {
        return `https://www.ratemyprofessors.com/search/professors/${schoolId || SCHOOL_ID}?q=${encodeURIComponent(query)}`;
    }

    function getCacheMaxAgeMs(key, data, overrideMs = null) {
        if (data?.complete === false && /^(?:course-stats|course-ratings)-/.test(key)) return 20 * 60_000;
        if (Number.isFinite(Number(overrideMs)) && Number(overrideMs) > 0) return Number(overrideMs);
        const normalizedKey = String(key || "");
        if (/^professor-v/i.test(normalizedKey)) {
            return data && (data.id || data.legacyId) ? RMP_PROFILE_CACHE_MS : RMP_PROFILE_MISSING_CACHE_MS;
        }
        if (/^(?:course-stats|course-ratings|all-ratings)-/i.test(normalizedKey)) return RMP_COURSE_CACHE_MS;
        return loadSettings().cacheHours * 60 * 60 * 1000;
    }

    function cacheGet(key, maxAgeOverrideMs = null) {
        const entry = derivedCache.get(key);
        if (!entry) return null;
        if (Date.now() - entry.savedAt > getCacheMaxAgeMs(key, entry.data, maxAgeOverrideMs)) {
            derivedCache.delete(key);
            return null;
        }
        return entry.data;
    }

    function cacheSet(key, data, savedAt = Date.now()) {
        if (savedAt <= derivedCacheClearedAt || savedAt < (derivedCache.get(key)?.savedAt || 0)) return;
        derivedCache.delete(key);
        derivedCache.set(key, { savedAt, data });
        if (derivedCache.size > MEMORY_CACHE_LIMIT) derivedCache.delete(derivedCache.keys().next().value);
    }

    async function sharedCacheGet(key, maxAgeOverrideMs = null) {
        try {
            const response = await chrome.runtime.sendMessage({ type: "SFU_DERIVED_CACHE_GET", key });
            const entry = response?.ok && response.entry;
            if (!entry || entry.savedAt <= derivedCacheClearedAt
                || Date.now() - entry.savedAt >= getCacheMaxAgeMs(key, entry.data, maxAgeOverrideMs)) return null;
            if (!cacheGet(key, maxAgeOverrideMs)) cacheSet(key, entry.data, entry.savedAt);
            return entry.data;
        } catch {
            return null;
        }
    }

    async function sharedCacheSet(key, data, startedAt) {
        if (startedAt <= derivedCacheClearedAt) return;
        await chrome.runtime.sendMessage({ type: "SFU_DERIVED_CACHE_PUT", key, data, startedAt }).catch(() => {});
    }

    function releaseMemoryRequest(key, promise) {
        const release = () => {
            if (memoryCache.get(key) === promise) memoryCache.delete(key);
        };
        promise.then(release, release);
    }

    function getSafeCurrentUrl() {
        try {
            const url = new URL(location.href);
            const sensitive = /token|key|pass|password|auth|session|sid|jwt|secret|code/i;
            for (const key of Array.from(url.searchParams.keys())) {
                if (sensitive.test(key)) url.searchParams.set(key, "[redacted]");
            }
            return url.href.slice(0, 700);
        } catch {
            return String(location.href || "").slice(0, 700);
        }
    }

    function getCurrentPageType() {
        try {
            const host = String(location.hostname || "").toLowerCase();
            const path = String(location.pathname || "").toLowerCase();

            if (host === "coursys.sfu.ca" || document.querySelector("#courses")) return "coursys";
            if (typeof isMySchedulePage === "function" && isMySchedulePage()) return "myschedule";
            if (/^(sims\.erp\.sfu\.ca|go\.sfu\.ca)$/i.test(host)) return "gosfu";
            if (typeof isCourseOutlinePage === "function" && isCourseOutlinePage()) return "outlines";
            if (typeof isCalendarPage === "function" && isCalendarPage()) return "calendar";
            if (host.includes("sfu.ca") && path.includes("calendar")) return "calendar";
            if (host.includes("sfu.ca") && path.includes("outlines")) return "outlines";
            return host || "unknown";
        } catch {
            return "unknown";
        }
    }


    function getTakenCourseImportTermLabel(termId) {
        const match = String(termId || "").match(/^(\d{4})-(spring|summer|fall)$/i);
        if (!match) return cleanText(termId || "Semester") || "Semester";
        const labels = { spring: "Spring", summer: "Summer", fall: "Fall" };
        return `${labels[match[2].toLowerCase()] || match[2]} ${match[1]}`;
    }

    function getTakenCourseImportTermSortValue(termId) {
        const match = String(termId || "").match(/^(\d{4})-(spring|summer|fall)$/i);
        if (!match) return Number.MAX_SAFE_INTEGER;
        const order = { spring: 0, summer: 1, fall: 2 };
        return (Number(match[1]) * 3) + (order[match[2].toLowerCase()] ?? 99);
    }

    function compareTakenCourseImportTerms(a, b) {
        return getTakenCourseImportTermSortValue(a) - getTakenCourseImportTermSortValue(b) || String(a || "").localeCompare(String(b || ""));
    }

    function parseTakenCourseImportTerm(text) {
        const match = cleanText(text).match(/\b(20\d{2})\s+(Spring|Summer|Fall)\b/i);
        if (!match) return "";
        return `${match[1]}-${match[2].toLowerCase()}`;
    }

    let courseHistoryOpenRequestCheckInFlight = false;
    let lastCourseHistoryOpenRequestCheckAt = 0;

    async function clearCourseHistoryOpenRequest() {
        try { await SFUSettingsStorage.remove(COURSE_HISTORY_OPEN_REQUEST_KEY); } catch {}
    }

    function findCourseHistoryActionControl() {
        const exact = document.getElementById("DERIVED_SSSACA2_SSS_ACAD_HISTORY")
            || document.querySelector("[name='DERIVED_SSSACA2_SSS_ACAD_HISTORY']")
            || document.querySelector("[id*='SSS_ACAD_HISTORY'], [name*='SSS_ACAD_HISTORY']");
        if (exact) return exact;
        return Array.from(document.querySelectorAll("a,button,input[type='button'],input[type='submit']")).find((node) => {
            const text = `${node.textContent || ""} ${node.getAttribute?.("value") || ""} ${node.getAttribute?.("title") || ""}`;
            return /(?:my\s+)?course\s+history|academic\s+history/i.test(text);
        }) || null;
    }

    async function maybeOpenRequestedCourseHistory() {
        if (courseHistoryOpenRequestCheckInFlight) return;
        const now = Date.now();
        if (now - lastCourseHistoryOpenRequestCheckAt < 900) return;
        lastCourseHistoryOpenRequestCheckAt = now;
        const host = String(location.hostname || "").toLowerCase();
        if (!/^(sims\.erp\.sfu\.ca|go\.sfu\.ca)$/i.test(host)) return;
        courseHistoryOpenRequestCheckInFlight = true;
        try {
            const result = await SFUSettingsStorage.get(COURSE_HISTORY_OPEN_REQUEST_KEY);
            const request = result?.[COURSE_HISTORY_OPEN_REQUEST_KEY];
            const requestedAt = Number(request?.requestedAt || 0);
            if (!requestedAt || now - requestedAt > 15 * 60 * 1000) {
                if (requestedAt) await clearCourseHistoryOpenRequest();
                return;
            }
            if (isCourseHistoryImportPage()) {
                await clearCourseHistoryOpenRequest();
                return;
            }

            const actionControl = findCourseHistoryActionControl();
            const actionHref = String(actionControl?.getAttribute?.("href") || actionControl?.getAttribute?.("formaction") || "").trim();
            const inlineHandler = String(actionControl?.getAttribute?.("onclick") || "").trim();
            const requiresPeopleSoftBridge = !actionControl
                || /^javascript:/i.test(actionHref)
                || /submitAction_win0/i.test(inlineHandler)
                || /DERIVED_SSSACA2_SSS_ACAD_HISTORY/i.test(actionHref);

            if (actionControl && !requiresPeopleSoftBridge) {
                if (document.documentElement.dataset.sfuCourseHistoryOpening === "true") return;
                document.documentElement.dataset.sfuCourseHistoryOpening = "true";
                actionControl.click();
                window.setTimeout(() => {
                    delete document.documentElement.dataset.sfuCourseHistoryOpening;
                }, 4000);
                appendActionLog("takenCourses.openCourseHistory.controlClick", { url: getSafeCurrentUrl() });
                return;
            }

            // Never execute PeopleSoft's javascript: link. SFU's CSP blocks javascript:
            // navigation, so ask the pre-registered MAIN-world bridge to call the
            // already-loaded PeopleSoft function directly instead. Data attributes are
            // used because they are safely shared between isolated and MAIN worlds.
            document.documentElement.dataset.sfuHelperCourseHistoryRequestedAt = String(requestedAt);
            document.dispatchEvent(new Event("sfu-helper-open-course-history"));
            appendActionLog("takenCourses.openCourseHistory.bridgeRequest", {
                controlFound: Boolean(actionControl),
                blockedJavascriptNavigation: /^javascript:/i.test(actionHref),
                url: getSafeCurrentUrl()
            });
        } catch {
            // Preserve the request so it can continue after SFU authentication.
        } finally {
            courseHistoryOpenRequestCheckInFlight = false;
        }
    }

    document.addEventListener("sfu-helper-course-history-opened", () => {
        clearCourseHistoryOpenRequest().catch(() => {});
        appendActionLog("takenCourses.openCourseHistory.submitAction", { url: getSafeCurrentUrl() });
    });

    function isCourseHistoryImportPage() {
        try {
            const host = String(location.hostname || "").toLowerCase();
            if (!/^(sims\.erp\.sfu\.ca|go\.sfu\.ca)$/i.test(host)) return false;
            return Boolean(document.querySelector("tr[id^='trCRSE_HIST'], [id^='CRSE_NAME$'], [id*='CRSE_NAME$']"));
        } catch {
            return false;
        }
    }

    function getCourseHistoryImportRows() {
        const explicitRows = Array.from(document.querySelectorAll("tr[id^='trCRSE_HIST']"));
        if (explicitRows.length) return explicitRows;

        const byClosestRow = new Set();
        document.querySelectorAll("[id^='CRSE_NAME$'], [id*='CRSE_NAME$']").forEach((node) => {
            const row = node.closest("tr");
            if (row) byClosestRow.add(row);
        });
        return Array.from(byClosestRow);
    }

    function getCourseHistoryImportCourseFromRow(row) {
        if (!row) return null;
        const direct = row.querySelector("[id^='CRSE_NAME$'], [id*='CRSE_NAME$']");
        return normalizeCourseCodeForSettings(direct?.textContent || row.textContent || "");
    }

    function getCourseHistoryImportTermFromRow(row) {
        if (!row) return "";
        const direct = row.querySelector("[id^='CRSE_TERM$'], [id*='CRSE_TERM$']");
        return parseTakenCourseImportTerm(direct?.textContent || row.textContent || "");
    }

    function getCourseHistoryImportGradeFromRow(row) {
        if (!row) return "";
        const gradeNode = row.querySelector("[id^='DERIVED_SSS_HST_SSR_GRADE_LONG$'], [id*='SSR_GRADE_LONG$']");
        return normalizeGradeForSettings(gradeNode?.textContent || "");
    }

    function getCourseHistoryImportCreditsFromRow(row) {
        if (!row) return null;
        const direct = row.querySelector("[id^='CRSE_UNITS$'], [id*='CRSE_UNITS$']");
        return normalizeCreditsForSettings(direct?.textContent || "");
    }

    function getCourseHistoryImportStatusFromRow(row) {
        if (!row) return "";
        const statusImage = row.querySelector("[id^='CRSE_STATUS$'] img[alt], [id*='CRSE_STATUS$'] img[alt]") || row.querySelector("img[alt='In Progress'], img[alt='Transferred'], img[alt='Transfer'], img[alt='Taken']");
        const status = normalizeStatusForSettings(statusImage?.getAttribute("alt") || "");
        if (status) return status;
        return getCourseHistoryImportGradeFromRow(row) ? "Taken" : "";
    }

    function getCourseHistoryImportEntries() {
        const rows = getCourseHistoryImportRows();
        const seen = new Set();
        const entries = [];

        rows.forEach((row) => {
            const course = getCourseHistoryImportCourseFromRow(row);
            const termId = getCourseHistoryImportTermFromRow(row);
            if (!course || !termId) return;

            const key = `${termId}:${course}`;
            if (seen.has(key)) return;
            seen.add(key);
            const wqbNode=row.querySelector("[id*='SFU_WQB_DESCR']");
            entries.push({
                course,
                termId,
                label: getTakenCourseImportTermLabel(termId),
                grade: getCourseHistoryImportGradeFromRow(row),
                credits: getCourseHistoryImportCreditsFromRow(row),
                status: getCourseHistoryImportStatusFromRow(row),
                title: cleanText(row.querySelector("[id^='CRSE_DESCR$'], [id*='CRSE_DESCR$']")?.textContent || ""),
                ...(wqbNode?{wqb:window.SFUCourseData?.designations(wqbNode.textContent) || cleanText(wqbNode.textContent).split('/').filter(Boolean),wqbVerified:true,wqbSource:'course-history-import'}:{})
            });
        });

        return entries.sort((a, b) => compareTakenCourseImportTerms(a.termId, b.termId) || formatCourseCodeForSettings(a.course).localeCompare(formatCourseCodeForSettings(b.course), undefined, { numeric: true }));
    }

    function normalizeCourseHistoryEntryForImport(entry) {
        const course = normalizeCourseCodeForSettings(entry?.course);
        const termId = String(entry?.termId || "").trim().toLowerCase();
        const grade = normalizeGradeForSettings(entry?.grade || "");
        const credits = normalizeCreditsForSettings(entry?.credits);
        const status = normalizeStatusForSettings(entry?.status || (grade ? "Taken" : ""));
        if (!course || !termId) return null;
        return {
            ...entry,
            course,
            termId,
            label: entry?.label || getTakenCourseImportTermLabel(termId),
            grade,
            credits,
            status
        };
    }

    function getCourseHistoryStoredRecords(current = loadSettings()) {
        const catalog = normalizeCourseCreditCatalogForSettings(current.takenCourseCreditCatalog || {});
        const semesters = normalizeTakenCourseSemestersForSettings(current.takenCourseSemesters || [], catalog);
        const records = [];
        semesters.forEach((semester) => {
            normalizeTakenCourseRecordsForSettings(semester.courseRecords || [], catalog).forEach((record) => {
                records.push({
                    termId: semester.termId,
                    label: semester.label || getTakenCourseImportTermLabel(semester.termId),
                    record
                });
            });
        });
        return records;
    }

    function isCourseHistoryMovableExistingRecord(record) {
        const status = normalizeStatusForSettings(record?.status || "");
        const grade = normalizeGradeForSettings(record?.grade || "");
        const source = String(record?.source || "").toLowerCase();
        return !grade || status === "Planned" || status === "In Progress" || source === "manual";
    }

    function courseHistoryRecordNeedsUpdate(existingRecord, importedEntry) {
        if (!existingRecord || !importedEntry) return true;
        const currentGrade = normalizeGradeForSettings(existingRecord.grade || "");
        const currentCredits = normalizeCreditsForSettings(existingRecord.credits);
        const currentStatus = normalizeStatusForSettings(existingRecord.status || "");
        const incomingGrade = normalizeGradeForSettings(importedEntry.grade || "");
        const incomingCredits = normalizeCreditsForSettings(importedEntry.credits);
        const incomingStatus = normalizeStatusForSettings(importedEntry.status || (incomingGrade ? "Taken" : ""));
        if (incomingGrade && incomingGrade !== currentGrade) return true;
        if (incomingCredits !== null && incomingCredits !== currentCredits) return true;
        if (incomingStatus && incomingStatus !== currentStatus) return true;
        if(importedEntry.wqbVerified&&(!existingRecord.wqbVerified||JSON.stringify(importedEntry.wqb)!==JSON.stringify(existingRecord.wqb)))return true;
        return false;
    }

    function analyzeCourseHistoryImportPlan(entries = getCourseHistoryImportEntries(), current = loadSettings()) {
        const imported = entries.map(normalizeCourseHistoryEntryForImport).filter(Boolean);
        const stored = getCourseHistoryStoredRecords(current);
        const byCourse = new Map();
        stored.forEach((item) => {
            const course = normalizeCourseCodeForSettings(item.record?.course);
            if (!course) return;
            if (!byCourse.has(course)) byCourse.set(course, []);
            byCourse.get(course).push(item);
        });

        const plan = {
            total: imported.length,
            newCourses: [],
            updates: [],
            moves: [],
            unchanged: [],
            actionable: 0
        };

        imported.forEach((entry) => {
            const matches = byCourse.get(entry.course) || [];
            const sameTerm = matches.find((item) => item.termId === entry.termId);
            if (!matches.length) {
                plan.newCourses.push(entry);
                return;
            }
            if (sameTerm) {
                if (courseHistoryRecordNeedsUpdate(sameTerm.record, entry)) plan.updates.push(entry);
                else plan.unchanged.push(entry);
                return;
            }
            const movable = matches.find((item) => isCourseHistoryMovableExistingRecord(item.record));
            if (movable) {
                plan.moves.push({ ...entry, fromTermId: movable.termId });
                return;
            }
            plan.newCourses.push(entry);
        });

        plan.actionable = plan.newCourses.length + plan.updates.length + plan.moves.length;
        return plan;
    }

    function getCourseHistoryImportPlanText(plan) {
        if (!plan || !plan.total) {
            return { state: "error", status: "No importable courses found.", button: "No courses", disabled: true };
        }
        if (!plan.actionable) {
            return { state: "synced", status: `All ${plan.total} course${plan.total === 1 ? "" : "s"} already synced.`, button: "Up to date", disabled: true };
        }
        const parts = [];
        if (plan.newCourses.length) parts.push(`${plan.newCourses.length} new`);
        if (plan.updates.length) parts.push(`${plan.updates.length} update${plan.updates.length === 1 ? "" : "s"}`);
        if (plan.moves.length) parts.push(`${plan.moves.length} planned → active`);
        const status = `${parts.join(" • ")} found. Click to sync.`;
        const button = plan.newCourses.length && !plan.updates.length && !plan.moves.length
            ? `Import ${plan.newCourses.length} new`
            : `Sync ${plan.actionable} change${plan.actionable === 1 ? "" : "s"}`;
        return { state: "attention", status, button, disabled: false };
    }

    function refreshCourseHistoryImportWidgetPlan() {
        const widget = document.getElementById("sfu-course-history-import-widget");
        if (!widget) return null;
        const plan = analyzeCourseHistoryImportPlan();
        const text = getCourseHistoryImportPlanText(plan);
        const status = widget.querySelector("#sfu-course-history-import-status");
        const button = widget.querySelector("#sfu-course-history-import-button");
        const count = widget.querySelector("#sfu-course-history-import-count");
        if (status && widget.dataset.state !== "success" && widget.dataset.state !== "error") status.textContent = text.status;
        if (button) {
            button.textContent = text.button;
            button.disabled = text.disabled;
        }
        if (count) count.textContent = `${plan.unchanged.length}/${plan.total} synced`;
        widget.dataset.planState = text.state;
        return plan;
    }

    function placeCourseHistoryImportWidget(widget = document.getElementById("sfu-course-history-import-widget")) {
        if (!widget) return;
        const row = getCourseHistoryImportRows()[0];
        const table = row?.closest("table");
        const rect = table?.getBoundingClientRect?.();
        if (!rect) return;
        const width = 250;
        const gap = 12;
        const canSitRightOfTable = rect.right + width + gap < window.innerWidth - 8;
        if (canSitRightOfTable) {
            widget.style.position = "absolute";
            widget.style.left = `${Math.round(window.scrollX + rect.right + gap)}px`;
            widget.style.top = `${Math.round(window.scrollY + rect.top)}px`;
            widget.style.right = "auto";
        } else {
            widget.style.position = "fixed";
            widget.style.right = "12px";
            widget.style.left = "auto";
            widget.style.top = `${Math.max(70, Math.min(window.innerHeight - 170, Math.round(rect.top)))}px`;
        }
    }

    function scheduleCourseHistoryImportWidgetPlacement(widget = document.getElementById("sfu-course-history-import-widget")) {
        if (!widget || courseHistoryWidgetPlacementFrame) return;
        courseHistoryWidgetPlacementFrame = window.requestAnimationFrame(() => {
            courseHistoryWidgetPlacementFrame = 0;
            placeCourseHistoryImportWidget(widget);
        });
    }

    function setCourseHistoryImportStatus(message, state = "idle") {
        const status = document.getElementById("sfu-course-history-import-status");
        const widget = document.getElementById("sfu-course-history-import-widget");
        if (status) status.textContent = message;
        if (widget) widget.dataset.state = state;

        if (courseHistoryImportStatusTimer) window.clearTimeout(courseHistoryImportStatusTimer);
        if (state === "success") {
            courseHistoryImportStatusTimer = window.setTimeout(() => {
                if (widget) widget.dataset.state = "idle";
                refreshCourseHistoryImportWidgetPlan();
            }, 2800);
        }
    }

    function ensureCourseHistoryImportStyles() {
        if (document.getElementById("sfu-course-history-import-style")) return;
        const style = document.createElement("style");
        style.id = "sfu-course-history-import-style";
        style.textContent = `
#sfu-course-history-import-widget{--sfu-import-bg:rgba(255,255,255,.96);--sfu-import-text:#101827;--sfu-import-muted:rgba(71,85,105,.82);--sfu-import-border:rgba(148,163,184,.38);--sfu-import-soft:rgba(15,23,42,.06);--sfu-import-close-bg:rgba(15,23,42,.07);--sfu-import-shadow:0 14px 36px rgba(15,23,42,.16);position:fixed;right:12px;top:86px;z-index:2147483646;width:min(286px,calc(100vw - 24px));border:1px solid var(--sfu-import-border);border-radius:15px;background:var(--sfu-import-bg);color:var(--sfu-import-text);box-shadow:var(--sfu-import-shadow);font:13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif;padding:14px 14px 13px;backdrop-filter:blur(14px)}
#sfu-course-history-import-widget[data-theme="dark"]{--sfu-import-bg:rgba(15,23,42,.94);--sfu-import-text:#fff;--sfu-import-muted:rgba(255,255,255,.74);--sfu-import-border:rgba(148,163,184,.34);--sfu-import-soft:rgba(255,255,255,.09);--sfu-import-close-bg:rgba(255,255,255,.10);--sfu-import-shadow:0 14px 36px rgba(15,23,42,.24)}
#sfu-course-history-import-widget[data-theme="light"]{--sfu-import-bg:rgba(255,255,255,.96);--sfu-import-text:#101827;--sfu-import-muted:rgba(71,85,105,.82);--sfu-import-border:rgba(148,163,184,.38);--sfu-import-soft:rgba(15,23,42,.06);--sfu-import-close-bg:rgba(15,23,42,.07);--sfu-import-shadow:0 14px 36px rgba(15,23,42,.16)}
#sfu-course-history-import-widget *{box-sizing:border-box}
#sfu-course-history-import-widget .sfu-import-title{font-weight:950;font-size:15px;margin:0 38px 4px 0;letter-spacing:-.02em}
#sfu-course-history-import-widget .sfu-import-copy{margin:0 0 11px;color:var(--sfu-import-muted);font-size:12px;line-height:1.4}
#sfu-course-history-import-widget .sfu-import-actions{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:center}
#sfu-course-history-import-widget button{appearance:none;border:0;border-radius:11px;min-height:40px;padding:0 12px;font:850 12px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif;cursor:pointer}
#sfu-course-history-import-widget #sfu-course-history-import-button{background:#22c55e;color:#052e16;min-width:0}
#sfu-course-history-import-widget #sfu-course-history-open-planner{background:var(--sfu-import-soft);color:var(--sfu-import-text);white-space:nowrap}
#sfu-course-history-import-widget #sfu-course-history-import-button:disabled{background:var(--sfu-import-soft);color:var(--sfu-import-muted);cursor:default}
#sfu-course-history-import-widget #sfu-course-history-import-close{position:absolute;top:7px;right:7px;z-index:3;display:grid;place-items:center;background:var(--sfu-import-close-bg);color:var(--sfu-import-text);width:32px;min-height:32px;height:32px;padding:0;border-radius:999px;font-size:17px;line-height:1;pointer-events:auto}
#sfu-course-history-import-status{display:block;margin-top:10px;color:var(--sfu-import-muted);font-size:11.5px;line-height:1.35}
#sfu-course-history-import-count{display:inline-flex;margin:0 0 10px;padding:3px 7px;border-radius:999px;background:var(--sfu-import-soft);color:var(--sfu-import-muted);font-size:10px;font-weight:850}
#sfu-course-history-import-widget[data-plan-state="attention"]{border-color:rgba(96,165,250,.6)}
#sfu-course-history-import-widget[data-plan-state="synced"]{border-color:rgba(34,197,94,.55)}
#sfu-course-history-import-widget[data-state="success"]{border-color:rgba(34,197,94,.75);box-shadow:0 14px 36px rgba(22,163,74,.20)}
#sfu-course-history-import-widget[data-state="error"]{border-color:rgba(248,113,113,.9);box-shadow:0 14px 36px rgba(220,38,38,.20)}
#sfu-course-history-import-widget button:focus-visible{outline:3px solid rgba(181,18,27,.35);outline-offset:2px}
@media(max-width:420px){#sfu-course-history-import-widget .sfu-import-actions{grid-template-columns:1fr}#sfu-course-history-import-widget #sfu-course-history-open-planner{width:100%}}
@media(prefers-reduced-motion:reduce){#sfu-course-history-import-widget *{transition:none!important;animation:none!important}}
        `.trim();
        (document.head || document.documentElement).appendChild(style);
    }

    function mergeCourseHistoryEntriesIntoSettings(entries) {
        const current = loadSettings();
        const planBefore = analyzeCourseHistoryImportPlan(entries, current);
        const currentCatalog = normalizeCourseCreditCatalogForSettings(current.takenCourseCreditCatalog || {});
        const importedCreditCatalog = {};
        const semesterMap = new Map();

        normalizeTakenCourseSemestersForSettings(current.takenCourseSemesters, currentCatalog).forEach((semester) => {
            semesterMap.set(semester.termId, {
                termId: semester.termId,
                label: semester.label || getTakenCourseImportTermLabel(semester.termId),
                courses: normalizeCourseListForSettings(semester.courses || []),
                courseRecords: normalizeTakenCourseRecordsForSettings(semester.courseRecords || [], currentCatalog)
            });
        });

        const removeCourseFromSemester = (termId, course) => {
            const semester = semesterMap.get(termId);
            if (!semester) return;
            semester.courses = normalizeCourseListForSettings(semester.courses || []).filter((item) => item !== course);
            semester.courseRecords = normalizeTakenCourseRecordsForSettings(semester.courseRecords || [], currentCatalog).filter((record) => record.course !== course);
            semesterMap.set(termId, semester);
        };

        const findExistingMatches = (course) => Array.from(semesterMap.values()).flatMap((semester) => {
            const records = normalizeTakenCourseRecordsForSettings(semester.courseRecords || [], currentCatalog);
            return records.filter((record) => record.course === course).map((record) => ({ termId: semester.termId, record }));
        });

        entries.map(normalizeCourseHistoryEntryForImport).filter(Boolean).forEach((entry) => {
            const credits = normalizeCreditsForSettings(entry.credits);
            if (credits !== null) importedCreditCatalog[entry.course] = credits;
            const catalog = normalizeCourseCreditCatalogForSettings({ ...currentCatalog, ...importedCreditCatalog });
            const existingMatches = findExistingMatches(entry.course);
            existingMatches.forEach((match) => {
                if (match.termId === entry.termId) return;
                if (isCourseHistoryMovableExistingRecord(match.record)) removeCourseFromSemester(match.termId, entry.course);
            });

            const semester = semesterMap.get(entry.termId) || { termId: entry.termId, label: entry.label || getTakenCourseImportTermLabel(entry.termId), courses: [], courseRecords: [] };
            const existingRecord = normalizeTakenCourseRecordsForSettings(semester.courseRecords || [], catalog).find((record) => record.course === entry.course) || {};
            const nextCredits = credits !== null ? credits : (normalizeCreditsForSettings(existingRecord.credits) ?? getCreditsFromCatalogForSettings(entry.course, catalog));
            const nextGrade = entry.grade || normalizeGradeForSettings(existingRecord.grade || "");
            const nextStatus = entry.status || (entry.grade ? "Taken" : "") || normalizeStatusForSettings(existingRecord.status || "") || "Taken";

            semester.courses = normalizeCourseListForSettings([...(semester.courses || []), entry.course]);
            semester.courseRecords = normalizeTakenCourseRecordsForSettings([
                ...(semester.courseRecords || []).filter((record) => normalizeCourseCodeForSettings(record.course) !== entry.course),
                {
                    ...existingRecord,
                    ...entry,
                    course: entry.course,
                    grade: nextGrade,
                    credits: nextCredits,
                    status: normalizeStatusForSettings(nextStatus),
                    source: "course-history-import",
                    updatedAt: new Date().toISOString()
                }
            ], catalog);
            semesterMap.set(entry.termId, semester);
        });

        const importedCourses = normalizeCourseListForSettings(entries.map((entry) => entry.course));
        const importedTermIds = Array.from(new Set(entries.map((entry) => entry.termId).filter(Boolean))).sort(compareTakenCourseImportTerms);
        const earliestImportedTerm = importedTermIds[0] || current.takenCoursesStartTerm || "";
        const startTerm = !current.takenCoursesStartTerm || (earliestImportedTerm && compareTakenCourseImportTerms(earliestImportedTerm, current.takenCoursesStartTerm) < 0)
            ? earliestImportedTerm
            : current.takenCoursesStartTerm;

        const takenCourseSemesters = Array.from(semesterMap.values()).sort((a, b) => compareTakenCourseImportTerms(a.termId, b.termId));
        const takenCourseCreditCatalog = normalizeCourseCreditCatalogForSettings({
            ...currentCatalog,
            ...importedCreditCatalog,
            ...extractCreditCatalogFromSemestersForSettings(takenCourseSemesters)
        });
        const nextSettings = normalizeSettings({
            ...current,
            takenCoursesStartTerm: startTerm,
            takenCourseSemesters,
            takenCourseCreditCatalog,
            takenCourses: normalizeCourseListForSettings([
                ...current.takenCourses,
                ...importedCourses,
                ...takenCourseSemesters.flatMap((semester) => semester.courses || [])
            ])
        });

        return {
            newCourses: planBefore.newCourses,
            updates: planBefore.updates,
            moves: planBefore.moves,
            unchanged: planBefore.unchanged,
            importedCourses,
            terms: importedTermIds,
            total: nextSettings.takenCourses.length,
            creditsSaved: Object.keys(importedCreditCatalog).length,
            gradesSaved: entries.filter((entry) => normalizeGradeForSettings(entry.grade)).length,
            settings: nextSettings
        };
    }

    async function importCourseHistoryToTakenCourses() {
        const button = document.getElementById("sfu-course-history-import-button");
        if (button) button.disabled = true;
        try {
            const entries = getCourseHistoryImportEntries();
            if (!entries.length) {
                setCourseHistoryImportStatus("No importable course rows found on this page.", "error");
                appendActionLog("takenCourses.importCourseHistory.empty", { url: getSafeCurrentUrl() }, "warn");
                return;
            }

            const result = mergeCourseHistoryEntriesIntoSettings(entries);
            if (typeof chrome !== "undefined" && chrome.storage?.local) {
                await SFUSettingsStorage.set({ [SETTINGS_STORAGE_KEY]: result.settings });
                applySettingsUpdate(result.settings);
            }
            const changes = result.newCourses.length + result.updates.length + result.moves.length;
            const details = [];
            if (result.newCourses.length) details.push(`${result.newCourses.length} new`);
            if (result.updates.length) details.push(`${result.updates.length} updated`);
            if (result.moves.length) details.push(`${result.moves.length} planned moved to active`);
            const message = changes
                ? `Synced ${details.join(" • ")}. Grades: ${result.gradesSaved}. Credits: ${result.creditsSaved}.`
                : `Everything was already up to date.`;
            setCourseHistoryImportStatus(message, "success");
            refreshCourseHistoryImportWidgetPlan();
            appendActionLog("takenCourses.importCourseHistory.success", {
                imported: entries.length,
                newCourses: result.newCourses.length,
                updatedCourses: result.updates.length,
                movedCourses: result.moves.length,
                terms: result.terms,
                total: result.total,
                statuses: Array.from(new Set(entries.map((entry) => entry.status).filter(Boolean))),
                gradesSaved: result.gradesSaved,
                creditsSaved: result.creditsSaved
            });
        } catch (error) {
            setCourseHistoryImportStatus("Import failed. Download a debug report and send it to the developer.", "error");
            appendActionLog("takenCourses.importCourseHistory.error", { message: error?.message || String(error || "error") }, "error");
        } finally {
            if (button) button.disabled = false;
        }
    }

    function installCourseHistoryImportWidget() {
        const existing = document.getElementById("sfu-course-history-import-widget");
        if (!isCourseHistoryImportPage() || isCourseHistoryImportWidgetDismissed()) {
            existing?.remove();
            return;
        }

        ensureCourseHistoryImportStyles();
        if (!document.documentElement.dataset.sfuCourseHistoryImportCloseBound) {
            document.documentElement.dataset.sfuCourseHistoryImportCloseBound = "true";
            document.addEventListener("click", (event) => {
                const closeButton = event.target?.closest?.("#sfu-course-history-import-close");
                if (!closeButton) return;
                event.preventDefault();
                event.stopPropagation();
                dismissCourseHistoryImportWidget(closeButton.closest("#sfu-course-history-import-widget"));
            }, true);
        }
        const entries = getCourseHistoryImportEntries();
        if (existing) {
            applyTheme();
            refreshCourseHistoryImportWidgetPlan();
            placeCourseHistoryImportWidget(existing);
            return;
        }

        const widget = document.createElement("section");
        widget.id = "sfu-course-history-import-widget";
        widget.dataset.state = "idle";
        widget.setAttribute("aria-label", "SFU Helper course history import");
        widget.dataset.themeSetting = (loadSettings().theme || "auto");
        widget.dataset.theme = getEffectiveTheme(loadSettings());
        widget.innerHTML = `
            <button id="sfu-course-history-import-close" type="button" aria-label="Hide import box">×</button>
            <div class="sfu-import-title">SFU Helper import</div>
            <p class="sfu-import-copy">Smart sync from My Course History.</p>
            <span id="sfu-course-history-import-count">0/0 synced</span>
            <div class="sfu-import-actions">
                <button id="sfu-course-history-import-button" type="button">Checking…</button>
                <button id="sfu-course-history-open-planner" type="button" title="Open Course Planner">Course planner</button>
            </div>
            <span id="sfu-course-history-import-status">Checking saved courses…</span>
        `;
        (document.body || document.documentElement).appendChild(widget);
        applyTheme();
        refreshCourseHistoryImportWidgetPlan();
        placeCourseHistoryImportWidget(widget);
        window.addEventListener("resize", () => scheduleCourseHistoryImportWidgetPlacement(widget), { passive: true });
        window.addEventListener("scroll", () => scheduleCourseHistoryImportWidgetPlacement(widget), { passive: true });

        const importButton = widget.querySelector("#sfu-course-history-import-button");
        const isolateImportAction = (event) => {
            event.preventDefault();
            event.stopPropagation();
        };
        importButton?.addEventListener("pointerdown", isolateImportAction, true);
        importButton?.addEventListener("mousedown", isolateImportAction, true);
        importButton?.addEventListener("click", (event) => {
            isolateImportAction(event);
            event.stopImmediatePropagation();
            importCourseHistoryToTakenCourses().catch(() => setCourseHistoryImportStatus("Import failed.", "error"));
        });
        const plannerButton = widget.querySelector("#sfu-course-history-open-planner");
        plannerButton?.addEventListener("pointerdown", isolateImportAction, true);
        plannerButton?.addEventListener("mousedown", isolateImportAction, true);
        plannerButton?.addEventListener("click", (event) => {
            isolateImportAction(event);
            event.stopImmediatePropagation();
            if (plannerButton.disabled) return;
            plannerButton.disabled = true;
            plannerButton.setAttribute("aria-busy", "true");
            openExtensionPage("taken-courses.html").then(() => {
                appendActionLog("takenCourses.importCourseHistory.openPlanner", { url: getSafeCurrentUrl() });
            }).catch((error) => {
                setCourseHistoryImportStatus("Could not open Course Planner. Open it from the SFU Helper popup.", "error");
                appendActionLog("takenCourses.importCourseHistory.openPlannerFailed", {
                    message: error?.message || String(error || "error"),
                    url: getSafeCurrentUrl()
                }, "error");
            }).finally(() => {
                plannerButton.disabled = false;
                plannerButton.removeAttribute("aria-busy");
            });
        });
        widget.querySelector("#sfu-course-history-import-close")?.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            dismissCourseHistoryImportWidget(widget);
        });
        appendActionLog("takenCourses.importCourseHistory.widgetShown", { detected: entries.length, url: getSafeCurrentUrl() });
    }

    function appendActionLog(action, details = {}, level = "info", componentOverride = "") {
        try {
            if (typeof chrome === "undefined" || !chrome.runtime || !chrome.runtime.sendMessage) return;
            sendRuntimeMessageCompat({
                type: "SFU_RMP_APPEND_LOG",
                entry: SFUDiagnostics.event({ action, details, level })
            }, () => {});
        } catch {
            // Logging must never affect the page.
        }
    }

    function installRuntimeErrorLogging() {
        if (installRuntimeErrorLogging.done) return;
        installRuntimeErrorLogging.done = true;
        try {
            window.addEventListener("error", () => appendActionLog("runtime.error", {}, "error"));
            window.addEventListener("unhandledrejection", () => appendActionLog("runtime.unhandledRejection", {}, "error"));
        } catch {
            // Keep logging optional.
        }
    }

    function getLocalStorageDebugStats() {
        try {
            let helperKeys = 0;
            let helperBytes = 0;
            let totalKeys = 0;
            let totalBytes = 0;
            for (let i = 0; i < localStorage.length; i += 1) {
                const key = localStorage.key(i) || "";
                const value = localStorage.getItem(key) || "";
                const bytes = key.length + value.length;
                totalKeys += 1;
                totalBytes += bytes;
                if (key.startsWith(STORAGE_PREFIX)) {
                    helperKeys += 1;
                    helperBytes += bytes;
                }
            }
            return { available: true, totalKeys, totalApproxBytes: totalBytes, helperKeys, helperApproxBytes: helperBytes };
        } catch (error) {
            return { available: false, error: String(error && error.message ? error.message : error) };
        }
    }

    function getCourSysDebugContext() {
        const table = getCourSysTable();
        const header = getCourSysScoreSortHeader();
        const rows = getCourSysBodyRows();
        return {
            hasTable: Boolean(table),
            visibleRows: rows.length,
            tableClasses: table ? String(table.className || "").slice(0, 240) : "",
            tableScoreSortRendered: table?.dataset?.sfuRmpScoreSortRendered || "",
            instructorHeaderFound: Boolean(header),
            instructorHeaderClasses: header ? String(header.className || "").slice(0, 240) : "",
            scoreSortMode: courSysScoreSortMode,
            scoreSortLoading: isCourSysScoreSortLoading(),
            scoreSortNeedsRefresh: courSysScoreSortNeedsRefresh,
            scoreSortApplying: courSysScoreSortApplying,
            scoreSortPending: courSysScoreSortPending,
            scorePills: document.querySelectorAll("#courses .sfu-rmp-score-pill").length,
            ratingBadges: document.querySelectorAll("#courses .sfu-rmp-rating-badge").length,
            courseDiggersPills: document.querySelectorAll("#courses .sfu-cd-pill").length
        };
    }

    function getDebugContext() {
        return {
            storage: getLocalStorageDebugStats(),
            memory: { cacheEntries: memoryCache.size },
            rendered: {
                rmpWrappers: document.querySelectorAll(".sfu-rmp-prof-wrapper").length,
                scorePills: document.querySelectorAll(".sfu-rmp-score-pill").length,
                ratingBadges: document.querySelectorAll(".sfu-rmp-rating-badge").length
            }
        };
    }

    function summarizeGraphqlVariables(variables = {}) {
        const query = variables.query && typeof variables.query === "object" ? variables.query : null;
        return {
            text: variables.text ?? query?.text ?? "",
            schoolID: variables.schoolID ?? query?.schoolID ?? "",
            first: variables.first ?? "",
            after: variables.after ? "[cursor]" : "",
            id: variables.id ? String(variables.id).slice(0, 80) : ""
        };
    }

    function summarizeGraphqlResponse(response) {
        const errors = Array.isArray(response?.errors)
            ? response.errors.slice(0, 5).map((error) => ({
                message: cleanText(error?.message || error || "").slice(0, 240),
                path: Array.isArray(error?.path) ? error.path.join(".") : ""
            }))
            : [];
        const data = response?.data || {};
        const teacherEdges = data?.newSearch?.teachers?.edges;
        const autocompleteTeacherEdges = data?.autocomplete?.teachers?.edges;
        const ratingsEdges = data?.node?.ratings?.edges;
        return {
            nullResponse: !response,
            errors,
            dataKeys: data && typeof data === "object" ? Object.keys(data).slice(0, 12) : [],
            teacherEdges: Array.isArray(teacherEdges) ? teacherEdges.length : (teacherEdges === null ? "null" : "missing"),
            autocompleteTeacherEdges: Array.isArray(autocompleteTeacherEdges) ? autocompleteTeacherEdges.length : (autocompleteTeacherEdges === null ? "null" : "missing"),
            ratingEdges: Array.isArray(ratingsEdges) ? ratingsEdges.length : (ratingsEdges === null ? "null" : "missing")
        };
    }

    function summarizeProfessorCandidate(candidate, rawName = "") {
        if (!candidate) return null;
        const score = rawName ? professorMatchScore(rawName, candidate.professorName) : null;
        const identity = rawName ? professorIdentityMatch(rawName, candidate.professorName) : null;
        return {
            name: candidate.professorName || "",
            legacyId: candidate.legacyId || "",
            rating: candidate.rating ?? "",
            difficulty: candidate.difficulty ?? "",
            numRatings: candidate.numRatings ?? "",
            department: candidate.department || "",
            school: candidate.schoolName || candidate.school?.name || "",
            profileUrl: candidate.profileUrl || "",
            matchScore: score === null ? "" : Math.round(score * 100) / 100,
            matchReason: identity?.reason || ""
        };
    }

    function summarizeCandidateList(candidates, rawName = "", limit = 8) {
        return (Array.isArray(candidates) ? candidates : [])
            .slice(0, limit)
            .map((candidate) => summarizeProfessorCandidate(candidate, rawName));
    }

    function getRmpRenderedDebugContext() {
        return Array.from(document.querySelectorAll(".sfu-rmp-prof-wrapper")).slice(0, 20).map((wrapper) => {
            const badge = wrapper.querySelector(".sfu-rmp-rating-badge");
            const score = wrapper.querySelector(".sfu-rmp-score-pill");
            return {
                rawName: wrapper.dataset?.sfuRmpRawName || cleanText(wrapper.querySelector(".sfu-rmp-name")?.textContent || wrapper.textContent || ""),
                courseCode: wrapper.dataset?.sfuRmpCourseCode || "",
                badgeText: cleanText(badge?.textContent || ""),
                badgeTitle: badge?.getAttribute("title") || "",
                scoreText: cleanText(score?.textContent || ""),
                scoreState: score?.dataset?.sfuRmpScoreState || "",
                link: wrapper.querySelector('a[href*="ratemyprofessors.com"]')?.href || ""
            };
        });
    }

    function requestText(url, options = {}) {
        return new Promise((resolve) => {
            requestThroughWorker({
                url,
                timeout: 8000,
                bypassCache: options.bypassCache,
                onload: (res) => resolve(res.status >= 200 && res.status < 300 ? res.responseText || "" : ""),
                onerror: () => resolve(""),
                ontimeout: () => resolve("")
            });
        });
    }

    function requestGraphql(operationName, variables) {
        const variableSummary = summarizeGraphqlVariables(variables);

        if (isRmpGraphqlRateLimited()) {
            appendActionLog("rmp.graphql.skipped", {
                operation: operationName,
                cooldownMs: getRmpGraphqlRateLimitRemainingMs(),
                variables: variableSummary
            }, "debug", "rmp");
            return Promise.resolve(makeSkippedGraphqlResponse(operationName, variables, "cooldown"));
        }

        return (async () => {
            await waitForRmpGraphqlSlot();
            if (isRmpGraphqlRateLimited()) {
                return makeSkippedGraphqlResponse(operationName, variables, "cooldown");
            }

            return new Promise((resolve) => {
                requestThroughWorker({
                    operation: operationName,
                    variables,
                    timeout: 10000,
                    onload: (res) => {
                        const responseText = res.responseText || "";
                        let parsed = null;
                        let parseError = "";
                        try {
                            parsed = JSON.parse(responseText || "{}");
                        } catch (error) {
                            parseError = String(error && error.message ? error.message : error);
                        }
                        const summary = summarizeGraphqlResponse(parsed);
                        const status = Number(res.status || 0);
                        const errorMessages = Array.isArray(parsed?.errors)
                            ? parsed.errors.map((error) => cleanText(error?.message || error || ""))
                            : [];
                        const rateLimited = status === 429 || errorMessages.some((message) => /rate\s*limit/i.test(message));
                        if (rateLimited) markRmpGraphqlRateLimited(status === 429 ? "http-429" : "graphql-rate-limit");

                        appendActionLog("rmp.graphql.response", {
                            operation: operationName,
                            status,
                            responseBytes: responseText.length,
                            parseError,
                            variables: variableSummary,
                            summary
                        }, summary.errors?.length || parseError || !parsed || rateLimited ? "warn" : "debug", "rmp");
                        resolve(status >= 200 && status < 300 ? parsed : null);
                    },
                    onerror: (res) => {
                        if (res?.status === 429) markRmpGraphqlRateLimited();
                        appendActionLog("rmp.graphql.error", {
                            operation: operationName,
                            status: res?.status || 0,
                            variables: variableSummary
                        }, "warn", "rmp");
                        resolve(null);
                    },
                    ontimeout: () => {
                        appendActionLog("rmp.graphql.timeout", {
                            operation: operationName,
                            variables: variableSummary
                        }, "warn", "rmp");
                        resolve(null);
                    }
                });
            });
        })();

    }

    const FIRST_NAME_ALIASES = {
        alex: ["alexander", "alexandra", "alexandria", "alexey", "alexei"],
        ben: ["benjamin"],
        bill: ["william"],
        bob: ["robert"],
        chris: ["christopher", "christine", "christina"],
        dan: ["daniel", "danielle"],
        dave: ["david"],
        ed: ["edward", "edwin", "edmund"],
        fred: ["frederick"],
        greg: ["gregory"],
        jim: ["james"],
        joe: ["joseph"],
        jon: ["jonathan"],
        kate: ["katherine", "kathryn", "catherine"],
        kathy: ["katherine", "kathryn", "catherine"],
        liz: ["elizabeth"],
        matt: ["matthew"],
        mike: ["michael"],
        nick: ["nicholas"],
        pat: ["patrick", "patricia"],
        rob: ["robert"],
        sam: ["samuel", "samantha"],
        steve: ["steven", "stephen"],
        tom: ["thomas"],
        tony: ["anthony"],
        will: ["william"]
    };

    function tokenAliases(token) {
        const normalized = normalizeForTokens(token);
        if (!normalized) return [];

        const aliases = new Set([normalized, ...(FIRST_NAME_ALIASES[normalized] || [])]);
        for (const [shortName, longNames] of Object.entries(FIRST_NAME_ALIASES)) {
            if (longNames.includes(normalized)) aliases.add(shortName);
        }
        return Array.from(aliases);
    }

    function tokenMatches(a, b) {
        const left = normalizeForTokens(a);
        const right = normalizeForTokens(b);
        if (!left || !right) return false;
        if (left === right) return true;
        return tokenAliases(left).includes(right) || tokenAliases(right).includes(left);
    }

    function tokenListHasMatch(tokens, targetToken) {
        return tokens.some((token) => tokenMatches(token, targetToken));
    }

    function compatibleIntersectionCount(leftTokens, rightTokens) {
        const used = new Set();
        let count = 0;

        for (const left of leftTokens) {
            const index = rightTokens.findIndex((right, rightIndex) => !used.has(rightIndex) && tokenMatches(left, right));
            if (index === -1) continue;
            used.add(index);
            count += 1;
        }

        return count;
    }

    function parseRawProfessorNameParts(rawName) {
        const raw = cleanText(rawName);
        const noParen = cleanText(removeParentheses(raw));

        if (raw.includes(",")) {
            const [lastPart, ...restParts] = raw.split(",");
            const lastTokens = getTokens(lastPart);
            const firstSide = restParts.join(" ");
            const firstTokens = unique([
                ...getTokens(removeParentheses(firstSide)),
                ...Array.from(firstSide.matchAll(/\(([^)]+)\)/g)).flatMap(match => getTokens(match[1]))
            ]);
            return {
                firstTokens,
                lastTokens,
                hasReliableLastName: lastTokens.length > 0,
                hasReliableFirstName: firstTokens.length > 0
            };
        }

        const tokens = getTokens(noParen);
        return {
            firstTokens: tokens.length >= 2 ? tokens.slice(0, -1) : tokens,
            lastTokens: tokens.length >= 2 ? [tokens[tokens.length - 1]] : [],
            hasReliableLastName: tokens.length >= 2,
            hasReliableFirstName: tokens.length >= 2
        };
    }

    function buildNameVariants(rawName) {
        const raw = cleanText(rawName);
        const noParen = cleanText(removeParentheses(raw));
        const variants = [raw, noParen];

        if (raw.includes(",")) {
            const [lastPart, ...restParts] = raw.split(",");
            const lastSide = cleanText(lastPart);
            const firstSide = cleanText(restParts.join(" "));
            const firstNoParen = cleanText(removeParentheses(firstSide));

            const lastTokens = getTokens(lastSide);
            const firstTokens = getTokens(firstSide);
            const firstNoParenTokens = getTokens(firstNoParen);

            if (firstNoParen && lastSide) {
                variants.push(`${firstNoParen} ${lastSide}`);
                variants.push(`${lastSide} ${firstNoParen}`);
            }

            if (firstTokens.length && lastTokens.length) {
                variants.push(`${firstTokens.join(" ")} ${lastTokens.join(" ")}`);
                variants.push(`${lastTokens.join(" ")} ${firstTokens.join(" ")}`);
            }

            // Add common nickname / formal-name variants, e.g. "Pearce, Steve" -> "Steven Pearce".
            if (firstNoParenTokens.length && lastTokens.length) {
                const firstAliases = tokenAliases(firstNoParenTokens[0]).filter((alias) => alias !== firstNoParenTokens[0]);
                for (const alias of firstAliases) {
                    const aliasFirstTokens = [alias, ...firstNoParenTokens.slice(1)];
                    variants.push(`${aliasFirstTokens.join(" ")} ${lastTokens.join(" ")}`);
                    variants.push(`${lastTokens.join(" ")} ${aliasFirstTokens.join(" ")}`);
                }
            }

            // Handles names like "Baghban Karimi, Ouldooz" -> "Ouldooz Karimi".
            if (firstNoParenTokens.length && lastTokens.length >= 2) {
                variants.push(`${firstNoParenTokens.join(" ")} ${lastTokens[lastTokens.length - 1]}`);
                variants.push(`${firstNoParenTokens.join(" ")} ${lastTokens.join(" ")}`);
            }

            // Handles names like "Ternovska, Evgenia (Eugenia)" -> "Eugenia Ternovska".
            const parentheticalMatches = firstSide.match(/\(([^)]+)\)/g) || [];
            for (const match of parentheticalMatches) {
                const nickname = cleanText(match.replace(/[()]/g, ""));
                if (nickname && lastSide) variants.push(`${nickname} ${lastSide}`);
            }
        }

        return unique(variants);
    }

    function professorIdentityMatch(rawName, candidateName) {
        const rawParts = parseRawProfessorNameParts(rawName);
        const candidateTokens = getTokens(candidateName);
        if (!candidateTokens.length) {
            return { ok: false, last: false, first: false, reason: "empty candidate" };
        }

        const normalizedRaw = normalizeForTokens(rawName);
        const normalizedCandidate = normalizeForTokens(candidateName);

        const anyCompatible = (expectedTokens, actualTokens) => {
            return expectedTokens.some((expected) => tokenListHasMatch(actualTokens, expected));
        };

        const lastMatches = rawParts.hasReliableLastName
            ? anyCompatible(rawParts.lastTokens, candidateTokens)
            : false;
        const firstMatches = rawParts.hasReliableFirstName
            ? anyCompatible(rawParts.firstTokens, candidateTokens)
            : false;

        // Names coming from SFU are usually "Last, First" or "First Last". If a surname is present,
        // it is mandatory. This blocks bad first-name-only matches such as "Muraki, David" -> "David Vocadlo".
        if (rawParts.hasReliableLastName && !lastMatches) {
            return { ok: false, last: false, first: firstMatches, reason: "surname mismatch" };
        }

        // If SFU gives both first and last names, require at least one compatible first-name token too.
        // Nicknames/formal variants are handled by tokenMatches(), e.g. Steve <-> Steven.
        if (rawParts.hasReliableFirstName && !firstMatches) {
            return { ok: false, last: lastMatches, first: false, reason: "first-name mismatch" };
        }

        // A single-token name like "David" is too ambiguous for RMP search. Only accept an exact single-token match.
        if (!rawParts.hasReliableLastName && !rawParts.hasReliableFirstName && normalizedRaw !== normalizedCandidate) {
            return { ok: false, last: false, first: false, reason: "ambiguous single-token name" };
        }

        return { ok: true, last: lastMatches, first: firstMatches, reason: "strong identity match" };
    }

    function professorMatchScore(rawName, candidateName) {
        const identity = professorIdentityMatch(rawName, candidateName);
        if (!identity.ok) return 0;

        const candidateTokens = getTokens(candidateName);
        if (!candidateTokens.length) return 0;

        const rawParts = parseRawProfessorNameParts(rawName);
        const candidateFirst = candidateTokens[0];
        const candidateLast = candidateTokens[candidateTokens.length - 1];
        const hasExpectedLastMatch = rawParts.hasReliableLastName && tokenListHasMatch(rawParts.lastTokens, candidateLast);
        const hasExpectedFirstMatch = rawParts.hasReliableFirstName && tokenListHasMatch(rawParts.firstTokens, candidateFirst);

        let best = 0;

        for (const variant of buildNameVariants(rawName)) {
            const variantTokens = getTokens(variant);
            if (!variantTokens.length) continue;

            const intersection = compatibleIntersectionCount(variantTokens, candidateTokens);
            const union = Math.max(variantTokens.length + candidateTokens.length - intersection, 1);

            const jaccard = intersection / union;
            const containment = intersection / Math.min(variantTokens.length, candidateTokens.length);
            let score = Math.max(jaccard, containment);

            if (tokenListHasMatch(variantTokens, candidateFirst)) score += 0.12;
            if (tokenListHasMatch(variantTokens, candidateLast)) score += 0.12;
            if (hasExpectedFirstMatch || identity.first) score += 0.08;
            if (hasExpectedLastMatch || identity.last) score += 0.18;
            if (normalizeForTokens(variant) === normalizeForTokens(candidateName)) score += 0.35;

            best = Math.max(best, Math.min(score, 1));
        }

        return best;
    }

    function makeProfessorObject(raw) {
        const legacyId = raw.legacyId || raw.legacyID || raw.idLegacy || parseProfessorIdFromUrl(raw.profileUrl);
        const professorName = raw.professorName || [raw.firstName, raw.lastName].filter(Boolean).join(" ");
        const numRatings = numberOrNull(raw.numRatings);
        const rating = SFURatings.stars(raw.rating ?? raw.avgRating);
        const difficulty = SFURatings.stars(raw.difficulty ?? raw.avgDifficulty);

        return {
            id: raw.id || teacherGlobalIdFromLegacyId(legacyId),
            legacyId,
            professorName,
            firstName: raw.firstName || "",
            lastName: raw.lastName || "",
            rating,
            difficulty,
            numRatings,
            topTags: (Array.isArray(raw.teacherRatingTags) ? raw.teacherRatingTags : [])
                .map((tag) => ({ tagName: cleanText(tag?.tagName), tagCount: numberOrNull(tag?.tagCount) }))
                .filter((tag) => tag.tagName && tag.tagCount > 0)
                .sort((a, b) => b.tagCount - a.tagCount)
                .slice(0, 3),
            department: raw.department || "",
            schoolName: raw.schoolName || raw.school?.name || "",
            school: raw.school || null,
            profileUrl: raw.profileUrl || (legacyId ? profileUrlFromLegacyId(legacyId) : getSearchUrl(professorName || ""))
        };
    }

    function professorsFromTeacherEdges(edges, school = RMP_SCHOOLS[0]) {
        return (Array.isArray(edges) ? edges : []).map((edge) => {
            const node = edge?.node || {};
            return makeProfessorObject({
                ...node,
                schoolName: node.school?.name || school?.label || ""
            });
        });
    }

    async function searchProfessorsViaGraphqlBatch(entries, school = RMP_SCHOOLS[0]) {
        const batch = (Array.isArray(entries) ? entries : []).filter((entry) => entry?.queryText).slice(0, RMP_PROFILE_BATCH_SIZE);
        const output = new Map();
        if (!batch.length) return output;

        const variables = { schoolID: school?.globalId || SCHOOL_GLOBAL_ID };
        batch.forEach((entry, index) => { variables[`text${index}`] = entry.queryText; });
        const response = await requestGraphql("BatchNewSearchTeachersQuery", variables);
        batch.forEach((entry, index) => {
            const edges = response?.data?.newSearch?.[`teacher${index}`]?.edges;
            output.set(entry.batchKey, {
                candidates: professorsFromTeacherEdges(edges, school),
                complete: Array.isArray(edges) && !response.errors?.length
            });
        });

        appendActionLog("rmp.search.graphqlBatch", {
            school: school?.label || "",
            schoolID: school?.globalId || "",
            requested: batch.length,
            returned: Array.from(output.values()).reduce((sum, result) => sum + result.candidates.length, 0),
            queries: batch.map((entry) => entry.queryText).slice(0, RMP_PROFILE_BATCH_SIZE),
            errors: Array.isArray(response?.errors) ? response.errors.slice(0, 3).map((error) => cleanText(error?.message || error || "").slice(0, 240)) : []
        }, response && !response?.errors?.length ? "debug" : "warn", "rmp");

        return output;
    }

    async function processProfessorSearchBatchChunk(chunk) {
        let burnabyMap = new Map();
        try {
            burnabyMap = await searchProfessorsViaGraphqlBatch(chunk, RMP_SCHOOLS[0]);
        } catch (error) {
            appendActionLog("rmp.search.graphqlBatchException", {
                school: RMP_SCHOOLS[0]?.label || "",
                requested: chunk.length,
                error: String(error?.message || error || "error")
            }, "warn", "rmp");
        }

        const unresolved = chunk.filter((entry) =>
            !hasUsableProfessorMatch(entry.rawName, burnabyMap.get(entry.batchKey)?.candidates));

        let surreyMap = new Map();
        if (unresolved.length && !isRmpGraphqlRateLimited()) {
            try {
                surreyMap = await searchProfessorsViaGraphqlBatch(unresolved, RMP_SCHOOLS[1]);
            } catch (error) {
                appendActionLog("rmp.search.graphqlBatchException", {
                    school: RMP_SCHOOLS[1]?.label || "",
                    requested: unresolved.length,
                    error: String(error?.message || error || "error")
                }, "warn", "rmp");
            }
        }

        chunk.forEach((entry) => {
            const burnaby = burnabyMap.get(entry.batchKey);
            const surrey = surreyMap.get(entry.batchKey);
            entry.resolve({
                candidates: [...(burnaby?.candidates || []), ...(surrey?.candidates || [])],
                complete: Boolean(burnaby?.complete && surrey?.complete)
            });
        });
    }

    function flushProfessorSearchBatch() {
        const state = rmpProfessorSearchBatchState;
        if (state.timer) {
            window.clearTimeout(state.timer);
            state.timer = null;
        }
        const queued = state.queue.splice(0, state.queue.length)
            .sort((a, b) => (Number(b.priority) || 0) - (Number(a.priority) || 0));
        for (let index = 0; index < queued.length; index += RMP_PROFILE_BATCH_SIZE) {
            const chunk = queued.slice(index, index + RMP_PROFILE_BATCH_SIZE);
            processProfessorSearchBatchChunk(chunk).catch(() => chunk.forEach((entry) => entry.resolve({ candidates: [], complete: false })));
        }
    }

    function enqueueProfessorSearchBatch(rawName, queryText, options = {}) {
        const batchKey = `${normalizeForTokens(rawName)}|${normalizeForTokens(queryText)}`;
        const state = rmpProfessorSearchBatchState;
        if (state.pending.has(batchKey)) return state.pending.get(batchKey);

        const promise = new Promise((resolve) => {
            state.queue.push({
                batchKey,
                rawName,
                queryText,
                priority: Number(options.priority) || 0,
                resolve
            });
            if (!state.timer) state.timer = window.setTimeout(flushProfessorSearchBatch, RMP_BATCH_FLUSH_MS);
        }).finally(() => state.pending.delete(batchKey));

        state.pending.set(batchKey, promise);
        return promise;
    }

    async function searchProfessorViaAutocomplete(queryText) {
        const response = await requestGraphql("AutocompleteSearchQuery", { query: queryText });
        const edges = response?.data?.autocomplete?.teachers?.edges || [];
        const allowedIds = new Set(RMP_SCHOOLS.map((school) => String(school.globalId)));
        const allowedLegacyIds = new Set(RMP_SCHOOLS.map((school) => String(school.id)));
        const professors = professorsFromTeacherEdges(edges, null).filter((professor) => {
            const school = professor.school || {};
            const name = normalizeForTokens(professor.schoolName || school.name || "");
            return allowedIds.has(String(school.id || ""))
                || allowedLegacyIds.has(String(school.legacyId || ""))
                || name.includes("simon fraser");
        });

        appendActionLog("rmp.search.autocomplete", {
            query: queryText,
            totalEdges: edges.length,
            filteredCount: professors.length,
            sample: summarizeCandidateList(professors, queryText, 5)
        }, response && !response?.errors?.length ? "debug" : "warn", "rmp");
        return professors;
    }

    function parseSearchResultsFromHtml(html) {
        if (!html) return [];

        const doc = new DOMParser().parseFromString(html, "text/html");
        const cards = Array.from(doc.querySelectorAll('a[href*="/professor/"]'));

        return cards.map((card) => {
            const href = card.getAttribute("href") || "";
            const legacyId = parseProfessorIdFromUrl(href);
            const text = cleanText(card.textContent);

            const nameEl =
                card.querySelector('[class*="CardName"]') ||
                Array.from(card.querySelectorAll("div")).find((el) => {
                    const value = cleanText(el.textContent);
                    return value.length >= 3 && value.length <= 80 && !/\d/.test(value);
                });

            const ratingEl =
                card.querySelector('[class*="CardNumRating__CardNumRatingNumber"]') ||
                card.querySelector('[class*="CardNumRatingNumber"]');

            const difficultyMatch =
                text.match(/([0-5](?:\.\d+)?)\s*level of difficulty/i) ||
                text.match(/level of difficulty\s*([0-5](?:\.\d+)?)/i);

            const numRatingsMatch = text.match(/(\d+)\s+ratings?/i);

            return makeProfessorObject({
                legacyId,
                professorName: nameEl ? cleanText(nameEl.textContent) : "",
                rating: ratingEl ? cleanText(ratingEl.textContent) : null,
                difficulty: difficultyMatch ? difficultyMatch[1] : null,
                numRatings: numRatingsMatch ? numRatingsMatch[1] : null,
                profileUrl: legacyId ? profileUrlFromLegacyId(legacyId) : new URL(href, "https://www.ratemyprofessors.com").href
            });
        }).filter((professor) => professor.professorName);
    }

    async function searchProfessorViaHtml(queryText, school = RMP_SCHOOLS[0]) {
        const url = getSearchUrl(queryText, school?.id || SCHOOL_ID);
        const html = await requestText(url);
        const professors = parseSearchResultsFromHtml(html).map((professor) => ({
            ...professor,
            schoolName: professor.schoolName || school?.label || "",
            school: professor.school || { id: school?.globalId || "", legacyId: school?.id || "", name: school?.label || "" }
        }));
        appendActionLog("rmp.search.html", {
            query: queryText,
            school: school?.label || "",
            url,
            responseBytes: html.length,
            count: professors.length,
            hasProfessorLinks: /\/professor\/\d+/.test(html),
            hasSearchShell: /__NEXT_DATA__|Rate My Professors|professor/i.test(html),
            sample: summarizeCandidateList(professors, queryText, 5)
        }, professors.length ? "debug" : "info", "rmp");
        return professors;
    }

    function parseProfileStatsFromHtml(html) {
        if (!html) return null;

        const text = cleanText(new DOMParser().parseFromString(html, "text/html").body?.textContent || html);

        const ratingMatch =
            text.match(/([0-5](?:\.\d+)?)\s*\/\s*5\s*Overall Quality/i) ||
            text.match(/Overall Quality\s*([0-5](?:\.\d+)?)/i) ||
            text.match(/([0-5](?:\.\d+)?)\s*Overall Quality/i);

        const difficultyMatch =
            text.match(/([0-5](?:\.\d+)?)\s*Level of Difficulty/i) ||
            text.match(/Level of Difficulty\s*([0-5](?:\.\d+)?)/i);

        const numRatingsMatch = text.match(/(\d+)\s+ratings?/i);

        if (!ratingMatch && !difficultyMatch && !numRatingsMatch) return null;

        return {
            rating: ratingMatch ? SFURatings.stars(ratingMatch[1]) : null,
            difficulty: difficultyMatch ? SFURatings.stars(difficultyMatch[1]) : null,
            numRatings: numRatingsMatch ? numberOrNull(numRatingsMatch[1]) : null
        };
    }

    async function enrichProfessorFromProfile(professor) {
        if (!professor?.profileUrl || professor.profileUrl.includes("/search/")) return professor;
        if (professor.rating !== null && professor.difficulty !== null) return professor;

        const html = await requestText(professor.profileUrl);
        const stats = parseProfileStatsFromHtml(html);
        if (!stats) return professor;

        return {
            ...professor,
            rating: professor.rating ?? stats.rating,
            difficulty: professor.difficulty ?? stats.difficulty,
            numRatings: professor.numRatings ?? stats.numRatings
        };
    }

    function selectBestProfessorCandidate(rawName, candidates) {
        const byProfile = new Map();
        const byName = new Map();

        for (const candidate of Array.isArray(candidates) ? candidates : []) {
            if (!candidate) continue;
            const key = candidate.profileUrl || candidate.legacyId || normalizeForTokens(candidate.professorName);
            if (!key) continue;
            if (candidate.profileUrl || candidate.legacyId) {
                const previous = byProfile.get(key);
                byProfile.set(key, previous?.topTags?.length && !candidate.topTags?.length
                    ? { ...candidate, topTags: previous.topTags }
                    : candidate);
            } else {
                byName.set(key, candidate);
            }
        }

        const uniqueCandidates = [...byProfile.values(), ...byName.values()];
        let best = null;
        let bestScore = 0;

        for (const candidate of uniqueCandidates) {
            const identity = professorIdentityMatch(rawName, candidate.professorName);
            if (!identity.ok) continue;
            const score = professorMatchScore(rawName, candidate.professorName);
            if (score > bestScore) {
                bestScore = score;
                best = { ...candidate, matchReason: identity.reason };
            }
        }

        return { best, bestScore, uniqueCandidates };
    }

    function hasUsableProfessorMatch(rawName, candidates, minScore = 0.72) {
        const selected = selectBestProfessorCandidate(rawName, candidates);
        return Boolean(selected.best && selected.bestScore >= minScore);
    }

    async function collectProfessorCandidatesSequentially(rawName, searchQueries, options = {}) {
        const candidates = [];
        const limitedQueries = searchQueries.slice(0, 2);
        let complete = limitedQueries.length > 0;

        for (const queryText of limitedQueries) {
            if (isRmpGraphqlRateLimited()) return { candidates, complete: false };
            try {
                const result = await enqueueProfessorSearchBatch(rawName, queryText, options);
                candidates.push(...result.candidates);
                complete = complete && result.complete;
            } catch (error) {
                complete = false;
                appendActionLog("rmp.professor.graphqlStepException", {
                    raw: rawName,
                    query: queryText,
                    mode: "batched-burnaby-first",
                    error: String(error && error.message ? error.message : error)
                }, "warn", "rmp");
            }
            if (hasUsableProfessorMatch(rawName, candidates)) break;
        }

        return { candidates, complete };
    }

    async function findBestProfessor(rawName, requestOptions = {}) {

        const cacheKey = `professor-v9:${normalizeForTokens(rawName)}`;
        const cached = cacheGet(cacheKey);
        if (cached?.id || cached?.legacyId || cached?.confirmedMissing) {
            appendActionLog("rmp.professor.cacheHit", { raw: rawName, cacheKey }, "debug", "rmp");
            return cached.confirmedMissing ? null : cached;
        }

        const promiseKey = `promise:${cacheKey}`;
        if (memoryCache.has(promiseKey)) {
            appendActionLog("rmp.professor.promiseHit", { raw: rawName, cacheKey }, "debug", "rmp");
            return memoryCache.get(promiseKey);
        }

        const startedAt = Date.now();
        const promise = (async () => {
            const sharedCached = await sharedCacheGet(cacheKey);
            if (sharedCached?.id || sharedCached?.legacyId || sharedCached?.confirmedMissing) {
                appendActionLog("rmp.professor.sharedCacheHit", { raw: rawName, cacheKey }, "debug", "rmp");
                return sharedCached.confirmedMissing ? null : sharedCached;
            }

            const searchQueries = unique([
                ...buildNameVariants(rawName),
                rawName,
                removeParentheses(rawName)
            ]).filter(Boolean).slice(0, 8);

            appendActionLog("rmp.professor.searchStart", {
                raw: rawName,
                normalized: normalizeForTokens(rawName),
                searchQueries,
                schools: RMP_SCHOOLS.map((school) => `${school.label} (${school.id})`)
            }, "info", "rmp");

            const candidates = [];
            let searchComplete = false;

            try {
                const result = await collectProfessorCandidatesSequentially(rawName, searchQueries, requestOptions);
                candidates.push(...result.candidates);
                searchComplete = result.complete;
                appendActionLog("rmp.professor.graphqlComplete", {
                    raw: rawName,
                    resultSets: Math.min(searchQueries.length, 2),
                    mode: "batched-burnaby-first",
                    fulfilled: candidates.length ? "partial" : 0,
                    candidates: candidates.length,
                    cooldownMs: getRmpGraphqlRateLimitRemainingMs(),
                    sample: summarizeCandidateList(candidates, rawName, 8)
                }, candidates.length ? "debug" : "info", "rmp");
            } catch (error) {
                appendActionLog("rmp.professor.graphqlException", {
                    raw: rawName,
                    error: String(error && error.message ? error.message : error)
                }, "warn", "rmp");
            }

            let selected = selectBestProfessorCandidate(rawName, candidates);

            if (!selected.best || selected.bestScore < 0.58) {
                let autocompleteResultSets = 0;
                try {
                    for (const query of searchQueries.slice(0, 3)) {
                        if (isRmpGraphqlRateLimited()) break;
                        const result = await searchProfessorViaAutocomplete(query);
                        autocompleteResultSets += 1;
                        if (Array.isArray(result) && result.length) {
                            candidates.push(...result);
                            selected = selectBestProfessorCandidate(rawName, candidates);
                            if (selected.best && selected.bestScore >= 0.72) break;
                        }
                    }
                    selected = selectBestProfessorCandidate(rawName, candidates);
                    appendActionLog("rmp.professor.autocompleteComplete", {
                        raw: rawName,
                        resultSets: autocompleteResultSets,
                        candidates: candidates.length,
                        bestScore: Math.round((selected.bestScore || 0) * 100) / 100,
                        cooldownMs: getRmpGraphqlRateLimitRemainingMs(),
                        sample: summarizeCandidateList(candidates, rawName, 8)
                    }, "debug", "rmp");
                } catch (error) {
                    appendActionLog("rmp.professor.autocompleteException", {
                        raw: rawName,
                        error: String(error && error.message ? error.message : error)
                    }, "warn", "rmp");
                }
            }

            // RMP HTML search is slower and sometimes renders as a shell, but it is useful as a fallback.
            // Keep it bounded and sequential so one bad page cannot flood RMP or freeze CourSys.
            if (!selected.best || selected.bestScore < 0.58) {
                let htmlResultSets = 0;
                try {
                    outerHtmlSearch:
                    for (const queryText of searchQueries.slice(0, 3)) {
                        for (const school of RMP_SCHOOLS) {
                            const result = await searchProfessorViaHtml(queryText, school);
                            htmlResultSets += 1;
                            if (Array.isArray(result) && result.length) {
                                candidates.push(...result);
                                selected = selectBestProfessorCandidate(rawName, candidates);
                                if (selected.best && selected.bestScore >= 0.72) break outerHtmlSearch;
                            }
                        }
                    }
                    selected = selectBestProfessorCandidate(rawName, candidates);
                    appendActionLog("rmp.professor.htmlComplete", {
                        raw: rawName,
                        resultSets: htmlResultSets,
                        candidates: candidates.length,
                        bestScore: Math.round((selected.bestScore || 0) * 100) / 100,
                        sample: summarizeCandidateList(candidates, rawName, 8)
                    }, "debug", "rmp");
                } catch (error) {
                    appendActionLog("rmp.professor.htmlException", {
                        raw: rawName,
                        error: String(error && error.message ? error.message : error)
                    }, "warn", "rmp");
                }
            }

            const { best, bestScore } = selected;

            if (!best || bestScore < 0.58) {
                appendActionLog("rmp.matchMissing", {
                    raw: rawName,
                    normalized: normalizeForTokens(rawName),
                    searchQueries,
                    bestScore: Math.round((bestScore || 0) * 100) / 100,
                    candidates: selected.uniqueCandidates?.length || 0,
                    candidateSample: summarizeCandidateList(selected.uniqueCandidates || candidates, rawName, 12)
                }, "warn", "rmp");
                // Only the scoped GraphQL searches can confirm a miss for both campuses.
                if (searchComplete && !isRmpGraphqlRateLimited()) {
                    const miss = { confirmedMissing: true };
                    if (startedAt > derivedCacheClearedAt) cacheSet(cacheKey, miss);
                    await sharedCacheSet(cacheKey, miss, startedAt);
                }
                return null;
            }

            const professor = await enrichProfessorFromProfile({ ...best, matchScore: bestScore });
            appendActionLog("rmp.match", {
                raw: rawName,
                matched: professor.professorName || "",
                school: professor.schoolName || professor.school?.name || "",
                score: Math.round((bestScore || 0) * 100) / 100,
                ratings: professor.numRatings ?? "",
                rating: professor.rating ?? "",
                profileUrl: professor.profileUrl || ""
            }, "info", "rmp");
            if (startedAt > derivedCacheClearedAt) cacheSet(cacheKey, professor);
            sharedCacheSet(cacheKey, professor, startedAt).catch(() => {});
            return professor;
        })();

        setMemoryCache(promiseKey, promise);
        releaseMemoryRequest(promiseKey, promise);
        return promise;
    }

    async function requestRatingsPagesViaGraphqlBatch(entries) {
        const batch = (Array.isArray(entries) ? entries : []).filter((entry) => entry?.professor?.id).slice(0, RMP_RATINGS_BATCH_SIZE);
        const output = new Map();
        if (!batch.length) return output;

        const variables = {};
        batch.forEach((entry, index) => {
            variables[`id${index}`] = entry.professor.id;
            variables[`first${index}`] = Math.max(1, Math.min(100, Math.trunc(entry.first)));
            variables[`after${index}`] = entry.after || null;
        });
        const operation = batch.some(entry => entry.history) ? "BatchTeacherHistoryQuery" : "BatchTeacherRatingsPageQuery";
        const response = await requestGraphql(operation, variables);
        batch.forEach((entry, index) => {
            output.set(entry.batchKey, response?.data?.[`teacher${index}`] || null);
        });
        appendActionLog("rmp.ratings.graphqlBatch", {
            requested: batch.length,
            returned: Array.from(output.values()).filter(Boolean).length,
            pageSize: batch.map((entry) => entry.first),
            errors: Array.isArray(response?.errors) ? response.errors.slice(0, 3).map((error) => cleanText(error?.message || error || "").slice(0, 240)) : []
        }, response && !response?.errors?.length ? "debug" : "warn", "rmp");
        return output;
    }

    async function processRatingsPageBatchChunk(chunk) {
        let resultMap = new Map();
        try {
            resultMap = await requestRatingsPagesViaGraphqlBatch(chunk);
        } catch (error) {
            appendActionLog("rmp.ratings.graphqlBatchException", {
                requested: chunk.length,
                error: String(error?.message || error || "error")
            }, "warn", "rmp");
        }
        chunk.forEach((entry) => entry.resolve(resultMap.get(entry.batchKey) || null));
    }

    function flushRatingsPageBatch() {
        const state = rmpRatingsPageBatchState;
        if (state.timer) {
            window.clearTimeout(state.timer);
            state.timer = null;
        }
        const queued = state.queue.splice(0, state.queue.length)
            .sort((a, b) => (Number(b.priority) || 0) - (Number(a.priority) || 0));
        for (let index = 0; index < queued.length; index += RMP_RATINGS_BATCH_SIZE) {
            const chunk = queued.slice(index, index + RMP_RATINGS_BATCH_SIZE);
            processRatingsPageBatchChunk(chunk).catch(() => chunk.forEach((entry) => entry.resolve(null)));
        }
    }

    function enqueueRatingsPageBatch(professor, after, first, options = {}) {
        const batchKey = `${professor?.id || ""}|${after || "first"}|${first}|${Boolean(options.history)}`;
        const state = rmpRatingsPageBatchState;
        if (state.pending.has(batchKey)) return state.pending.get(batchKey);
        const promise = new Promise((resolve) => {
            state.queue.push({
                batchKey,
                history: Boolean(options.history),
                professor,
                after,
                first,
                priority: Number(options.priority) || 0,
                resolve
            });
            if (!state.timer) state.timer = window.setTimeout(flushRatingsPageBatch, RMP_BATCH_FLUSH_MS);
        }).finally(() => state.pending.delete(batchKey));
        state.pending.set(batchKey, promise);
        return promise;
    }

    async function fetchCourseRatingsViaGraphql(professor, courseCode, options = {}) {
        if (!professor?.id || !normalizeCourseCode(courseCode)) return null;
        if (isRmpGraphqlRateLimited()) return null;

        const settings = loadSettings();
        const mode = options.courseMode === "warning" ? "warning" : "course";
        const configuredMax = Math.max(1, Math.min(Number(settings.maxGraphqlPages) || DEFAULT_SETTINGS.maxGraphqlPages, 8));
        const requestedMax = Number(options.maxPages) || (mode === "warning" ? 2 : 4);
        const maxPages = Math.max(1, Math.min(configuredMax, requestedMax));
        const minMatches = Math.max(1, Number(options.minMatches) || (mode === "warning" ? 2 : 5));
        const minPages = Math.max(1, Number(options.minPages) || (mode === "warning" ? 1 : 2));
        const normalizedCourse = normalizeCourseCode(courseCode);
        const cacheKey = `course-ratings-v3:${professor.legacyId || professor.id}:${normalizedCourse}:${mode}:p${maxPages}`;
        const cached = cacheGet(cacheKey, RMP_COURSE_CACHE_MS);
        if (cached) return cached;

        const promiseKey = `promise:${cacheKey}`;
        if (memoryCache.has(promiseKey)) return memoryCache.get(promiseKey);

        const startedAt = Date.now();
        const promise = (async () => {
            const sharedCached = await sharedCacheGet(cacheKey, RMP_COURSE_CACHE_MS);
            if (sharedCached) return sharedCached;

            const matching = [];
            let after = null;
            let pagesFetched = 0;
            let totalFetched = 0;
            let receivedValidPage = false;
            let complete = false;

            while (pagesFetched < maxPages && !isRmpGraphqlRateLimited()) {
                const node = await enqueueRatingsPageBatch(
                    professor,
                    after,
                    Math.max(1, Math.min(Number(settings.graphqlPageSize) || DEFAULT_SETTINGS.graphqlPageSize, 40)),
                    options
                );
                if (!node) break;
                receivedValidPage = true;
                pagesFetched += 1;
                const edges = node?.ratings?.edges || [];
                const ratings = edges.map((edge) => edge?.node).filter(Boolean);
                totalFetched += ratings.length;
                matching.push(...ratings.filter((rating) => courseMatches(rating.class, normalizedCourse)));

                const pageInfo = node?.ratings?.pageInfo;
                if (!pageInfo?.hasNextPage || !pageInfo?.endCursor) {
                    complete = true;
                    break;
                }
                if (matching.length >= minMatches && pagesFetched >= minPages) break;
                after = pageInfo.endCursor;
            }

            if (!receivedValidPage) return null;
            const result = {
                source: "graphql-batch",
                mode,
                totalFetched,
                pagesFetched,
                complete,
                ratings: matching
            };
            if (startedAt > derivedCacheClearedAt) cacheSet(cacheKey, result);
            sharedCacheSet(cacheKey, result, startedAt).catch(() => {});
            return result;
        })();

        setMemoryCache(promiseKey, promise);
        releaseMemoryRequest(promiseKey, promise);
        return promise;
    }

    function normalizeCourseCode(courseCode) {
        const text = cleanText(courseCode);
        const match = text.match(/\b([A-Z]{2,5})[\s._-]*([0-9]{3}[A-Z]?)(?![0-9])\b/i);
        if (!match) return null;
        return `${match[1]}${match[2]}`.toUpperCase();
    }

    function getDisplayCourseCode(courseCode) {
        const normalized = normalizeCourseCode(courseCode);
        return normalized ? prettyCourseCodeForDisplay(normalized) : "this course";
    }

    function courseMatches(reviewClass, courseCode) {
        const target = normalizeCourseCode(courseCode);
        const review = normalizeCourseCode(reviewClass);
        if (!target || !review) return false;
        return review === target || review.includes(target) || target.includes(review);
    }

    function average(values) {
        return SFURatings.average(values);
    }

    function looksLikeAbbreviatedInstructorName(name) {
        const cleaned = canonicalizeInstructorName(name);
        if (!cleaned) return false;
        if (/\b[A-Z]\.\s*/.test(cleaned)) return true;
        const alphaTokens = stripAccents(cleaned).match(/[A-Za-z]+/g) || [];
        if (alphaTokens.length < 2) return true;
        return alphaTokens.some((token, index) => index < alphaTokens.length - 1 && token.length === 1);
    }

    function getInstructorAbbrevParts(name) {
        const cleaned = canonicalizeInstructorName(name);
        const alphaTokens = (stripAccents(cleaned).match(/[A-Za-z]+/g) || []).map((token) => token.toLowerCase());
        if (!alphaTokens.length) return null;
        const last = alphaTokens[alphaTokens.length - 1];
        const firstParts = alphaTokens.slice(0, -1);
        const initials = firstParts.map((token) => token[0]).filter(Boolean);
        return { last, initials, firstParts };
    }

    function abbreviatedInstructorMatchesCandidate(rawName, candidateName) {
        const raw = getInstructorAbbrevParts(rawName);
        const candidateTokens = getTokens(candidateName);
        if (!raw || !raw.last || !candidateTokens.length) return false;
        if (!tokenListHasMatch(candidateTokens, raw.last)) return false;
        if (!raw.initials.length) return true;
        return raw.initials.some((initial) => candidateTokens.some((token) => token.startsWith(initial)));
    }

    function chooseBestFullInstructorAlias(entry, rawName) {
        const aliases = unique([entry?.displayName, entry?.name, ...(entry?.aliases || [])]);
        const fullAliases = aliases.filter((alias) => !looksLikeAbbreviatedInstructorName(alias) && getTokens(alias).length >= 2);
        const matchingFull = fullAliases.find((alias) => abbreviatedInstructorMatchesCandidate(rawName, alias));
        return matchingFull || fullAliases[0] || entry?.displayName || entry?.name || rawName;
    }

    async function resolveInstructorSearchName(rawName, courseCode) {
        const normalizedCourse = normalizeCourseCode(courseCode);
        if (!normalizedCourse || !looksLikeAbbreviatedInstructorName(rawName)) return rawName;

        const cacheKey = `resolved-instructor-name-v2:${normalizeForTokens(rawName)}:${normalizedCourse}`;
        if (memoryCache.has(cacheKey)) return memoryCache.get(cacheKey);

        const promise = (async () => {
            const instructorFetch = await fetchCoursysInstructorRows(normalizedCourse, { fullTimeoutMs: 22000 });
            const instructors = Array.isArray(instructorFetch?.instructors) ? instructorFetch.instructors : [];
            const matches = instructors
                .filter((entry) => unique([entry.displayName, entry.name, ...(entry.aliases || [])]).some((alias) => abbreviatedInstructorMatchesCandidate(rawName, alias)))
                .sort((a, b) => (Number(b.offerings) || 0) - (Number(a.offerings) || 0));

            if (!matches.length) return rawName;

            const resolved = chooseBestFullInstructorAlias(matches[0], rawName);
            if (normalizeForTokens(resolved) && normalizeForTokens(resolved) !== normalizeForTokens(rawName)) {
                appendActionLog("rmp.resolveInstructorAlias", {
                    raw: rawName,
                    resolved,
                    course: getDisplayCourseCode(normalizedCourse),
                    source: instructorFetch?.source || "coursys"
                });
            }
            return resolved || rawName;
        })();

        setMemoryCache(cacheKey, promise);
        return promise;
    }

    async function fetchCourseStats(professor, courseCode, options = {}) {
        const normalizedCourse = normalizeCourseCode(courseCode);
        if (!professor || !normalizedCourse) return { rating: null, difficulty: null, count: 0, source: "none" };

        const mode = options.courseMode === "warning" ? "warning" : "course";
        const cacheKey = `course-stats-v5:${professor.legacyId || professor.profileUrl}:${normalizedCourse}:${mode}`;
        const cached = cacheGet(cacheKey, RMP_COURSE_CACHE_MS);
        if (cached) return cached;

        const promiseKey = `promise:${cacheKey}`;
        if (memoryCache.has(promiseKey)) return memoryCache.get(promiseKey);

        const startedAt = Date.now();
        const promise = (async () => {
            const shared = await sharedCacheGet(cacheKey);
            if (shared) return shared;
            let stats = { rating: null, difficulty: null, count: 0, source: "none" };

            try {
                const courseRatings = await fetchCourseRatingsViaGraphql(professor, normalizedCourse, options);
                if (!courseRatings) {
                    return {
                        rating: null,
                        difficulty: null,
                        count: 0,
                        source: isRmpGraphqlRateLimited() ? "rmp-graphql-cooldown" : "ratings-unavailable"
                    };
                }
                const matching = courseRatings.ratings || [];

                if (matching.length) {
                    stats = {
                        rating: average(matching.map((rating) => rating.helpfulRating)),
                        difficulty: average(matching.map((rating) => rating.difficultyRating)),
                        count: matching.length,
                        source: `course-ratings-${mode}`,
                        totalFetched: courseRatings.totalFetched,
                        pagesFetched: courseRatings.pagesFetched,
                        complete: Boolean(courseRatings.complete)
                    };
                } else {
                    stats = {
                        rating: null,
                        difficulty: null,
                        count: 0,
                        source: "no-course-reviews",
                        totalFetched: courseRatings.totalFetched,
                        pagesFetched: courseRatings.pagesFetched,
                        complete: Boolean(courseRatings.complete)
                    };
                }
            } catch {
                // Ignore course-specific GraphQL errors.
            }

            if (!["none", "ratings-unavailable", "rmp-graphql-cooldown"].includes(stats.source)) {
                if (startedAt > derivedCacheClearedAt) cacheSet(cacheKey, stats);
                sharedCacheSet(cacheKey, stats, startedAt).catch(() => {});
            }
            return stats;
        })();

        setMemoryCache(promiseKey, promise);
        releaseMemoryRequest(promiseKey, promise);
        return promise;
    }

    async function getProfessorDisplayData(rawName, courseCode, scopeOverride = null, requestOptions = {}) {
        const scope = scopeOverride || loadSettings().ratingScope;
        const normalizedCourseForKey = normalizeCourseCode(courseCode) || "";
        const courseModeForKey = scope === "course" && requestOptions.courseMode === "warning" ? "warning" : "standard";
        const requestVariantForKey = cleanText(requestOptions.cacheVariant || "default").replace(/[^a-z0-9_-]+/gi, "-") || "default";
        const displayCacheKey = `display-data-v11:${normalizeForTokens(rawName)}:${normalizedCourseForKey}:${scope}:${courseModeForKey}:${requestVariantForKey}`;
        if (memoryCache.has(displayCacheKey)) return memoryCache.get(displayCacheKey);

        const promise = (async () => {
            const searchName = requestOptions.skipCourseAliasResolution
                ? rawName
                : await resolveInstructorSearchName(rawName, courseCode);
            const professor = await findBestProfessor(searchName, requestOptions);
            if (!professor) {
                return {
                    professor: null,
                    scope: "none",
                    requestedScope: scope,
                    courseCode,
                    rating: null,
                    difficulty: null,
                    count: 0,
                    source: "not-found"
                };
            }

            if (scope === "course") {
                const normalizedCourse = normalizeCourseCode(courseCode);
                const courseStats = normalizedCourse
                    ? await fetchCourseStats(professor, courseCode, requestOptions)
                    : { rating: null, difficulty: null, count: 0, source: "no-course-code" };

                if (courseStats.rating !== null || courseStats.difficulty !== null) {
                    return {
                        professor,
                        scope: "course",
                        requestedScope: "course",
                        courseCode: normalizedCourse || courseCode,
                        rating: courseStats.rating,
                        difficulty: courseStats.difficulty,
                        count: courseStats.count,
                        source: courseStats.source,
                        totalFetched: courseStats.totalFetched || null,
                        pagesFetched: courseStats.pagesFetched || null,
                        complete: courseStats.complete !== false
                    };
                }

                return {
                    professor,
                    scope: "overall",
                    requestedScope: "course",
                    fallbackFromCourse: true,
                    courseCode: normalizedCourse || courseCode,
                    rating: professor.rating,
                    difficulty: professor.difficulty,
                    count: professor.numRatings,
                    source: "overall-fallback",
                    courseStatsSource: courseStats.source,
                    courseStatsCount: courseStats.count || 0
                };
            }

            return {
                professor,
                scope: "overall",
                requestedScope: "overall",
                courseCode,
                rating: professor.rating,
                difficulty: professor.difficulty,
                count: professor.numRatings,
                source: "overall"
            };
        })();

        setMemoryCache(displayCacheKey, promise);
        promise.then((data) => {
            if (!data || data.source === "not-found") memoryCache.delete(displayCacheKey);
        }).catch(() => memoryCache.delete(displayCacheKey));
        return promise;
    }

    function formatNumber(value) {
        return numberOrNull(value)?.toFixed(1) ?? "?";
    }

    function getColumnIndexByHeaderText(words) {
        const headers = Array.from(document.querySelectorAll("#courses thead th"));

        return headers.findIndex((th) => {
            const text = cleanText(th.textContent + " " + (th.getAttribute("aria-label") || "")).toLowerCase();
            return words.some((word) => text.includes(word));
        });
    }

    function getInstructorColumnIndex() {
        return getColumnIndexByHeaderText(["instructor"]);
    }

    function getCourseColumnIndex() {
        return getColumnIndexByHeaderText(["course"]);
    }

    function getCourseCodeFromText(text) {
        const match = cleanText(text).match(/\b([A-Z]{2,5})[\s._-]*([0-9]{3}[A-Z]?)(?![0-9])\b/i);
        if (!match) return null;
        return `${match[1].toUpperCase()} ${match[2].toUpperCase()}`;
    }


    function compactCourseCode(courseCode) {
        return cleanText(courseCode).replace(/\s+/g, "").toUpperCase();
    }

    function prettyCourseCodeForDisplay(courseCode) {
        const match = compactCourseCode(courseCode).match(/^([A-Z]{2,5})([0-9]{3}[A-Z]?)$/);
        if (!match) return cleanText(courseCode).toUpperCase();
        return `${match[1]} ${match[2]}`;
    }

    function getCourseDiggersFallbackUrl(courseCode) {
        const pretty = prettyCourseCodeForDisplay(courseCode);
        return `https://www.coursediggers.com/?q=${encodeURIComponent(pretty)}`;
    }

    function getCourseDiggersShowUrlFromId(courseId) {
        return `https://www.coursediggers.com/pages/show?utf8=%E2%9C%93&digger%5Bcourse_id%5D=${encodeURIComponent(String(courseId))}&commit=GO`;
    }

    // Local SFU CourseDiggers course table.
    const KNOWN_COURSEDIGGERS_IDS = {
        // Computing Science / Software Systems / MACM / STAT seed map.
        // Direct CourseDiggers course_id values.
        CMPT102: "54",
        CMPT105W: "95",
        CMPT106: "99",
        CMPT110: "109",
        CMPT120: "130",
        CMPT125: "148",
        CMPT128: "153",
        CMPT130: "155",
        CMPT135: "174",
        CMPT165: "227",
        CMPT166: "228",
        CMPT225: "456",
        CMPT276: "608",
        CMPT295: "10208",
        CMPT300: "648",
        CMPT307: "763",
        CMPT310: "795",
        CMPT320: "900",
        CMPT354: "1245",
        CMPT371: "1358",
        CMPT376W: "1401",
        CMPT383: "1443",
        CMPT431: "1878",
        CMPT454: "2107",
        CMPT471: "2227",
        MACM101: "28",
        MACM201: "306",
        STAT100: "22",
        STAT101: "47",
        STAT201: "308",
        STAT270: "598",
        STAT285: "630",
        STAT305: "751",

        // Math courses
        MATH100: "20",
        MATH150: "202",
        MATH151: "208",
        MATH152: "210",
        MATH154: "212",
        MATH155: "213",
        MATH157: "214",
        MATH190: "251",
        MATH232: "489",
        MATH240: "510",
        MATH251: "548",
        MATH310: "809",

        // Science / engineering examples from CourseDiggers SFU pages
        BISC100: "19",
        BISC101: "44",
        BISC102: "66",
        BISC202: "317",
        BISC300: "666",
        BISC303: "721",
        BISC316: "874",
        BISC318: "890",
        BISC357: "1278",
        CHEM121: "140",
        CHEM122: "144",
        CHEM126: "151",
        CHEM281: "620",
        CHEM282: "623",
        CHEM283: "625",
        CHEM286: "633",
        PHYS100: "21",
        PHYS101: "46",
        PHYS102: "67",
        PHYS121: "141",
        PHYS190: "252",
        PHYS285: "629",
        MSE250: "537",

        // Business / arts / social science examples from CourseDiggers SFU pages
        BUS272: "600",
        BUS303: "719",
        BUS361: "1303",
        BUS381: "1429",
        CRIM330: "1027",
        SA101: "41",
        SA327: "1009",
        ECON102: "58",
        ECON103: "72",
        ECON104: "83",
        ECON105: "92",
        ECON201: "284",
        ECON302: "698",
        PSYC100: "11",
        PSYC106: "102",
        PSYC221: "432",
        PSYC268: "593",
        PSYC280: "616",
        PSYC300W: "671",
        ENGL103W: "78",
        ENGL111W: "10383",
        ENGL112W: "10384",
        ENGL114W: "10386",
        ENGL115W: "10387",
        ENGL199W: "267"
    };

    // Merge the bundled prebuilt map so every user gets the same CourseDiggers IDs immediately.
    try {
        if (typeof window !== "undefined" && window.SFU_COURSEDIGGERS_PREBUILT_MAP && typeof window.SFU_COURSEDIGGERS_PREBUILT_MAP === "object") {
            Object.assign(KNOWN_COURSEDIGGERS_IDS, window.SFU_COURSEDIGGERS_PREBUILT_MAP);
        }
    } catch {
        // If the bundled map cannot be read, the small seed map above still works.
    }

    const COURSEDIGGERS_FULL_INDEX = {
        minId: 1,
        maxId: 20375,
        concurrency: 6,
        chunkSize: 60,
        saveEveryChunks: 4,
        storageKey: "coursediggers-sfu-course-map-v2-html",
        // Scanner uses CourseDiggers show pages directly and verifies Simon Fraser University in HTML.
        sfuDataSourceIds: new Set([3, 4, "3", "4"])
    };


    const SFU_CALENDAR_COURSE_INDEX = {
        storageKey: "sfu-calendar-current-course-list-v1",
        defaultCoursesUrl: "https://www.sfu.ca/students/calendar/2026/summer/courses.html",
        subjectConcurrency: 5,
        requestTimeoutMs: 12000
    };

    const courseDiggersIndexRuntime = {
        promise: null,
        active: false,
        pauseRequested: false,
        lastStatus: null,
        listeners: new Set()
    };


    const sfuCalendarCourseRuntime = {
        promise: null,
        active: false,
        lastStatus: null,
        listeners: new Set()
    };

    function getCourseDiggersDataUrlFromId(courseId) {
        return `https://www.coursediggers.com/data/${encodeURIComponent(String(courseId))}.json`;
    }

    function requestJsonNoMemoryCache(url, timeout = 9000, options = {}) {
        return new Promise((resolve) => {
            requestThroughWorker({
                method: "GET",
                url,
                headers: { "Accept": "application/json,text/plain,*/*", "X-Requested-With": "XMLHttpRequest" },
                timeout,
                bypassCache: Boolean(options.bypassCache),
                onload: (res) => {
                    if (res.status < 200 || res.status >= 300) {
                        resolve(null);
                        return;
                    }
                    try {
                        resolve(JSON.parse(res.responseText || "null"));
                    } catch {
                        resolve(null);
                    }
                },
                onerror: () => resolve(null),
                ontimeout: () => resolve(null)
            });
        });
    }

    function createEmptyCourseDiggersIndex() {
        return {
            map: {},
            scannedUntil: COURSEDIGGERS_FULL_INDEX.minId - 1,
            complete: false,
            startedAt: 0,
            updatedAt: 0,
            count: 0,
            version: 1
        };
    }

    function loadCourseDiggersFullIndex() {
        try {
            const raw = localStorage.getItem(STORAGE_PREFIX + COURSEDIGGERS_FULL_INDEX.storageKey);
            if (!raw) return createEmptyCourseDiggersIndex();
            const parsed = JSON.parse(raw);
            return {
                ...createEmptyCourseDiggersIndex(),
                ...parsed,
                map: parsed && typeof parsed.map === "object" && parsed.map ? parsed.map : {}
            };
        } catch {
            return createEmptyCourseDiggersIndex();
        }
    }

    function saveCourseDiggersFullIndex(index) {
        try {
            index.count = Object.keys(index.map || {}).length;
            index.updatedAt = Date.now();
            localStorage.setItem(STORAGE_PREFIX + COURSEDIGGERS_FULL_INDEX.storageKey, JSON.stringify(index));
        } catch {
            // localStorage can be full or blocked. The built-in seed map and live search still work.
        }
    }

    function resetCourseDiggersFullIndex() {
        courseDiggersIndexRuntime.pauseRequested = false;
        try {
            localStorage.removeItem(STORAGE_PREFIX + COURSEDIGGERS_FULL_INDEX.storageKey);
        } catch {
            // Ignore storage errors.
        }
    }

    function requestCourseDiggersHtmlNoMemoryCache(url, timeout = 9000, bypassCache = false) {
        return new Promise((resolve) => {
            requestThroughWorker({
                url,
                timeout,
                bypassCache,
                priority: 0,
                onload: (res) => {
                    if (res.status < 200 || res.status >= 300) {
                        resolve("");
                        return;
                    }
                    resolve(res.responseText || "");
                },
                onerror: () => resolve(""),
                ontimeout: () => resolve("")
            });
        });
    }


    function requestSfuCalendarHtmlNoMemoryCache(url, timeout = SFU_CALENDAR_COURSE_INDEX.requestTimeoutMs, bypassCache = false) {
        return new Promise((resolve) => {
            requestThroughWorker({
                url,
                timeout,
                bypassCache,
                priority: 0,
                onload: (res) => {
                    if (res.status < 200 || res.status >= 300) {
                        resolve("");
                        return;
                    }
                    resolve(res.responseText || "");
                },
                onerror: () => resolve(""),
                ontimeout: () => resolve("")
            });
        });
    }

    function escapeRegExp(value) {
        return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }

    function getCurrentSfuCalendarCoursesUrl() {
        try {
            const url = new URL(window.location.href);
            const match = url.pathname.match(/^\/students\/calendar\/(\d{4})\/([a-z]+)(?:\/.*)?$/i);
            if (url.hostname === "www.sfu.ca" && match) {
                return `https://www.sfu.ca/students/calendar/${match[1]}/${match[2].toLowerCase()}/courses.html`;
            }
        } catch {
            // Fall back to the current public calendar used when /students/calendar/ redirects.
        }
        return SFU_CALENDAR_COURSE_INDEX.defaultCoursesUrl;
    }

    function createEmptySfuCalendarCourseIndex() {
        return {
            courses: {},
            subjects: {},
            sourceUrl: getCurrentSfuCalendarCoursesUrl(),
            count: 0,
            subjectCount: 0,
            updatedAt: 0,
            version: 1
        };
    }

    function loadSfuCalendarCourseIndex() {
        try {
            const raw = localStorage.getItem(STORAGE_PREFIX + SFU_CALENDAR_COURSE_INDEX.storageKey);
            if (!raw) return createEmptySfuCalendarCourseIndex();
            const parsed = JSON.parse(raw);
            return {
                ...createEmptySfuCalendarCourseIndex(),
                ...parsed,
                courses: parsed && typeof parsed.courses === "object" && parsed.courses ? parsed.courses : {},
                subjects: parsed && typeof parsed.subjects === "object" && parsed.subjects ? parsed.subjects : {}
            };
        } catch {
            return createEmptySfuCalendarCourseIndex();
        }
    }

    function saveSfuCalendarCourseIndex(index) {
        try {
            index.count = Object.keys(index.courses || {}).length;
            index.subjectCount = Object.keys(index.subjects || {}).length;
            index.updatedAt = Date.now();
            localStorage.setItem(STORAGE_PREFIX + SFU_CALENDAR_COURSE_INDEX.storageKey, JSON.stringify(index));
        } catch {
            // Ignore storage errors. The visible page extraction still works.
        }
    }

    function resetSfuCalendarCourseIndex() {
        try {
            localStorage.removeItem(STORAGE_PREFIX + SFU_CALENDAR_COURSE_INDEX.storageKey);
        } catch {
            // Ignore storage errors.
        }
    }

    function parseSfuCalendarSubjectLinks(html, sourceUrl) {
        const doc = new DOMParser().parseFromString(html || "", "text/html");
        const links = [];
        const seen = new Set();
        for (const anchor of Array.from(doc.querySelectorAll('a[href*="/courses/"]'))) {
            const href = anchor.getAttribute("href") || "";
            const codeMatch = (anchor.textContent || "").match(/\(([A-Z]{2,5})\)/) || href.match(/\/courses\/([a-z]{2,5})\.html/i);
            if (!codeMatch) continue;
            const subject = codeMatch[1].toUpperCase();
            if (seen.has(subject)) continue;
            let url = "";
            try {
                url = new URL(href, sourceUrl).href;
            } catch {
                continue;
            }
            seen.add(subject);
            links.push({ subject, url });
        }
        return links.sort((a, b) => a.subject.localeCompare(b.subject));
    }

    function parseSfuCalendarCourseCodesFromSubjectHtml(html, subject) {
        const decoded = decodeHtmlEntities(html || "");
        const result = new Set();
        const re = new RegExp(`\\b${escapeRegExp(subject)}\\s*([0-9]{3}[A-Z]?)\\b`, "gi");
        let match;
        while ((match = re.exec(decoded))) {
            const pretty = `${subject} ${String(match[1]).toUpperCase()}`;
            result.add(pretty);
        }
        return Array.from(result).sort((a, b) => compactCourseCode(a).localeCompare(compactCourseCode(b)));
    }

    function getSfuCalendarStatusText() {
        const index = loadSfuCalendarCourseIndex();
        const status = sfuCalendarCourseRuntime.lastStatus || {};
        const count = Math.max(index.count || 0, status.count || 0);
        const subjectCount = Math.max(index.subjectCount || 0, status.subjectCount || 0);
        if (sfuCalendarCourseRuntime.active) {
            const current = status.currentSubject ? `, now ${status.currentSubject}` : "";
            return `SFU Calendar: loading ${subjectCount || "all"} subjects${current}, found ${count} courses.`;
        }
        if (count > 0) return `SFU Calendar: ${count} courses from ${subjectCount} subjects loaded.`;
        return "SFU Calendar: course list not loaded yet.";
    }

    function notifySfuCalendarListeners(status) {
        sfuCalendarCourseRuntime.lastStatus = status;
        for (const listener of sfuCalendarCourseRuntime.listeners) {
            try {
                listener(status);
            } catch {
                // Ignore listener failures.
            }
        }
    }

    async function buildSfuCalendarCourseList(options = {}) {
        if (sfuCalendarCourseRuntime.promise && !options.force) return sfuCalendarCourseRuntime.promise;

        sfuCalendarCourseRuntime.promise = (async () => {
            sfuCalendarCourseRuntime.active = true;
            const sourceUrl = getCurrentSfuCalendarCoursesUrl();
            const index = options.force ? createEmptySfuCalendarCourseIndex() : loadSfuCalendarCourseIndex();
            index.sourceUrl = sourceUrl;

            const mainHtml = await requestSfuCalendarHtmlNoMemoryCache(sourceUrl, undefined, Boolean(options.force));
            const subjects = parseSfuCalendarSubjectLinks(mainHtml, sourceUrl);
            index.subjects = {};
            for (const subjectInfo of subjects) index.subjects[subjectInfo.subject] = subjectInfo.url;
            saveSfuCalendarCourseIndex(index);
            notifySfuCalendarListeners({ count: Object.keys(index.courses || {}).length, subjectCount: subjects.length });

            const courses = { ...(index.courses || {}) };
            for (let i = 0; i < subjects.length; i += SFU_CALENDAR_COURSE_INDEX.subjectConcurrency) {
                const group = subjects.slice(i, i + SFU_CALENDAR_COURSE_INDEX.subjectConcurrency);
                const results = await Promise.all(group.map(async (subjectInfo) => {
                    const html = await requestSfuCalendarHtmlNoMemoryCache(subjectInfo.url, undefined, Boolean(options.force));
                    const codes = parseSfuCalendarCourseCodesFromSubjectHtml(html, subjectInfo.subject);
                    return { ...subjectInfo, codes };
                }));

                for (const result of results) {
                    for (const code of result.codes) courses[compactCourseCode(code)] = prettyCourseCodeForDisplay(code);
                    notifySfuCalendarListeners({
                        currentSubject: result.subject,
                        count: Object.keys(courses).length,
                        subjectCount: subjects.length
                    });
                }

                index.courses = courses;
                saveSfuCalendarCourseIndex(index);
                await new Promise((resolve) => setTimeout(resolve, 80));
            }

            index.courses = courses;
            saveSfuCalendarCourseIndex(index);
            notifySfuCalendarListeners({ count: Object.keys(courses).length, subjectCount: subjects.length, complete: true });
            return index;
        })().finally(() => {
            sfuCalendarCourseRuntime.active = false;
            sfuCalendarCourseRuntime.promise = null;
        });

        return sfuCalendarCourseRuntime.promise;
    }

    async function buildSfuCalendarCourseDiggersMap(options = {}) {
        courseDiggersIndexRuntime.pauseRequested = false;
        await buildSfuCalendarCourseList({ force: Boolean(options.forceCalendar) });
        if (courseDiggersIndexRuntime.pauseRequested) return loadCourseDiggersFullIndex();
        return buildCourseDiggersFullIndex({ force: Boolean(options.forceCourseDiggers) });
    }

    function extractSfuCourseEntryFromCourseDiggersHtml(html, courseId) {
        if (!html || typeof html !== "string") return null;

        const decoded = decodeHtmlEntities(html);
        if (!/Simon\s+Fraser\s+University/i.test(decoded) && !/SFU\s+Course\s+Reviews/i.test(decoded)) return null;

        const code = getCourseDiggersPageCourseCode(decoded) || getCourseCodeFromText(decoded.slice(0, 2500));
        if (!code) return null;

        return {
            compactCode: compactCourseCode(code),
            prettyCode: prettyCourseCodeForDisplay(code),
            courseId: String(courseId)
        };
    }

    function mergeCourseDiggersSeedMap(index) {
        const target = index && index.map ? index.map : {};
        for (const [compact, id] of Object.entries(KNOWN_COURSEDIGGERS_IDS)) {
            if (!target[compact]) target[compact] = String(id);
        }
        if (index) index.map = target;
        return target;
    }

    function getCourseDiggersIndexedId(courseCode) {
        const compact = compactCourseCode(courseCode);
        if (KNOWN_COURSEDIGGERS_IDS[compact]) return String(KNOWN_COURSEDIGGERS_IDS[compact]);
        const index = loadCourseDiggersFullIndex();
        return index.map?.[compact] ? String(index.map[compact]) : null;
    }

    function getCourseDiggersProgressInfo() {
        const index = loadCourseDiggersFullIndex();
        const status = courseDiggersIndexRuntime.lastStatus || {};
        const scanned = Math.max(index.scannedUntil || 0, status.scannedUntil || 0);
        const maxId = COURSEDIGGERS_FULL_INDEX.maxId;
        const count = Math.max(index.count || 0, status.count || 0, Object.keys(index.map || {}).length);
        const percent = maxId > 0 ? Math.max(0, Math.min(100, scanned / maxId * 100)) : 0;
        const calendarIndex = loadSfuCalendarCourseIndex();
        const calendarStatus = sfuCalendarCourseRuntime.lastStatus || {};
        const calendarCourses = Math.max(calendarIndex.count || 0, calendarStatus.count || 0);
        const calendarSubjects = Math.max(calendarIndex.subjectCount || 0, calendarStatus.subjectCount || 0);
        const complete = Boolean(index.complete || status.complete);
        const active = Boolean(courseDiggersIndexRuntime.active || sfuCalendarCourseRuntime.active);
        const paused = !complete && !active && scanned > 0;
        const phase = sfuCalendarCourseRuntime.active
            ? "Loading SFU Calendar course list"
            : courseDiggersIndexRuntime.active
                ? "Scanning CourseDiggers pages"
                : complete
                    ? "Complete"
                    : paused
                        ? "Paused"
                        : "Not started";

        return {
            scanned,
            maxId,
            percent,
            count,
            complete,
            active,
            paused,
            pauseRequested: Boolean(courseDiggersIndexRuntime.pauseRequested),
            phase,
            calendarCourses,
            calendarSubjects,
            currentSubject: calendarStatus.currentSubject || null,
            sourceUrl: calendarIndex.sourceUrl || getCurrentSfuCalendarCoursesUrl(),
            updatedAt: Math.max(index.updatedAt || 0, status.updatedAt || 0, calendarIndex.updatedAt || 0)
        };
    }

    function getCourseDiggersIndexStatusText() {
        const info = getCourseDiggersProgressInfo();
        const percentText = `${info.percent.toFixed(1)}%`;
        const calendarText = info.calendarCourses > 0
            ? `Calendar loaded: ${info.calendarCourses} courses from ${info.calendarSubjects} subjects.`
            : sfuCalendarCourseRuntime.active
                ? `Calendar loading${info.currentSubject ? `: ${info.currentSubject}` : ""}.`
                : "Calendar not loaded yet.";

        let diggersText = "CourseDiggers map: not started.";
        if (info.complete) diggersText = `CourseDiggers map: complete, ${info.count} courses indexed.`;
        else if (courseDiggersIndexRuntime.pauseRequested) diggersText = `CourseDiggers map: pausing at ${percentText} (${info.scanned}/${info.maxId}), ${info.count} courses indexed.`;
        else if (courseDiggersIndexRuntime.active) diggersText = `CourseDiggers map: ${percentText} scanned (${info.scanned}/${info.maxId}), ${info.count} courses indexed.`;
        else if (info.scanned > 0) diggersText = `CourseDiggers map: paused at ${percentText} (${info.scanned}/${info.maxId}), ${info.count} courses indexed.`;

        return `${calendarText} ${diggersText}`;
    }

    function notifyCourseDiggersIndexListeners(status) {
        courseDiggersIndexRuntime.lastStatus = status;
        for (const listener of courseDiggersIndexRuntime.listeners) {
            try {
                listener(status);
            } catch {
                // Ignore listener failures.
            }
        }
    }

    function refreshVisibleCourseDiggersPillsFromIndex() {
        const pills = Array.from(document.querySelectorAll(".sfu-cd-pill[data-sfu-cd-course]"));
        for (const pill of pills) {
            if (pill.dataset.sfuCdStatus === "exact") continue;
            const pretty = pill.dataset.sfuCdCourse;
            const indexedUrl = getKnownCourseDiggersUrl(pretty);
            if (indexedUrl) applyExactCourseDiggersState(pill, pretty, indexedUrl);
        }
    }

    async function scanOneCourseDiggersDataId(courseId, index, bypassCache = false) {
        const html = await requestCourseDiggersHtmlNoMemoryCache(getCourseDiggersShowUrlFromId(courseId), undefined, bypassCache);
        const entry = extractSfuCourseEntryFromCourseDiggersHtml(html, courseId);
        if (!entry) return false;

        if (!index.map[entry.compactCode]) {
            index.map[entry.compactCode] = entry.courseId;
            return true;
        }
        return false;
    }

    async function buildCourseDiggersFullIndex(options = {}) {
        if (courseDiggersIndexRuntime.promise && !options.force) return courseDiggersIndexRuntime.promise;

        courseDiggersIndexRuntime.pauseRequested = false;
        courseDiggersIndexRuntime.promise = (async () => {
            courseDiggersIndexRuntime.active = true;

            const index = options.force ? createEmptyCourseDiggersIndex() : loadCourseDiggersFullIndex();
            mergeCourseDiggersSeedMap(index);
            if (!index.startedAt) index.startedAt = Date.now();

            let startId = options.force ? COURSEDIGGERS_FULL_INDEX.minId : Math.max(COURSEDIGGERS_FULL_INDEX.minId, (index.scannedUntil || 0) + 1);
            if (index.complete && !options.force) {
                courseDiggersIndexRuntime.active = false;
                return index;
            }

            let chunksSinceSave = 0;
            for (let chunkStart = startId; chunkStart <= COURSEDIGGERS_FULL_INDEX.maxId; chunkStart += COURSEDIGGERS_FULL_INDEX.chunkSize) {
                if (courseDiggersIndexRuntime.pauseRequested) {
                    saveCourseDiggersFullIndex(index);
                    notifyCourseDiggersIndexListeners({
                        scannedUntil: index.scannedUntil,
                        complete: false,
                        paused: true,
                        count: Object.keys(index.map || {}).length,
                        updatedAt: Date.now()
                    });
                    return index;
                }

                const chunkEnd = Math.min(COURSEDIGGERS_FULL_INDEX.maxId, chunkStart + COURSEDIGGERS_FULL_INDEX.chunkSize - 1);
                const ids = [];
                for (let id = chunkStart; id <= chunkEnd; id += 1) ids.push(id);

                let foundInChunk = false;
                let completedUntil = chunkStart - 1;
                for (let i = 0; i < ids.length; i += COURSEDIGGERS_FULL_INDEX.concurrency) {
                    if (courseDiggersIndexRuntime.pauseRequested) break;
                    const group = ids.slice(i, i + COURSEDIGGERS_FULL_INDEX.concurrency);
                    const results = await Promise.all(group.map((id) => scanOneCourseDiggersDataId(id, index, Boolean(options.force))));
                    completedUntil = group[group.length - 1] || completedUntil;
                    if (results.some(Boolean)) foundInChunk = true;
                }

                index.scannedUntil = courseDiggersIndexRuntime.pauseRequested ? completedUntil : chunkEnd;
                chunksSinceSave += 1;

                const shouldSave = foundInChunk || chunksSinceSave >= COURSEDIGGERS_FULL_INDEX.saveEveryChunks || chunkEnd >= COURSEDIGGERS_FULL_INDEX.maxId;
                if (shouldSave) {
                    chunksSinceSave = 0;
                    if (chunkEnd >= COURSEDIGGERS_FULL_INDEX.maxId) index.complete = true;
                    saveCourseDiggersFullIndex(index);
                    notifyCourseDiggersIndexListeners({
                        scannedUntil: index.scannedUntil,
                        complete: index.complete,
                        count: Object.keys(index.map || {}).length,
                        updatedAt: Date.now()
                    });
                    refreshVisibleCourseDiggersPillsFromIndex();
                }

                if (courseDiggersIndexRuntime.pauseRequested) {
                    saveCourseDiggersFullIndex(index);
                    notifyCourseDiggersIndexListeners({
                        scannedUntil: index.scannedUntil,
                        complete: false,
                        paused: true,
                        count: Object.keys(index.map || {}).length,
                        updatedAt: Date.now()
                    });
                    return index;
                }

                // Let the page breathe between chunks and avoid hammering CourseDiggers too hard.
                await new Promise((resolve) => setTimeout(resolve, 80));
            }

            index.complete = true;
            saveCourseDiggersFullIndex(index);
            notifyCourseDiggersIndexListeners({
                scannedUntil: index.scannedUntil,
                complete: true,
                count: Object.keys(index.map || {}).length,
                updatedAt: Date.now()
            });
            refreshVisibleCourseDiggersPillsFromIndex();
            return index;
        })().finally(() => {
            courseDiggersIndexRuntime.active = false;
            courseDiggersIndexRuntime.promise = null;
        });

        return courseDiggersIndexRuntime.promise;
    }

    function ensureCourseDiggersFullIndexStarted(options = {}) {
        const index = loadCourseDiggersFullIndex();
        mergeCourseDiggersSeedMap(index);
        saveCourseDiggersFullIndex(index);

        // Do not scan the full CourseDiggers database automatically on every page load.
        // The user can start a CourseDiggers-only scan from the menu; this avoids thousands
        // of requests unless the user explicitly asks the helper to expand the local table.
        if (options.startScan && !index.complete) {
            buildCourseDiggersFullIndex({ force: false });
        }
    }

    function decodeHtmlEntities(value) {
        const textarea = document.createElement("textarea");
        textarea.innerHTML = String(value || "");
        return textarea.value;
    }

    function safeDecodeURIComponent(value) {
        try {
            return decodeURIComponent(String(value || ""));
        } catch {
            return String(value || "");
        }
    }

    function normalizeEscapedUrl(value) {
        return decodeHtmlEntities(String(value || ""))
            .replace(/\\u0026/gi, "&")
            .replace(/\\u003d/gi, "=")
            .replace(/\\u002f/gi, "/")
            .replace(/\\\//g, "/");
    }

    function extractCourseDiggersCourseIdFromUrl(url) {
        const normalized = normalizeEscapedUrl(url);
        const match = normalized.match(/[?&]digger(?:%5B|\[)course_id(?:%5D|\])=([^&#]+)/i);
        return match ? safeDecodeURIComponent(match[1]) : null;
    }

    function normalizeCourseDiggersShowUrl(url) {
        const cleaned = normalizeEscapedUrl(url).trim();
        if (!cleaned) return null;

        const absolute = cleaned.startsWith("/pages/show")
            ? `https://www.coursediggers.com${cleaned}`
            : cleaned;

        if (!/^https?:\/\/(?:www\.)?coursediggers\.com\/pages\/show\?/i.test(absolute)) return null;

        const courseId = extractCourseDiggersCourseIdFromUrl(absolute);
        if (!courseId) return null;

        return getCourseDiggersShowUrlFromId(courseId);
    }

    function extractCourseDiggersCandidateUrls(html) {
        const decoded = normalizeEscapedUrl(html);
        const candidates = new Set();

        const addCandidate = (value) => {
            const normalized = normalizeCourseDiggersShowUrl(value);
            if (normalized) candidates.add(normalized);
        };

        const directPatterns = [
            /https?:\/\/(?:www\.)?coursediggers\.com\/pages\/show\?[^"'<>\s)]+/gi,
            /\/pages\/show\?[^"'<>\s)]+/gi
        ];

        for (const pattern of directPatterns) {
            for (const match of decoded.matchAll(pattern)) addCandidate(match[0]);
        }

        const encodedPatterns = [
            /https?%3A%2F%2F(?:www\.)?coursediggers\.com%2Fpages%2Fshow%3F[^&"'<>\s)]+/gi,
            /(?:[?&]|&amp;)(?:q|url|u|uddg)=([^&"'<>\s)]+)/gi
        ];

        for (const pattern of encodedPatterns) {
            for (const match of decoded.matchAll(pattern)) {
                const value = match[1] || match[0];
                addCandidate(safeDecodeURIComponent(value));
            }
        }

        return Array.from(candidates);
    }

    function getCourseDiggersPageCourseCode(html) {
        const decoded = decodeHtmlEntities(html);

        try {
            const doc = new DOMParser().parseFromString(decoded, "text/html");
            const h2Match = Array.from(doc.querySelectorAll("h1, h2, h3, title"))
                .map((el) => getCourseCodeFromText(el.textContent || ""))
                .find(Boolean);
            if (h2Match) return h2Match;
        } catch {
            // Fall through to regex matching.
        }

        const regexMatch = decoded.match(/<h[123][^>]*>\s*([A-Z]{2,5})\s*([0-9]{3}[A-Z]?)\s*<\/h[123]>/i)
            || decoded.match(/\b([A-Z]{2,5})\s*([0-9]{3}[A-Z]?)\s+SFU\s+Course Reviews/i)
            || decoded.match(/\b([A-Z]{2,5})\s*([0-9]{3}[A-Z]?)\s+Course Grade Distribution/i);

        return regexMatch ? `${regexMatch[1].toUpperCase()} ${regexMatch[2].toUpperCase()}` : null;
    }

    function courseDiggersHtmlMatchesCourse(html, courseCode) {
        const actual = getCourseDiggersPageCourseCode(html);
        if (!actual || compactCourseCode(actual) !== compactCourseCode(courseCode)) return false;

        const decoded = decodeHtmlEntities(html).toLowerCase();
        return decoded.includes("simon fraser university") || decoded.includes("sfu course reviews");
    }

    function getCanonicalCourseDiggersUrlFromHtml(html, fallbackUrl) {
        try {
            const doc = new DOMParser().parseFromString(decodeHtmlEntities(html), "text/html");
            const canonical = doc.querySelector('link[rel="canonical"][href*="/pages/show"]')?.getAttribute("href");
            return normalizeCourseDiggersShowUrl(canonical) || normalizeCourseDiggersShowUrl(fallbackUrl) || fallbackUrl;
        } catch {
            return normalizeCourseDiggersShowUrl(fallbackUrl) || fallbackUrl;
        }
    }

    async function verifyCourseDiggersCandidateUrl(url, courseCode) {
        const normalized = normalizeCourseDiggersShowUrl(url);
        if (!normalized) return null;

        const html = await withTimeout(requestText(normalized), 5500, "");
        if (!courseDiggersHtmlMatchesCourse(html, courseCode)) return null;

        return getCanonicalCourseDiggersUrlFromHtml(html, normalized);
    }

    // Search engines intentionally removed: CourseDiggers links are resolved only from the local table.

    function parseCourseCodeParts(courseCode) {
        const match = compactCourseCode(courseCode).match(/^([A-Z]{2,5})([0-9]{3})([A-Z]?)$/);
        if (!match) return null;
        return {
            subject: match[1],
            number: Number(match[2]),
            suffix: match[3] || ""
        };
    }

    function getSeededCourseDiggersEntries(subject) {
        return Object.entries(KNOWN_COURSEDIGGERS_IDS)
            .map(([compactCode, id]) => {
                const parts = parseCourseCodeParts(compactCode);
                return parts ? { ...parts, compactCode, id: Number(id) } : null;
            })
            .filter((entry) => entry && Number.isFinite(entry.id) && (!subject || entry.subject === subject))
            .sort((a, b) => a.number - b.number || a.id - b.id);
    }

    function prioritizeIdsAround(center, radius, minId = 1, maxId = 20000) {
        const ids = [];
        const seen = new Set();
        const rounded = Math.round(Number(center));
        if (!Number.isFinite(rounded)) return ids;

        const add = (id) => {
            const numeric = Number(id);
            if (!Number.isFinite(numeric)) return;
            const integer = Math.round(numeric);
            if (integer < minId || integer > maxId || seen.has(integer)) return;
            seen.add(integer);
            ids.push(integer);
        };

        add(rounded);
        for (let offset = 1; offset <= radius; offset += 1) {
            add(rounded - offset);
            add(rounded + offset);
        }
        return ids;
    }

    function predictCourseDiggersCandidateUrls(courseCode) {
        const parts = parseCourseCodeParts(courseCode);
        if (!parts || parts.suffix) return [];

        const seeds = getSeededCourseDiggersEntries(parts.subject).filter((entry) => !entry.suffix);
        if (!seeds.length) return [];

        const lower = [...seeds].reverse().find((entry) => entry.number <= parts.number);
        const upper = seeds.find((entry) => entry.number >= parts.number);
        const idCandidates = [];
        const addIds = (ids) => {
            for (const id of ids) {
                if (!idCandidates.includes(id)) idCandidates.push(id);
            }
        };

        // If we have known CourseDiggers IDs on both sides of the requested course,
        // interpolation is often very close. Example: CMPT 307 is 763 and CMPT 320 is 900,
        // so CMPT 310 predicts around 795 and verifies quickly.
        if (lower && upper && lower.number !== upper.number) {
            const ratio = (parts.number - lower.number) / (upper.number - lower.number);
            const estimate = lower.id + ratio * (upper.id - lower.id);
            const span = Math.abs(upper.id - lower.id);
            addIds(prioritizeIdsAround(estimate, Math.min(70, Math.max(18, Math.ceil(span / 2)))));
        }

        // If only one nearby seed exists, try a small neighbourhood. This keeps the
        // resolver automatic without scanning thousands of IDs or hanging the page.
        const closest = seeds
            .map((entry) => ({ ...entry, distance: Math.abs(entry.number - parts.number) }))
            .sort((a, b) => a.distance - b.distance || Math.abs(a.id - parts.number) - Math.abs(b.id - parts.number))[0];

        if (closest) addIds(prioritizeIdsAround(closest.id, 45));

        return idCandidates.slice(0, 150).map(getCourseDiggersShowUrlFromId);
    }

    async function resolveCourseDiggersUrl(courseCode, options = {}) {
        const pretty = prettyCourseCodeForDisplay(courseCode);
        const compact = compactCourseCode(pretty);
        const cacheKey = `course-diggers-url:${compact}`;

        if (options.forceRefresh) {
            ensureCourseDiggersFullIndexStarted({ startScan: true });
        }

        const indexedId = getCourseDiggersIndexedId(compact);
        if (indexedId) {
            const result = {
                url: getCourseDiggersShowUrlFromId(indexedId),
                exact: true,
                checkedAt: Date.now(),
                source: "local-sfu-table"
            };
            cacheSet(cacheKey, result);
            return result;
        }

        // No fallback to CourseDiggers search/home and no search-engine lookup.
        // If the course exists but is not in the local table yet, use the menu:
        // Course tools → CourseDiggers → Load bundled map.
        const result = { url: null, exact: false, checkedAt: Date.now(), source: "local-sfu-table" };
        cacheSet(cacheKey, result);
        return result;
    }

    function getKnownCourseDiggersUrl(courseCode) {
        const compact = compactCourseCode(courseCode);
        const knownId = getCourseDiggersIndexedId(compact);
        return knownId ? getCourseDiggersShowUrlFromId(knownId) : null;
    }

    function applyCheckingCourseDiggersState(pill, pretty) {
        pill.classList.remove("missing");
        pill.classList.add("loading");
        lockHelperPillPaint(pill);
        pill.dataset.sfuCdStatus = "loading";
        pill.removeAttribute("href");
        pill.removeAttribute("target");
        pill.textContent = "Checking…";
        pill.title = `Checking local SFU CourseDiggers table for ${pretty}...`;
        pill.setAttribute("aria-label", `Checking local SFU CourseDiggers table for ${pretty}`);
    }

    function applyMissingCourseDiggersState(pill, pretty) {
        pill.classList.remove("loading");
        pill.classList.add("missing");
        lockHelperPillPaint(pill);
        pill.dataset.sfuCdStatus = "missing";
        pill.removeAttribute("href");
        pill.removeAttribute("target");
        pill.textContent = "No Diggers";
        pill.title = `${pretty} is not in the local CourseDiggers SFU table yet. Open the helper menu and click Load bundled map to load all calendar courses, then extend the table from CourseDiggers directly.`;
        pill.setAttribute("aria-label", `${pretty} is not in the local CourseDiggers SFU table yet.`);
    }

    function applyExactCourseDiggersState(pill, pretty, url) {
        pill.classList.remove("loading", "missing");
        lockHelperPillPaint(pill);
        pill.dataset.sfuCdStatus = "exact";
        pill.textContent = "Diggers";
        pill.href = url;
        pill.target = "_blank";
        pill.rel = "noopener noreferrer";
        pill.title = `Open exact CourseDiggers statistics for ${pretty}`;
        pill.setAttribute("aria-label", `Open exact CourseDiggers statistics for ${pretty}`);
    }

    function withTimeout(promise, ms, fallbackValue) {
        return new Promise((resolve) => {
            let settled = false;
            const timer = setTimeout(() => {
                if (!settled) {
                    settled = true;
                    resolve(fallbackValue);
                }
            }, ms);

            Promise.resolve(promise).then((value) => {
                if (!settled) {
                    settled = true;
                    clearTimeout(timer);
                    resolve(value);
                }
            }).catch(() => {
                if (!settled) {
                    settled = true;
                    clearTimeout(timer);
                    resolve(fallbackValue);
                }
            });
        });
    }

    function refreshCourseDiggersPill(pill, pretty, forceRefresh = false) {
        const knownUrl = getKnownCourseDiggersUrl(pretty);
        if (knownUrl) {
            applyExactCourseDiggersState(pill, pretty, knownUrl);
            return;
        }

        if (forceRefresh) ensureCourseDiggersFullIndexStarted({ startScan: true });
        applyMissingCourseDiggersState(pill, pretty);
    }

    function createCourseDiggersPill(courseCode, options = {}) {
        const pretty = prettyCourseCodeForDisplay(courseCode);
        const pill = document.createElement("a");
        pill.className = `sfu-cd-pill${options.compact ? " compact" : ""}`;
        pill.rel = "noopener noreferrer";
        pill.dataset.sfuCdCourse = pretty;

        const knownUrl = getKnownCourseDiggersUrl(pretty);
        if (knownUrl) {
            applyExactCourseDiggersState(pill, pretty, knownUrl);
        } else {
            refreshCourseDiggersPill(pill, pretty, false);
        }

        pill.addEventListener("click", (event) => {
            if (pill.dataset.sfuCdStatus === "exact") return;
            event.preventDefault();
            refreshCourseDiggersPill(pill, pretty, true);
        });

        return pill;
    }

    function attachCourseDiggersPill(target, courseCode, options = {}) {
        if (!isRmpEnabledForCurrentPage()) return false;
        if (!target || !courseCode) return false;
        if (target.closest?.(".sfu-taken-course-hidden") || isTakenCourseHidden(courseCode)) return false;
        const pretty = prettyCourseCodeForDisplay(courseCode);
        const isAnchor = target.matches?.("a");
        const alreadyHasPill = Boolean(findAdjacentCourseActionPill(target, "sfu-cd-pill"));

        if (!pretty || target.dataset.sfuCdProcessed === "true" || alreadyHasPill) return true;

        target.dataset.sfuCdProcessed = "true";
        target.classList.add("sfu-cd-course-target");

        const pill = createCourseDiggersPill(pretty, options);
        if (!pill) return false;
        const rPill = findAdjacentCourseActionPill(target, "sfu-course-r-pill");
        if (isAnchor) {
            if (rPill && rPill.parentNode === target.parentNode) {
                rPill.after(document.createTextNode(" "), pill);
            } else {
                target.after(document.createTextNode(" "), pill);
            }
        } else {
            if (rPill && rPill.parentNode === target) {
                rPill.after(document.createTextNode(" "), pill);
            } else {
                target.appendChild(document.createTextNode(" "));
                target.appendChild(pill);
            }
        }

        return true;
    }

    function processCourseDiggersForCourSys() {
        const table = document.querySelector("#courses");
        if (!table) return 0;

        const courseIndex = getCourseColumnIndex();
        if (courseIndex < 0) return 0;

        let count = 0;
        Array.from(table.querySelectorAll("tbody tr")).forEach((row) => {
            if (row.classList.contains("sfu-taken-course-hidden")) return;
            const cells = Array.from(row.querySelectorAll("td"));
            const cell = cells[courseIndex];
            const courseCode = getCourseCodeFromText(cell?.textContent || "");
            if (attachCourseDiggersPill(cell, courseCode)) count += 1;
        });

        return count;
    }

    function getSfuCalendarCourseCodeFromHref(href) {
        if (!href) return null;
        let path = "";
        try {
            path = new URL(href, location.href).pathname;
        } catch {
            path = String(href || "");
        }

        // Match only real course detail URLs, e.g. /courses/cmpt/102.html.
        // This deliberately excludes department pages such as /courses/cmpt.html,
        // so the breadcrumb label "Computing Science" never receives a CD badge.
        const match = path.match(/\/courses\/([a-z]{2,5})\/([0-9]{3}[a-z]?)\.html$/i);
        if (!match) return null;
        return `${match[1].toUpperCase()} ${match[2].toUpperCase()}`;
    }

    function isSfuCalendarCourseListingAnchor(el) {
        if (!el?.matches?.("a")) return false;
        const heading = el.closest("h2, h3, h4");
        if (!heading) return false;

        // On SFU calendar department pages, real course rows are headings like:
        // CMPT 102 - Introduction to Scientific Computer Programming (3)
        // Prerequisites/corequisites inside paragraphs are intentionally ignored.
        const ownText = cleanText(el.textContent || "");
        const codeFromText = getCourseCodeFromText(ownText);
        const codeFromHref = getSfuCalendarCourseCodeFromHref(el.getAttribute("href"));
        return Boolean(codeFromText && codeFromHref && compactCourseCode(codeFromText) === compactCourseCode(codeFromHref));
    }

    function processCourseDiggersForSfuPages() {
        let count = 0;
        const candidates = new Map();

        const addCandidate = (el, courseCode) => {
            if (!el || !courseCode) return;
            candidates.set(el, courseCode);
        };

        // Individual SFU calendar course pages: attach only beside the official course number.
        // Do not attach to breadcrumb department links or to prerequisite links in the description.
        const calendarCourseSmall = document.querySelector("h1 small.course_number");
        if (calendarCourseSmall) {
            addCandidate(calendarCourseSmall, getCourseCodeFromCalendarPage());
        }

        // SFU calendar department/listing pages: attach only to heading rows such as
        // "CMPT 102 - Introduction to Scientific Computer Programming (3)".
        document.querySelectorAll("h2 a[href*='/courses/'], h3 a[href*='/courses/'], h4 a[href*='/courses/']").forEach((el) => {
            if (isSfuCalendarCourseListingAnchor(el)) {
                addCandidate(el, getSfuCalendarCourseCodeFromHref(el.getAttribute("href")) || getCourseCodeFromText(el.textContent || ""));
            }
        });

        // SFU Calendar program pages: attach beside official course requirement rows such as
        // <div class="course"><a class="course-link">MATH 251 - Calculus III</a></div>.
        document.querySelectorAll(".course a.course-link, a.course-link").forEach((el) => {
            const courseCode = getCourseCodeFromText(el.textContent || "") || getSfuCalendarCourseCodeFromHref(el.getAttribute("href"));
            if (courseCode) addCandidate(el, courseCode);
        });

        // SFU Course Outlines pages: keep exactly one CourseDiggers badge for the actual course.
        // Example: /outlines.html?2026/summer/cmpt/201/d100 has #course-outline-details #name
        // as "Summer 2026 - CMPT 201 D100". Do not scan the overview/prereq text.
        const outlineCourse = getCourseCodeFromOutlinePage();
        const isSfuOutlinePage = Boolean(document.querySelector("#course-outline-details")) || /\/outlines\.html/i.test(location.pathname);
        if (outlineCourse && isSfuOutlinePage) {
            addCandidate(
                document.querySelector("#course-outline-details .custom-header #name") ||
                document.querySelector("#course-outline-details #name") ||
                document.querySelector("#name") ||
                document.querySelector("h1"),
                outlineCourse
            );
        }

        for (const [el, courseCode] of candidates.entries()) {
            if (attachCourseDiggersPill(el, courseCode)) count += 1;
        }

        return count;
    }

    function processCourseDiggersLinks() {
        if (!isRmpEnabledForCurrentPage()) {
            removeCourseDiggersPills();
            return 0;
        }

        const courSysCount = processCourseDiggersForCourSys();
        const sfuCount = location.hostname === "www.sfu.ca" ? processCourseDiggersForSfuPages() : 0;
        let myScheduleCount = 0;
        if (isMySchedulePage()) {
            getMyScheduleCourseBoxes().forEach((box) => {
                const headerTarget = getMyScheduleCourseHeaderTarget(box);
                const courseCode = getCourseCodeFromMyScheduleBox(box);
                if (headerTarget && attachCourseDiggersPill(headerTarget, courseCode, { compact: true })) myScheduleCount += 1;
            });
        }
        return courSysCount + sfuCount + myScheduleCount;
    }

    function getCourseCodeFromRow(row, courseIndex = getCourseColumnIndex()) {
        if (courseIndex < 0) return null;

        return getCourseCodeFromText(row.cells?.[courseIndex]?.textContent || row.querySelectorAll("td")[courseIndex]?.textContent || "");
    }


    const takenCourseListCache = { key: "", list: [], set: new Set() };

    function getTakenCourseListCacheKey(settings = loadSettings()) {
        const source = Array.isArray(settings.takenCourses) ? settings.takenCourses : [];
        return source.join("|");
    }

    function getNormalizedTakenCourses(settings = loadSettings()) {
        const key = getTakenCourseListCacheKey(settings);
        if (takenCourseListCache.key !== key || takenCourseListCache.semesters !== settings.takenCourseSemesters) {
            const list = SFUSettingsStorage.coursesToHide(normalizeCourseListForSettings(settings.takenCourses), settings.takenCourseSemesters);
            takenCourseListCache.semesters = settings.takenCourseSemesters;
            takenCourseListCache.key = key;
            takenCourseListCache.list = list;
            takenCourseListCache.set = new Set(list);
        }
        return takenCourseListCache.list;
    }

    function getTakenCourseSet(settings = loadSettings()) {
        getNormalizedTakenCourses(settings);
        return takenCourseListCache.set;
    }

    function getCourSysVisibleCourseCodesFromRows(rows = getCourSysBodyRows()) {
        const codes = new Set();
        const courseIndex = getCourseColumnIndex();
        rows.forEach((row) => {
            if (!row || row.hasAttribute("data-sfu-taken-course-preview") || row.classList?.contains("dataTables_empty")) return;
            const courseCode = getTakenCourseCodeFromCourSysRow(row, courseIndex);
            const normalized = normalizeCourseCode(courseCode) || normalizeCourseCodeForSettings(courseCode);
            if (normalized) codes.add(normalized);
        });
        return Array.from(codes).sort();
    }

    function getCourSysCourseCodesFromRowData(rowData) {
        const codes = new Set();
        const courseIndex = getCourseColumnIndex();
        (Array.isArray(rowData) ? rowData : []).forEach((data) => {
            const courseCode = getCourseCodeFromRowData(data, courseIndex);
            const normalized = normalizeCourseCode(courseCode) || normalizeCourseCodeForSettings(courseCode);
            if (normalized) codes.add(normalized);
        });
        return Array.from(codes).sort();
    }

    function isSingleCourSysCourseView(rowData = null) {
        if (!getCourSysTable() && location.hostname !== "coursys.sfu.ca") return false;
        const codes = Array.isArray(rowData)
            ? getCourSysCourseCodesFromRowData(rowData)
            : getCourSysVisibleCourseCodesFromRows();
        return Array.isArray(rowData) ? codes.length === 1
            : (window.SFUCourSysTakenStart?.isSinglePageCourse(codes) ?? codes.length === 1);
    }

    const appliedTakenCourseFilterKeys = new WeakMap();

    function getTakenCourseFilterKey(settings = loadSettings()) {
        return [
            getNormalizedTakenCourses(settings).join(","),
            location.search,
            location.hash
        ].join("::");
    }

    function isTakenCourseHidingActive(settings = loadSettings()) {
        const table = getCourSysTable();
        const onCourSys = Boolean(table || location.hostname === "coursys.sfu.ca");
        return Boolean(
            settings.helperEnabled
            && settings.takenCoursesHideEnabled
            && onCourSys
            && getNormalizedTakenCourses(settings).length
            && (table?.dataset.sfuTakenCourseFilterRendered === "true" || !isSingleCourSysCourseView())
        );
    }

    function isTakenCourseHidden(courseCode, settings = loadSettings()) {
        if (!isTakenCourseHidingActive(settings)) return false;
        const normalized = normalizeCourseCode(courseCode) || normalizeCourseCodeForSettings(courseCode);
        if (!normalized) return false;
        return getTakenCourseSet(settings).has(normalized);
    }

    function getCourseCodeFromRowData(rowData, courseIndex = getCourseColumnIndex()) {
        const values = Array.isArray(rowData) ? rowData : [];
        if (courseIndex >= 0 && values[courseIndex] !== undefined) {
            const courseCode = getCourseCodeFromText(values[courseIndex]);
            if (courseCode) return courseCode;
        }
        return getCourseCodeFromText(values.join(" "));
    }

    function getTakenCourseCodeFromCourSysRow(row, courseIndex = getCourseColumnIndex()) {
        return getCourseCodeFromRow(row, courseIndex) || getCourseCodeFromText(row?.textContent || "");
    }

    function filterTakenCourseRows(rows, settings = loadSettings()) {
        if (!Array.isArray(rows) || !isTakenCourseHidingActive(settings)) return Array.isArray(rows) ? rows : [];
        const taken = getTakenCourseSet(settings);
        const courseIndex = getCourseColumnIndex();
        return rows.filter((row) => !taken.has(normalizeCourseCodeForSettings(getTakenCourseCodeFromCourSysRow(row, courseIndex))));
    }

    function filterTakenCourseRowData(rowData, settings = loadSettings()) {
        if (!Array.isArray(rowData) || !isTakenCourseHidingActive(settings)) return Array.isArray(rowData) ? rowData : [];
        const taken = getTakenCourseSet(settings);
        const courseIndex = getCourseColumnIndex();
        return rowData.filter((data) => !taken.has(normalizeCourseCodeForSettings(getCourseCodeFromRowData(data, courseIndex))));
    }

    function markTakenCourseHidden(element, courseCode, reason = "taken-course") {
        if (!element || !courseCode) return false;
        const normalized = normalizeCourseCode(courseCode) || normalizeCourseCodeForSettings(courseCode);
        if (!normalized) return false;
        element.classList.add("sfu-taken-course-hidden");
        element.dataset.sfuTakenCourseHidden = "true";
        element.dataset.sfuTakenCourseCode = normalized;
        element.dataset.sfuTakenCourseReason = reason;
        if (!element.dataset.sfuTakenCourseOriginalTitle && element.getAttribute("title")) {
            element.dataset.sfuTakenCourseOriginalTitle = element.getAttribute("title") || "";
        }
        element.setAttribute("title", `Hidden by SFU Helper: ${getDisplayCourseCode(normalized)} is in Taken courses.`);
        return true;
    }

    function restoreTakenCourseVisibility(root = document) {
        root.querySelectorAll?.(".sfu-taken-course-hidden[data-sfu-taken-course-hidden='true']").forEach((element) => {
            element.classList.remove("sfu-taken-course-hidden");
            if (element.dataset.sfuTakenCourseOriginalTitle !== undefined) {
                element.setAttribute("title", element.dataset.sfuTakenCourseOriginalTitle);
            } else {
                element.removeAttribute("title");
            }
            delete element.dataset.sfuTakenCourseHidden;
            delete element.dataset.sfuTakenCourseCode;
            delete element.dataset.sfuTakenCourseReason;
            delete element.dataset.sfuTakenCourseOriginalTitle;
        });
    }

    function getCourseCodeFromPeopleSoftCandidate(row) {
        const explicit = getPeopleSoftClassTargetFromRow(row);
        return getCourseCodeFromText(explicit?.textContent || row?.textContent || "");
    }

    function applyTakenCoursesForCourSys(settings) {
        const table = getCourSysTable();
        if (!table) return 0;
        let hidden = 0;
        getCourSysBodyRows().forEach((row) => {
            const courseCode = getCourseCodeFromRow(row) || getCourseCodeFromText(row.textContent || "");
            if (courseCode && isTakenCourseHidden(courseCode, settings)) {
                if (markTakenCourseHidden(row, courseCode, "coursys-row")) hidden += 1;
            }
        });
        return hidden;
    }

    function applyTakenCoursesForMySchedule(settings) {
        let hidden = 0;
        getMyScheduleCourseBoxes().forEach((box) => {
            const courseCode = getCourseCodeFromMyScheduleBox(box);
            if (courseCode && isTakenCourseHidden(courseCode, settings)) {
                if (markTakenCourseHidden(box, courseCode, "myschedule-card")) hidden += 1;
            }
        });
        return hidden;
    }

    function applyTakenCoursesForPeopleSoft(settings) {
        let hidden = 0;
        getPeopleSoftExplicitRows().forEach((row) => {
            const courseCode = getCourseCodeFromPeopleSoftCandidate(row);
            if (courseCode && isTakenCourseHidden(courseCode, settings)) {
                if (markTakenCourseHidden(row, courseCode, "peoplesoft-row")) hidden += 1;
            }
        });
        getPeopleSoftCourseCartTables().forEach((table) => {
            const classIndex = getColumnIndexByHeaderTextForTable(table, ["class"]);
            if (classIndex < 0) return;
            getDirectTableRows(table).forEach((row) => {
                const courseCode = getCourseCodeFromPeopleSoftRow(row, classIndex) || getCourseCodeFromText(row.textContent || "");
                if (courseCode && isTakenCourseHidden(courseCode, settings)) {
                    if (markTakenCourseHidden(row, courseCode, "peoplesoft-row")) hidden += 1;
                }
            });
        });
        return hidden;
    }

    function applyTakenCoursesForSfuCalendar(settings) {
        // Degree requirement pages must retain completed courses for progress context.
        if (/\/students\/calendar\/.*\/programs\//.test(location.pathname)) return 0;
        let hidden = 0;
        const hideClosest = (target, courseCode, reason) => {
            if (!target || !courseCode || !isTakenCourseHidden(courseCode, settings)) return;
            const container = target.closest(".course, li, h2, h3, h4, tr") || target;
            if (markTakenCourseHidden(container, courseCode, reason)) hidden += 1;
        };

        document.querySelectorAll("h2 a[href*='/courses/'], h3 a[href*='/courses/'], h4 a[href*='/courses/']").forEach((el) => {
            if (!isSfuCalendarCourseListingAnchor(el)) return;
            hideClosest(el, getSfuCalendarCourseCodeFromHref(el.getAttribute("href")) || getCourseCodeFromText(el.textContent || ""), "calendar-course-listing");
        });

        document.querySelectorAll(".course a.course-link, a.course-link").forEach((el) => {
            hideClosest(el, getCourseCodeFromText(el.textContent || "") || getSfuCalendarCourseCodeFromHref(el.getAttribute("href")), "calendar-requirement");
        });

        document.querySelectorAll(".course-sections table, table").forEach((table) => {
            const courseCode = getCourseCodeFromCalendarTable(table);
            if (courseCode && isTakenCourseHidden(courseCode, settings)) {
                if (markTakenCourseHidden(table, courseCode, "calendar-section-table")) hidden += 1;
            }
        });

        return hidden;
    }

    function clearCourSysTakenCoursePreview() {
        if (!courSysTakenCoursePreview) return;
        for (const { row } of courSysTakenCoursePreview.added) {
            if (row.hasAttribute("data-sfu-taken-course-preview")) row.remove();
        }
        courSysTakenCoursePreview = null;
    }

    async function fillCourSysTakenCoursePreview(table, settings, filterKey) {
        if (!table || courSysScoreSortMode !== "off") return;
        const readNativeRows = () => getCourSysBodyRows().filter(row => !row.hasAttribute("data-sfu-taken-course-preview"));
        const nativeRows = readNativeRows();
        const sameDraw = rows => rows.length === nativeRows.length && rows.every((row, index) => row === nativeRows[index]);
        if (courSysTakenCoursePreview?.filterKey === filterKey && sameDraw(courSysTakenCoursePreview.nativeRows)) return;

        clearCourSysTakenCoursePreview();
        const visibleRows = filterTakenCourseRows(nativeRows, settings);
        if (nativeRows.length === visibleRows.length) return;

        const preview = { filterKey, nativeRows, added: [] };
        courSysTakenCoursePreview = preview;
        const isCurrent = () => courSysTakenCoursePreview === preview && table === getCourSysTable() &&
            table.dataset.sfuTakenCourseFilterRendered !== "true" && courSysScoreSortMode === "off" &&
            sameDraw(readNativeRows()) && filterKey === getTakenCourseFilterKey() && isTakenCourseHidingActive();
        if (!await ensureCourSysDataTablesBridgeInjected() || !isCurrent()) return;

        const rowKey = row => row.querySelector('a[href*="/browse/info/"]')?.href ||
            Array.from(row.cells).map(cell => cleanText(cell.textContent)).join("|");
        const seen = new Set(nativeRows.map(rowKey));
        let cursor;
        do {
            const response = await requestCourSysDataTablesBridge("collectNextTakenCoursePage", { cursor }, 5000);
            if (!response?.ok || !Array.isArray(response.rowData) || !isCurrent()) return;

            const needed = response.pageLength - visibleRows.length;
            const fragment = document.createDocumentFragment();
            for (const data of filterTakenCourseRowData(response.rowData, settings)) {
                if (preview.added.length >= needed) break;
                if (!Array.isArray(data) || data.length !== nativeRows[0].cells.length) continue;
                const row = createCourSysRowFromData(data);
                const key = rowKey(row);
                if (seen.has(key)) continue;
                seen.add(key);
                row.setAttribute("data-sfu-taken-course-preview", String(preview.added.length));
                preview.added.push({ row, data });
                fragment.append(row);
            }
            if (fragment.hasChildNodes()) {
                table.tBodies[0].append(fragment);
                updateCourSysRowStriping([...visibleRows, ...preview.added.map(({ row }) => row)]);
                processCourSysTable();
            }
            if (preview.added.length >= needed) return;
            cursor = response.cursor;
        } while (cursor && isCurrent());
    }

    async function clearCourSysTakenCourseFilter(options = {}) {
        clearCourSysTakenCoursePreview();
        restoreTakenCourseVisibility();
        const table = getCourSysTable();
        const wasRendered = table?.dataset?.sfuTakenCourseFilterRendered === "true";
        if (table) {
            delete table.dataset.sfuTakenCourseFilterRendered;
            appliedTakenCourseFilterKeys.delete(table);
        }

        if (!wasRendered) return { ok: true, restored: false };

        // The taken-course view uses the same DataTables bridge as score sorting: the
        // bridge temporarily switches CourSys from server-side paging to client-side
        // rows so DataTables can fill the selected page length after filtering.
        const response = await clearCourSysScoreSortBridge(Boolean(options.draw), { clearBackgroundCache: true });
        return response || { ok: false, restored: false };
    }

    async function applyTakenCourseVisibilityInternal(generation) {
        restoreTakenCourseVisibility();
        const settings = loadSettings();
        const table = getCourSysTable();

        if (!isTakenCourseHidingActive(settings)) {
            await clearCourSysTakenCourseFilter({ draw: true });
            return 0;
        }

        if (!table || !getCourSysVisibleCourseCodesFromRows().length) return 0;

        const filterKey = getTakenCourseFilterKey(settings);
        if (table.dataset.sfuTakenCourseFilterRendered === "true" && appliedTakenCourseFilterKeys.get(table) === filterKey) {
            return 0;
        }

        // If the RMP score sort is active, let the sorter collect/filter/sort the full
        // DataTables result set in one pass. That avoids fighting over the same client-side table.
        if (courSysScoreSortMode !== "off") {
            table.dataset.sfuTakenCourseFilterRendered = "true";
            appliedTakenCourseFilterKeys.set(table, filterKey);
            courSysScoreSortNeedsRefresh = true;
            scheduleCourSysScoreSort(80);
            return 0;
        }

        const injected = await ensureCourSysDataTablesBridgeInjected();
        if (generation !== courSysTakenCourseFilterGeneration || filterKey !== getTakenCourseFilterKey()) return 0;

        if (injected) {
            const collectResponse = await requestCourSysDataTablesBridge("collectRows", {}, 30000);
            if (generation !== courSysTakenCourseFilterGeneration || filterKey !== getTakenCourseFilterKey()) return 0;

            if (collectResponse && collectResponse.ok && Array.isArray(collectResponse.rowData)) {
                if (isSingleCourSysCourseView(collectResponse.rowData)) {
                    await clearCourSysTakenCourseFilter({ draw: true });
                    return 0;
                }

                const before = collectResponse.rowData.length;
                const filteredRowData = filterTakenCourseRowData(collectResponse.rowData, settings);
                const hidden = Math.max(0, before - filteredRowData.length);
                const applyResponse = await requestCourSysDataTablesBridge("applyScoreSort", {
                    rowData: filteredRowData,
                    mode: "taken-course-filter",
                    queryKey: collectResponse.queryKey,
                    previewRows: courSysTakenCoursePreview?.added.map(({ data }) => data) || [],
                    info: {
                        mode: "taken-course-filter",
                        recordsDisplay: filteredRowData.length,
                        recordsFiltered: Number.isFinite(Number(collectResponse.recordsDisplay)) ? Number(collectResponse.recordsDisplay) : before,
                        recordsTotal: Number.isFinite(Number(collectResponse.recordsTotal)) ? Number(collectResponse.recordsTotal) : Number(collectResponse.recordsDisplay || before)
                    }
                }, 20000);

                if (generation !== courSysTakenCourseFilterGeneration) return hidden;
                if (applyResponse?.staleQuery) {
                    courSysTakenCourseFilterPending = true;
                    return 0;
                }

                if (applyResponse && applyResponse.ok) {
                    clearCourSysTakenCoursePreview();
                    table.dataset.sfuTakenCourseFilterRendered = "true";
                    appliedTakenCourseFilterKeys.set(table, filterKey);
                    if (!applyResponse.keptVisibleRows) {
                        updateCourSysRowStriping(getCourSysBodyRows());
                        processCourSysTable();
                    }
                    if (hidden) appendActionLog("takenCourses.filtered", {
                        hidden,
                        visible: filteredRowData.length,
                        courses: normalizeCourseListForSettings(settings.takenCourses),
                        scope: "coursys-datatables"
                    });
                    return hidden;
                }
            }
        }

        // Fallback for unexpected non-DataTables pages. This can reduce the current
        // page count, but only runs if the bridge is unavailable.
        const hidden = applyTakenCoursesForCourSys(settings);
        if (hidden) appendActionLog("takenCourses.hiddenFallback", { count: hidden, courses: normalizeCourseListForSettings(settings.takenCourses), scope: "coursys-only" });
        return hidden;
    }

    function applyTakenCourseVisibility() {
        const settings = loadSettings();
        const table = getCourSysTable();
        const active = isTakenCourseHidingActive(settings);
        const rendered = table?.dataset?.sfuTakenCourseFilterRendered === "true";
        const filterKey = active ? getTakenCourseFilterKey(settings) : "";

        if (active && table) ensureCourSysParameterResetHandlers();
        if (active && !rendered && courSysScoreSortMode === "off") {
            fillCourSysTakenCoursePreview(table, settings, filterKey).catch(() => {});
        } else {
            clearCourSysTakenCoursePreview();
        }

        if (active && rendered && appliedTakenCourseFilterKeys.get(table) === filterKey && !courSysTakenCourseFilterApplying) {
            return 0;
        }

        if (!active && !rendered && !document.querySelector(".sfu-taken-course-hidden") && !courSysTakenCourseFilterApplying) {
            return 0;
        }

        if (courSysTakenCourseFilterApplying) {
            if (courSysTakenCourseFilterRequestKey !== filterKey) {
                courSysTakenCourseFilterGeneration += 1;
                courSysTakenCourseFilterPending = true;
            }
            return 0;
        }

        const generation = ++courSysTakenCourseFilterGeneration;
        courSysTakenCourseFilterRequestKey = filterKey;
        courSysTakenCourseFilterApplying = true;
        applyTakenCourseVisibilityInternal(generation).catch(() => {
            // Keep the native CourSys table usable if the bridge cannot be reached.
        }).finally(() => {
            courSysTakenCourseFilterApplying = false;
            if (courSysTakenCourseFilterPending) {
                courSysTakenCourseFilterPending = false;
                window.setTimeout(() => applyTakenCourseVisibility(), 80);
            }
        });

        return 0;
    }

    function splitInstructorCellText(text) {
        const raw = String(text || "")
            .replace(/\u00a0/g, " ")
            .replace(/<br\s*\/?\s*>/gi, "\n");

        const parts = raw
            .split(/\s*(?:;|\/|\||\n+|\s+and\s+)\s*/gi)
            .map(stripInstructorArtifacts)
            .map((name) => cleanText(name.replace(/\s+[-–—]\s+.*$/, "")))
            .map((name) => cleanText(name.replace(/\b\d{1,3}(?:\s*\/\s*100)?\b\s*$/g, "")))
            .filter((name) => name.length >= 3)
            .filter((name) => !/^(tba|staff|n\/?a|none|score|no\s+data)$/i.test(name))
            .filter((name) => !window.SFUCourseInsights?.isUnassignedInstructor?.(name))
            .filter((name) => !normalizeCourseCode(name));

        return unique(parts);
    }

    function createSmallButton(rawName, options = {}) {
        const button = document.createElement("a");
        button.className = `sfu-rmp-button-small${options.compact ? " compact" : ""}`;
        lockHelperPillPaint(button);
        button.textContent = "RMP";
        button.href = getSearchUrl(rawName);
        button.target = "_blank";
        button.rel = "noopener noreferrer";
        button.title = "Open this professor on Rate My Professors";

        runRmpTaskWhenNearViewport(button, async () => {
            const professor = await withRmpSkeleton(button, resolveInstructorSearchName(rawName, options.courseCode || "")
                .then((searchName) => findBestProfessor(searchName, { priority: Number(options.rmpPriority) || 0 })));
            if (professor?.profileUrl) button.href = professor.profileUrl;
            if (professor?.professorName) button.title = `Open ${professor.professorName} on Rate My Professors`;
        }, { eager: Boolean(options.eagerRmp) });

        return button;
    }

    function formatRmpMetricLine(label, value, suffix = "/5") {
        const numeric = numberOrNull(value);
        return `${label}: ${numeric === null ? "no data" : `${formatNumber(numeric)}${suffix}`}`;
    }

    function createRatingTooltip(data, rawName) {
        const professorName = data.professor?.professorName || rawName;
        const lines = [
            `Matched with: ${professorName}`,
            formatRmpMetricLine("RMP rating", data.rating),
            formatRmpMetricLine("Difficulty", data.difficulty)
        ];
        if (data.requestedScope === "course" && data.scope !== "course") {
            lines.push(`${getDisplayCourseCode(data.courseCode)} mode is active, but no course-specific RMP reviews were found or RMP rate-limited the request; using overall stats.`);
        }
        return lines.join("\n");
    }

    function appendProfessorTopTags(container, topTags) {
        if (!container || !Array.isArray(topTags) || !topTags.length) return;
        const tags = document.createElement("span");
        tags.className = "sfu-rmp-top-tags";
        for (const { tagName, tagCount } of topTags.slice(0, 3)) {
            const tag = document.createElement("span");
            tag.className = "sfu-rmp-top-tag";
            tag.textContent = tagName;
            tag.title = `${tagName} · ${tagCount} on Rate My Professors`;
            tags.appendChild(tag);
        }
        container.appendChild(tags);
    }

    function createRatingBadge(rawName, courseCode, options = {}) {
        const compact = Boolean(options.compact);
        const baseClass = `sfu-rmp-rating-badge${compact ? " compact" : ""}`;
        const badge = document.createElement("a");
        badge.className = `${baseClass} loading`;
        badge.dataset.sfuRmpPlaceholder = "true";
        badge.dataset.sfuRmpRequestedScope = loadSettings().ratingScope;
        badge.setAttribute("aria-label", "Open Rate My Professors search");
        badge.href = getSearchUrl(rawName);
        badge.target = "_blank";
        badge.rel = "noopener noreferrer";

        runRmpTaskWhenNearViewport(badge, () => withRmpSkeleton(badge, getProfessorDisplayData(rawName, courseCode, null, {
            priority: Number(options.rmpPriority) || 0
        })).then((data) => {
            const professor = data.professor || {};
            const targetUrl = professor.profileUrl || getSearchUrl(rawName);
            badge.href = targetUrl;

            const rating = data.rating;
            const difficulty = data.difficulty;
            const matchedName = professor.professorName || rawName;
            const displayCourse = getDisplayCourseCode(data.courseCode || courseCode);
            const clickHint = targetUrl.includes("/search/")
                ? "Open Rate My Professors search."
                : "Open this professor on Rate My Professors.";

            const count = numberOrNull(data.count) ?? numberOrNull(professor.numRatings) ?? 0;
            const hasRealRating = rating !== null && Number(rating) > 0;
            const hasRealDifficulty = difficulty !== null && Number(difficulty) > 0;

            if ((hasRealRating || hasRealDifficulty) && !(count <= 0 && !hasRealRating && !hasRealDifficulty)) {
                badge.className = `${baseClass}${data.requestedScope === "course" && data.scope !== "course" ? " fallback" : ""}`;
                lockHelperPillPaint(badge);

                if (data.scope === "course") {
                    badge.textContent = `${displayCourse}: ★${formatNumber(rating)} D${formatNumber(difficulty)} N${data.count || 0}${data.complete === false ? "+" : ""}`;
                } else if (data.requestedScope === "course") {
                    badge.textContent = `${displayCourse}: overall ★${formatNumber(rating)} D${formatNumber(difficulty)}`;
                } else {
                    badge.textContent = `★${formatNumber(rating)} D${formatNumber(difficulty)}`;
                }

                badge.title = createRatingTooltip(data, rawName);
                badge.setAttribute("aria-label", `${badge.textContent}. Matched with ${matchedName}. ${clickHint}`);
                badge.dataset.sfuRmpRequestedScope = data.requestedScope || data.scope || "";
                badge.dataset.sfuRmpResolvedScope = data.scope || "";
                return;
            }

            badge.className = `${baseClass} missing`;
            badge.textContent = compact ? "RMP" : (data.requestedScope === "course" ? `${displayCourse}: no data` : "RMP");
            badge.title = data.requestedScope === "course"
                ? `No reliable RMP match for ${rawName} in ${displayCourse}.`
                : `No reliable RMP match for ${rawName}.`;
            badge.setAttribute("aria-label", `${badge.textContent}. ${clickHint}`);
            lockHelperPillPaint(badge);
        }).catch(() => {
            badge.className = `${baseClass} missing`;
            badge.textContent = "RMP";
            badge.title = `Could not load RMP data for ${rawName}.`;
            badge.setAttribute("aria-label", `Could not load RMP data for ${rawName}. Open Rate My Professors search.`);
            lockHelperPillPaint(badge);
        }), { eager: Boolean(options.eagerRmp) });

        return badge;
    }

    function scoreFromData(data) {
        const rating = SFURatings.stars(data.rating);
        const difficulty = SFURatings.stars(data.difficulty);
        const count = numberOrNull(data.count) || 0;

        // RMP sometimes returns 0/0 for profiles with no usable rating data. Treat that
        // as missing instead of showing a misleading red 25 score.
        const hasRealRating = rating !== null && Number(rating) > 0;
        const hasRealDifficulty = difficulty !== null && Number(difficulty) > 0;
        if (!hasRealRating && !hasRealDifficulty) return null;
        if (count <= 0 && !hasRealRating && !hasRealDifficulty) return null;

        const ratingPart = hasRealRating ? (rating / 5) * 75 : 37;
        const difficultyPart = hasRealDifficulty ? ((5 - difficulty) / 4) * 20 : 10;
        const confidencePart = Math.min(count, 20) / 20 * 5;

        return Math.max(0, Math.min(100, Math.round(ratingPart + difficultyPart + confidencePart)));
    }

    function scoreClass(score) {
        if (score === null || score === undefined || Number.isNaN(score)) return "unknown";
        if (score >= 80) return "green";
        if (score >= 65) return "yellow";
        if (score >= 50) return "orange";
        if (score >= 35) return "soft-red";
        return "red";
    }

    const HELPER_PILL_BACKGROUNDS = Object.freeze({
        rating: "#111111",
        loading: "#777777",
        missing: "#eeeeee",
        cd: "#3b6ea8",
        courseR: "#b5121b",
        warning: "#f59e0b",
        green: "#2f9e44",
        yellow: "#c9a227",
        orange: "#dd7f24",
        "soft-red": "#cf5f5f",
        red: "#b4232a",
        unknown: "#8a8a8a"
    });

    function setImportantStyle(element, property, value) {
        try {
            if (element && element.style && value !== undefined && value !== null) {
                element.style.setProperty(property, String(value), "important");
            }
        } catch {
            // Cosmetic lock only; never break page features.
        }
    }

    function getScorePillBackground(element) {
        if (!element || !element.classList) return HELPER_PILL_BACKGROUNDS.unknown;
        for (const className of ["green", "yellow", "orange", "soft-red", "red", "unknown"]) {
            if (element.classList.contains(className)) return HELPER_PILL_BACKGROUNDS[className];
        }
        return HELPER_PILL_BACKGROUNDS.unknown;
    }

    function lockHelperPillPaint(element) {
        if (!element || !element.classList) return element;
        try {
            element.dataset.sfuHelperUi = "true";
            setImportantStyle(element, "font-family", "Arial, sans-serif");
            setImportantStyle(element, "text-decoration", "none");
            setImportantStyle(element, "mix-blend-mode", "normal");
            setImportantStyle(element, "filter", "none");
            setImportantStyle(element, "forced-color-adjust", "none");
            setImportantStyle(element, "color-scheme", "light");

            if (element.classList.contains("sfu-rmp-rating-badge") || element.classList.contains("sfu-rmp-button-small")) {
                const missing = element.classList.contains("missing");
                const loading = element.classList.contains("loading");
                setImportantStyle(element, "background", missing ? HELPER_PILL_BACKGROUNDS.missing : loading ? HELPER_PILL_BACKGROUNDS.loading : HELPER_PILL_BACKGROUNDS.rating);
                setImportantStyle(element, "color", missing ? "#333333" : "#ffffff");
                setImportantStyle(element, "border-color", missing ? "#cccccc" : "transparent");
            } else if (element.classList.contains("sfu-rmp-score-pill")) {
                setImportantStyle(element, "background", getScorePillBackground(element));
                setImportantStyle(element, "color", "#ffffff");
                setImportantStyle(element, "border-color", "transparent");
            } else if (element.classList.contains("sfu-cd-pill")) {
                const missing = element.classList.contains("missing");
                const loading = element.classList.contains("loading");
                setImportantStyle(element, "background", missing ? HELPER_PILL_BACKGROUNDS.missing : loading ? HELPER_PILL_BACKGROUNDS.loading : HELPER_PILL_BACKGROUNDS.cd);
                setImportantStyle(element, "color", missing ? "#444444" : "#ffffff");
                setImportantStyle(element, "border-color", missing ? "#cccccc" : "transparent");
            } else if (element.classList.contains("sfu-course-r-pill")) {
                setImportantStyle(element, "background", `var(--sfu-program-r-bg, ${HELPER_PILL_BACKGROUNDS.courseR})`);
                setImportantStyle(element, "color", "var(--sfu-program-r-text, #ffffff)");
                setImportantStyle(element, "border-color", "transparent");
            } else if (element.classList.contains("sfu-rmp-course-warning-pill")) {
                setImportantStyle(element, "background", HELPER_PILL_BACKGROUNDS.warning);
                setImportantStyle(element, "color", "#ffffff");
                setImportantStyle(element, "border-color", "#b45309");
            }
        } catch {
            // Inline visual lock should never affect data loading or sorting.
        }
        return element;
    }

    function lockAllHelperPillPaint(root = document) {
        try {
            const selector = ".sfu-rmp-button-small, .sfu-rmp-rating-badge, .sfu-rmp-score-pill, .sfu-cd-pill, .sfu-course-r-pill, .sfu-rmp-course-warning-pill";
            const scope = root && root.querySelectorAll ? root : document;
            if (root?.matches?.(selector)) lockHelperPillPaint(root);
            scope.querySelectorAll?.(selector).forEach(lockHelperPillPaint);
        } catch {
            // Cosmetic lock only.
        }
    }

    function createScoreTooltip(data, score, rawName) {
        const rating = SFURatings.stars(data.rating);
        const difficulty = SFURatings.stars(data.difficulty);
        const count = numberOrNull(data.count) || 0;

        const hasRealRating = rating !== null && Number(rating) > 0;
        const hasRealDifficulty = difficulty !== null && Number(difficulty) > 0;
        const ratingPart = hasRealRating ? (rating / 5) * 75 : 37;
        const difficultyPart = hasRealDifficulty ? ((5 - difficulty) / 4) * 20 : 10;
        const confidencePart = Math.min(count, 20) / 20 * 5;
        const total = ratingPart + difficultyPart + confidencePart;
        const professorName = data.professor?.professorName || rawName;

        const lines = [
            `Score: ${score}/100`,
            `Matched with: ${professorName}`,
            `Formula: (rating / 5) × 75 + ((5 - difficulty) / 4) × 20 + min(N, 20) / 20 × 5`,
            `Rating: (${rating !== null ? formatNumber(rating) : "no data"} / 5) × 75 = ${ratingPart.toFixed(1)}`,
            `Difficulty: ((5 - ${difficulty !== null ? formatNumber(difficulty) : "no data"}) / 4) × 20 = ${difficultyPart.toFixed(1)}`,
            `Rating count: min(${count}, 20) / 20 × 5 = ${confidencePart.toFixed(1)}`,
            `Total: ${ratingPart.toFixed(1)} + ${difficultyPart.toFixed(1)} + ${confidencePart.toFixed(1)} = ${total.toFixed(1)} → ${score}`
        ];
        if (data.requestedScope === "course" && data.scope !== "course") {
            lines.push(`${getDisplayCourseCode(data.courseCode)} mode is active, but no course-specific RMP reviews were found or RMP rate-limited the request; using overall stats.`);
        }
        return lines.join("\n");
    }

    function setScoreCacheForScope(pill, scope, score) {
        if (!pill || !["overall", "course"].includes(scope)) return;
        const key = scope === "course" ? "sfuRmpScoreCourse" : "sfuRmpScoreOverall";
        const readyKey = scope === "course" ? "sfuRmpScoreCourseReady" : "sfuRmpScoreOverallReady";
        pill.dataset[readyKey] = "true";
        pill.dataset[key] = score === null || score === undefined || Number.isNaN(Number(score)) ? "" : String(score);
    }

    function getScoreCacheForScope(pill, scope) {
        if (!pill || !["overall", "course"].includes(scope)) return { ready: false, score: null };
        const key = scope === "course" ? "sfuRmpScoreCourse" : "sfuRmpScoreOverall";
        const readyKey = scope === "course" ? "sfuRmpScoreCourseReady" : "sfuRmpScoreOverallReady";
        const ready = pill.dataset[readyKey] === "true";
        const value = Number(pill.dataset[key]);
        return { ready, score: Number.isFinite(value) ? value : null };
    }

    function fetchAndCacheScoreForScope(pill, scope) {
        const cached = getScoreCacheForScope(pill, scope);
        if (cached.ready) return Promise.resolve(cached.score);
        const pendingKey = scope === "course" ? "__sfuRmpPendingCourseScore" : "__sfuRmpPendingOverallScore";
        if (pill[pendingKey]) return pill[pendingKey];

        const rawName = pill.dataset.sfuRmpRawName || "";
        const courseCode = pill.dataset.sfuRmpCourseCode || "";
        pill[pendingKey] = getProfessorDisplayData(rawName, courseCode, scope, { priority: 8, courseMode: scope === "course" ? "course" : undefined })
            .then((data) => {
                const score = scoreFromData(data);
                setScoreCacheForScope(pill, scope, score);
                return score;
            })
            .catch(() => {
                setScoreCacheForScope(pill, scope, null);
                return null;
            })
            .finally(() => {
                delete pill[pendingKey];
            });

        return pill[pendingKey];
    }

    function createScorePill(rawName, courseCode, options = {}) {
        const baseClass = `sfu-rmp-score-pill${options.compact ? " compact" : ""}`;
        const pill = document.createElement("a");
        pill.className = `${baseClass} unknown`;
        pill.dataset.sfuRmpPlaceholder = "true";
        pill.setAttribute("aria-label", "Open Rate My Professors search");
        pill.href = getSearchUrl(rawName);
        pill.target = "_blank";
        pill.rel = "noopener noreferrer";
        pill.title = "Professor score is waiting to load. Click to open Rate My Professors.";
        pill.dataset.sfuRmpScoreState = "loading";
        pill.dataset.sfuRmpRawName = rawName;
        pill.dataset.sfuRmpCourseCode = normalizeCourseCode(courseCode) || courseCode || "";

        runRmpTaskWhenNearViewport(pill, () => withRmpSkeleton(pill, getProfessorDisplayData(rawName, courseCode, null, {
            priority: Number(options.rmpPriority) || 0
        })).then((data) => {
            const professor = data.professor || {};
            const targetUrl = professor.profileUrl || getSearchUrl(rawName);
            const matchedName = professor.professorName || rawName;
            pill.href = targetUrl;
            const clickHint = targetUrl.includes("/search/")
                ? "Click to open Rate My Professors search."
                : "Click to open this professor on Rate My Professors.";
            const score = scoreFromData(data);
            setScoreCacheForScope(pill, data.requestedScope === "course" ? "course" : "overall", score);

            if (score === null) {
                pill.className = `${baseClass} unknown`;
                lockHelperPillPaint(pill);
                pill.textContent = "?";
                pill.title = data.requestedScope === "course"
                    ? `No reliable RMP match for ${rawName} in ${getDisplayCourseCode(data.courseCode)}.`
                    : `No reliable RMP match for ${rawName}.`;
                pill.setAttribute("aria-label", `No reliable professor score available for ${matchedName}. ${clickHint}`);
                pill.dataset.sfuRmpScoreState = "missing";
                delete pill.dataset.sfuRmpScore;
                notifyCourSysScoreUpdated(pill);
                return;
            }

            pill.className = `${baseClass} ${scoreClass(score)}${data.requestedScope === "course" && data.scope !== "course" ? " fallback" : ""}`;
            lockHelperPillPaint(pill);
            pill.textContent = String(score);
            pill.title = createScoreTooltip(data, score, rawName);
            pill.setAttribute("aria-label", `Professor score ${score} out of 100 for ${matchedName}. ${clickHint}`);
            pill.dataset.sfuRmpScore = String(score);
            pill.dataset.sfuRmpScoreState = "ready";
            pill.dataset.sfuRmpRequestedScope = data.requestedScope || data.scope || "";
            pill.dataset.sfuRmpResolvedScope = data.scope || "";
            notifyCourSysScoreUpdated(pill);
        }).catch((error) => {
            pill.className = `${baseClass} unknown`;
            lockHelperPillPaint(pill);
            pill.textContent = "?";
            pill.title = `Could not load RMP data for ${rawName}.`;
            pill.setAttribute("aria-label", `No reliable professor score available for ${rawName}.`);
            pill.dataset.sfuRmpScoreState = "missing";
            setScoreCacheForScope(pill, loadSettings().ratingScope === "course" ? "course" : "overall", null);
            delete pill.dataset.sfuRmpScore;
            appendActionLog("rmp.scorePill.error", {
                raw: rawName,
                course: getDisplayCourseCode(courseCode),
                error: error && error.message ? error.message : "unknown"
            }, "warn", "rmp");
            notifyCourSysScoreUpdated(pill);
        }), { eager: Boolean(options.eagerRmp) });

        return pill;
    }


    function textFromHtmlish(value) {
        const raw = String(value ?? "");
        if (!raw) return "";
        if (!/[<&]/.test(raw)) return cleanText(raw);
        try {
            const doc = new DOMParser().parseFromString(raw, "text/html");
            return cleanText(doc.body?.textContent || raw);
        } catch {
            return cleanText(raw.replace(/<[^>]+>/g, " "));
        }
    }

    function normalizeInstructorNameKey(name) {
        const canonical = canonicalizeInstructorName(name);
        return normalizeForTokens(canonical || name).replace(/\s+/g, " ");
    }

    function looksLikeInstructorText(text) {
        const cleaned = stripInstructorArtifacts(text);
        if (!cleaned || cleaned.length < 3) return false;
        if (/\b(TBA|staff|none|n\/?a)\b/i.test(cleaned)) return false;
        if (/\b(Burnaby|Surrey|Vancouver|Harbour|Off-campus|Campus|Distance|On-Campus)\b/i.test(cleaned)) return false;
        if (/\b\d{4}\b/.test(cleaned) && /\b(Spring|Summer|Fall)\b/i.test(cleaned)) return false;
        if (normalizeCourseCode(cleaned)) return false;
        return /[A-Za-z][a-z]+[,\s]+[A-Za-z]/.test(cleaned) || /;|\/|\n/.test(cleaned);
    }

    function looksLikeCourseTitleArtifact(text) {
        const cleaned = cleanText(text);
        if (!cleaned) return true;
        if (/^(data structures|programming|data structures\s*\/\s*programming)$/i.test(cleaned)) return true;
        if (/\b(calculus|introduction|introductory|probability|computing|programming|structures|algorithms|systems|software|database|linear algebra|statistics)\b/i.test(cleaned) && !/,/.test(cleaned)) {
            const words = cleaned.split(/\s+/).filter(Boolean);
            if (words.length <= 5) return true;
        }
        return false;
    }

    function normalizeCoursysCampusLabel(value) {
        const text = cleanText(textFromHtmlish(value));
        if (!text || /^(?:all|campus|n\/?a|none|tba|unknown)$/i.test(text)) return "";
        if (/burnaby/i.test(text)) return "Burnaby";
        if (/surrey/i.test(text)) return "Surrey";
        if (/vancouver|harbour|downtown/i.test(text)) return "Vancouver";
        if (/online|distance|remote|virtual/i.test(text)) return "Online";
        if (/off[- ]?campus/i.test(text)) return "Off campus";
        return text.replace(/\s+campus$/i, "").trim();
    }

    function findCoursysCampusText(texts, preferredIndex = -1) {
        const preferred = preferredIndex >= 0 ? normalizeCoursysCampusLabel(texts[preferredIndex]) : "";
        if (preferred) return preferred;
        for (const text of texts) {
            if (!/burnaby|surrey|vancouver|harbour|downtown|online|distance|remote|virtual|off[- ]?campus/i.test(text || "")) continue;
            const campus = normalizeCoursysCampusLabel(text);
            if (campus) return campus;
        }
        return "";
    }

    function getCourseSubjectAndNumber(courseCode) {
        const normalized = normalizeCourseCode(courseCode);
        if (!normalized) return null;
        const match = normalized.match(/^([A-Z]{2,5})([0-9]{3}[A-Z]?)$/);
        if (!match) return null;
        return { normalized, subject: match[1], number: match[2] };
    }

    function makeCoursysExactAllCourseDataUrl(parts) {
        const url = new URL("https://coursys.sfu.ca/browse/");
        // CourSys supports array-style filters and length=-1. This returns the complete
        // history for one course in a single request, e.g.
        // /browse/?subject[]=CMPT&number[]=120&tabledata=yes&length=-1&start=0
        // This is the most reliable source for R-menu stats across CourSys/Calendar/goSFU.
        url.searchParams.append("subject[]", parts.subject);
        url.searchParams.append("number[]", parts.number);
        url.searchParams.set("tabledata", "yes");
        url.searchParams.set("length", "-1");
        url.searchParams.set("start", "0");
        return url.toString();
    }

    function makeCoursysBrowseDataUrls(courseCode) {
        const parts = getCourseSubjectAndNumber(courseCode);
        if (!parts) return [];

        const makeUrl = (extra = {}) => {
            const url = new URL("https://coursys.sfu.ca/browse/");
            const defaults = {
                tabledata: "yes",
                draw: String(Math.floor(Date.now() % 1000000)),
                start: "0",
                length: "1000",
                semester: "all",
                subject: parts.subject,
                number: parts.number,
                section: "",
                instructor: "",
                campus: "all",
                mode: "all",
                crstitle: ""
            };

            Object.entries({ ...defaults, ...extra }).forEach(([key, value]) => {
                if (value !== undefined && value !== null) url.searchParams.set(key, value);
            });
            return url.toString();
        };

        // Primary query uses CourSys' exact array filters with length=-1, which returns all rows
        // for a single course in one response. The older paged/form/search URLs remain only as
        // fallbacks if CourSys ever changes that endpoint.
        return unique([
            makeCoursysExactAllCourseDataUrl(parts),
            // Form-filter query: fallback when the exact array endpoint is unavailable.
            makeUrl(),
            // Form filter + global search: helps newer DataTables responses.
            makeUrl({
                subject: parts.subject,
                number: parts.number,
                "search[value]": `${parts.subject} ${parts.number}`,
                "search[regex]": "false"
            }),
            // Global-only search: fallback for pages where the tabledata endpoint ignores form filters
            // unless the DataTables search box is set. This often returns the exact course history.
            makeUrl({
                subject: "",
                number: "",
                "search[value]": `${parts.subject} ${parts.number}`,
                "search[regex]": "false"
            }),
            makeUrl({
                subject: "",
                number: "",
                "search[value]": `${parts.subject}${parts.number}`,
                "search[regex]": "false"
            })
        ]);
    }

    function updateUrlPaging(url, start, length) {
        try {
            const parsed = new URL(url);
            parsed.searchParams.set("draw", String((Date.now() + start) % 1000000));
            parsed.searchParams.set("start", String(start));
            parsed.searchParams.set("length", String(length));
            return parsed.toString();
        } catch {
            return url;
        }
    }

    function isCoursysExactAllCourseDataUrl(url) {
        try {
            const parsed = new URL(url);
            return parsed.hostname === "coursys.sfu.ca"
                && /\/browse\/?$/.test(parsed.pathname)
                && parsed.searchParams.get("tabledata") === "yes"
                && parsed.searchParams.get("length") === "-1"
                && parsed.searchParams.has("subject[]")
                && parsed.searchParams.has("number[]");
        } catch {
            return false;
        }
    }

    function normalizeCoursysExactAllCourseDataUrl(url) {
        try {
            const parsed = new URL(url);
            parsed.searchParams.set("tabledata", "yes");
            parsed.searchParams.set("length", "-1");
            parsed.searchParams.set("start", "0");
            parsed.searchParams.delete("draw");
            return parsed.toString();
        } catch {
            return url;
        }
    }

    async function fetchCoursysDataRowsFromUrl(url, pageSize = 1000, maxRows = 4000, timeoutMs = 22000) {
        const firstJson = await requestJsonNoMemoryCache(updateUrlPaging(url, 0, pageSize), timeoutMs);
        const firstRows = Array.isArray(firstJson?.data) ? firstJson.data : [];
        if (!firstRows.length) return [];

        const filtered = Number(firstJson.recordsFiltered ?? firstJson.recordsTotal);
        const total = Number.isFinite(filtered) && filtered > firstRows.length
            ? Math.min(filtered, maxRows)
            : firstRows.length;

        if (firstRows.length >= total) return firstRows;

        // CourSys/DataTables can cap responses at 500 rows even when length=1000 is requested.
        // Using the requested page size would skip ranges (0, 500, 1500, 2500, ...), which made
        // R-menu stats different between Calendar/goSFU and CourSys. Use the actual returned size.
        const effectivePageSize = Math.max(1, Math.min(pageSize, firstRows.length));
        const starts = [];
        for (let start = firstRows.length; start < total; start += effectivePageSize) starts.push(start);

        const pages = await mapWithConcurrency(starts, 6, async (start) => {
            const json = await requestJsonNoMemoryCache(updateUrlPaging(url, start, pageSize), timeoutMs);
            return Array.isArray(json?.data) ? json.data : [];
        });

        return firstRows.concat(...pages).slice(0, total);
    }


    function getCoursysRowCourseCode(rowData) {
        const values = getArrayishValues(rowData);
        const texts = values.map(textFromHtmlish);
        return normalizeCourseCode(texts[1] || "") || normalizeCourseCode(texts.join(" "));
    }

    function coursysRowMentionsRequestedCourse(rowData, requestedCourseCode) {
        const requested = normalizeCourseCode(requestedCourseCode);
        if (!requested) return false;
        const values = getArrayishValues(rowData);
        const texts = values.map(textFromHtmlish);
        const rowCourse = normalizeCourseCode(texts[1] || "") || normalizeCourseCode(texts.join(" "));
        if (rowCourse) return rowCourse === requested;
        return texts.join(" ").replace(/\s+/g, " ").toUpperCase().includes(getDisplayCourseCode(requested));
    }

    function summarizeCoursysCourseRows(rawRows, requestedCourseCode) {
        const requested = normalizeCourseCode(requestedCourseCode);
        const rows = Array.isArray(rawRows) ? rawRows : [];
        let requestedRows = 0;
        let otherCourseRows = 0;
        let unknownCourseRows = 0;

        rows.forEach((row) => {
            const rowCourse = getCoursysRowCourseCode(row);
            if (!rowCourse) {
                unknownCourseRows += 1;
            } else if (rowCourse === requested) {
                requestedRows += 1;
            } else {
                otherCourseRows += 1;
            }
        });

        return { requestedRows, otherCourseRows, unknownCourseRows, totalRows: rows.length };
    }

    async function fetchCoursysCourseRowsFromUrl(url, courseCode, options = {}) {
        const requested = normalizeCourseCode(courseCode);
        const pageSize = Number(options.pageSize) > 0 ? Number(options.pageSize) : 500;
        const normalMaxRows = Number(options.maxRows) > 0 ? Number(options.maxRows) : 12000;
        const deepMaxRows = Number(options.deepMaxRows) > 0 ? Number(options.deepMaxRows) : 65000;
        const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 26000;
        const allowDeepScan = Boolean(options.allowDeepScan);
        const exactAllCourseUrl = isCoursysExactAllCourseDataUrl(url);

        if (exactAllCourseUrl) {
            const exactUrl = normalizeCoursysExactAllCourseDataUrl(url);
            const json = await requestJsonNoMemoryCache(exactUrl, timeoutMs);
            const rows = Array.isArray(json?.data) ? json.data : [];
            const summary = summarizeCoursysCourseRows(rows, requested);
            const matchedRows = rows.filter((row) => coursysRowMentionsRequestedCourse(row, requested));
            const recordsFiltered = Number(json?.recordsFiltered ?? json?.recordsTotal);
            const recordsTotal = Number(json?.recordsTotal ?? json?.recordsFiltered);
            const finiteFiltered = Number.isFinite(recordsFiltered) && recordsFiltered >= 0 ? recordsFiltered : rows.length;
            const finiteTotal = Number.isFinite(recordsTotal) && recordsTotal >= 0 ? recordsTotal : finiteFiltered;
            const trustedFull = rows.length > 0 && summary.otherCourseRows === 0;
            return {
                // With subject[]/number[] CourSys already filters to the exact course. If the row
                // shape changes and our detector cannot see the course code, still keep the rows.
                rows: matchedRows.length ? matchedRows : (trustedFull ? rows : []),
                rawRows: rows.length,
                requestedRows: summary.requestedRows || (trustedFull ? rows.length : 0),
                otherCourseRows: summary.otherCourseRows,
                unknownCourseRows: summary.unknownCourseRows,
                recordsFiltered: finiteFiltered,
                recordsTotal: finiteTotal,
                trustedFull,
                exhausted: true,
                sourceAppearsFiltered: true,
                exactAllCourse: true,
                scannedDeep: false
            };
        }

        const firstJson = await requestJsonNoMemoryCache(updateUrlPaging(url, 0, pageSize), timeoutMs);
        const firstRows = Array.isArray(firstJson?.data) ? firstJson.data : [];
        if (!firstRows.length) {
            return {
                rows: [],
                rawRows: 0,
                requestedRows: 0,
                otherCourseRows: 0,
                recordsFiltered: Number(firstJson?.recordsFiltered ?? 0) || 0,
                recordsTotal: Number(firstJson?.recordsTotal ?? 0) || 0,
                trustedFull: false,
                exhausted: true,
                sourceAppearsFiltered: false
            };
        }

        const firstSummary = summarizeCoursysCourseRows(firstRows, requested);
        const recordsFiltered = Number(firstJson.recordsFiltered ?? firstJson.recordsTotal);
        const recordsTotal = Number(firstJson.recordsTotal ?? firstJson.recordsFiltered);
        const finiteFiltered = Number.isFinite(recordsFiltered) && recordsFiltered > 0 ? recordsFiltered : firstRows.length;
        const finiteTotal = Number.isFinite(recordsTotal) && recordsTotal > 0 ? recordsTotal : finiteFiltered;

        // If the first page is mostly/entirely the requested course, the endpoint is really filtered.
        // If it contains many other courses, CourSys ignored our filters and we must treat it as a
        // global scan, not as complete course history.
        const sourceAppearsFiltered = firstSummary.requestedRows > 0 && firstSummary.otherCourseRows === 0;
        const targetTotal = sourceAppearsFiltered
            ? Math.min(Math.max(finiteFiltered, firstRows.length), normalMaxRows)
            : Math.min(Math.max(finiteTotal, finiteFiltered, firstRows.length), allowDeepScan ? deepMaxRows : normalMaxRows);

        const starts = [];
        for (let start = firstRows.length; start < targetTotal; start += Math.max(1, Math.min(pageSize, firstRows.length || pageSize))) {
            starts.push(start);
        }

        const pages = starts.length ? await mapWithConcurrency(starts, 8, async (start) => {
            const json = await requestJsonNoMemoryCache(updateUrlPaging(url, start, pageSize), timeoutMs);
            return Array.isArray(json?.data) ? json.data : [];
        }) : [];

        const allRows = firstRows.concat(...pages).slice(0, targetTotal);
        const matchedRows = allRows.filter((row) => coursysRowMentionsRequestedCourse(row, requested));
        const summary = summarizeCoursysCourseRows(allRows, requested);
        const exhausted = allRows.length >= Math.min(finiteTotal, targetTotal) || pages.some((page) => Array.isArray(page) && page.length === 0);
        const trustedFull = sourceAppearsFiltered && exhausted && summary.requestedRows > 0;

        return {
            rows: matchedRows,
            rawRows: allRows.length,
            requestedRows: summary.requestedRows,
            otherCourseRows: summary.otherCourseRows,
            unknownCourseRows: summary.unknownCourseRows,
            recordsFiltered: finiteFiltered,
            recordsTotal: finiteTotal,
            trustedFull,
            exhausted,
            sourceAppearsFiltered,
            scannedDeep: !sourceAppearsFiltered && allowDeepScan && allRows.length > normalMaxRows,
            exactAllCourse: false
        };
    }

    function getArrayishValues(rowData) {
        if (Array.isArray(rowData)) return rowData;
        if (!rowData || typeof rowData !== "object") return [];

        const namedKeys = [
            ["semester", "term"],
            ["course", "courseCode", "catalog", "class"],
            ["title", "courseTitle"],
            ["enroll", "enrollment"],
            ["instructors", "instructor", "instructorName", "instructorUserid"],
            ["campus"]
        ];

        const lowered = new Map(Object.keys(rowData).map((key) => [String(key).toLowerCase(), key]));
        const namedValues = namedKeys.map((keys) => {
            const actual = keys.map((key) => lowered.get(key.toLowerCase())).find(Boolean);
            return actual ? rowData[actual] : "";
        });

        if (namedValues.some((value) => cleanText(textFromHtmlish(value)))) return namedValues;

        return Object.keys(rowData).sort((a, b) => {
            const an = Number(a);
            const bn = Number(b);
            if (Number.isFinite(an) && Number.isFinite(bn)) return an - bn;
            return String(a).localeCompare(String(b));
        }).map((key) => rowData[key]);
    }

    function parseCoursysOfferingRow(rowData, requestedCourseCode) {
        const requested = normalizeCourseCode(requestedCourseCode);
        if (!requested) return null;

        const values = getArrayishValues(rowData);
        const texts = values.map(textFromHtmlish);
        const joined = texts.join(" ");
        const courseIndex = getCourseColumnIndex();
        const instructorIndex = getInstructorColumnIndex();
        const titleIndex = getColumnIndexByHeaderText(["title"]);
        const termIndex = getColumnIndexByHeaderText(["semester", "term"]);
        const campusIndex = getColumnIndexByHeaderText(["campus", "location"]);
        const courseText = (courseIndex >= 0 ? texts[courseIndex] : "") || texts[1] || "";
        const rowCourse = normalizeCourseCode(courseText) || normalizeCourseCode(joined);
        if (rowCourse && rowCourse !== requested) return null;
        if (!rowCourse && !joined.includes(requested)) return null;

        const instructorStartIndex = instructorIndex >= 0 ? instructorIndex : 4;
        let instructorText = stripInstructorArtifacts(texts[instructorStartIndex] || texts[4] || "");
        let instructors = splitInstructorCellText(instructorText);

        if (!instructors.length) {
            // Only inspect cells at/after the Instructor(s) column. Looking across the whole row
            // can accidentally treat course titles like "Data Structures/Programming" as instructors.
            const likelyInstructorChunks = texts.slice(instructorStartIndex).filter(looksLikeInstructorText);
            instructors = unique(likelyInstructorChunks.flatMap(splitInstructorCellText));
        }

        instructors = instructors
            .map((name) => cleanText(name.replace(/\b(instructor|instructors)\b:?/ig, " ")))
            .filter((name) => name.length >= 3)
            .filter((name) => /,/.test(name) || name.split(/\s+/).filter(Boolean).length >= 2)
            .filter((name) => !looksLikeCourseTitleArtifact(name))
            .filter((name) => !normalizeCourseCode(name));

        const term = (termIndex >= 0 ? texts[termIndex] : "") || texts[0] || "";
        const campus = findCoursysCampusText(texts, campusIndex >= 0 ? campusIndex : 5);
        return {
            courseCode: rowCourse || requested,
            term,
            campus,
            title: (titleIndex >= 0 ? texts[titleIndex] : "") || texts[2] || "",
            offeringKey: texts.map((text) => cleanText(text)).join("|"),
            instructors
        };
    }

    function mergeCourseOfferingsByInstructor(rows, courseCode) {
        const byInstructor = new Map();
        rows.forEach((row) => {
            const offering = parseCoursysOfferingRow(row, courseCode);
            if (!offering) return;

            // Keep scheduled offerings even when no instructor has been assigned.
            const historyOnly = !offering.instructors.length;
            (historyOnly ? ["Instructor unassigned"] : offering.instructors).forEach((name) => {
                const key = historyOnly ? "__unassigned__" : normalizeInstructorNameKey(name);
                if (!key) return;
                const existing = byInstructor.get(key) || {
                    name: cleanText(name),
                    historyOnly,
                    displayName: canonicalizeInstructorName(name) || cleanText(name),
                    offerings: 0,
                    terms: new Set(),
                    titles: new Set(),
                    aliases: new Set(),
                    offeringHistory: new Map()
                };
                existing.aliases.add(cleanText(name));
                const canonical = canonicalizeInstructorName(name);
                if (canonical) existing.aliases.add(canonical);
                existing.offerings += 1;
                if (offering.term) existing.terms.add(offering.term);
                if (offering.title) existing.titles.add(offering.title);
                if (offering.term) {
                    const historyKey = offering.offeringKey || [offering.term, offering.campus, offering.title].join("|");
                    existing.offeringHistory.set(historyKey, {
                        key: historyKey,
                        term: offering.term,
                        campus: offering.campus || "",
                        title: offering.title || ""
                    });
                }
                byInstructor.set(key, existing);
            });
        });

        return Array.from(byInstructor.values()).map((item) => ({
            name: item.name,
            historyOnly: Boolean(item.historyOnly),
            displayName: item.displayName || canonicalizeInstructorName(item.name) || item.name,
            aliases: Array.from(item.aliases || []).filter(Boolean),
            offerings: item.offerings,
            terms: Array.from(item.terms),
            offeringHistory: Array.from(item.offeringHistory.values()),
            titles: Array.from(item.titles).slice(0, 3)
        })).sort((a, b) => b.offerings - a.offerings || (a.displayName || a.name).localeCompare(b.displayName || b.name));
    }

    function collectVisibleCourseOfferings(courseCode) {
        const requested = normalizeCourseCode(courseCode);
        if (!requested) return [];
        const rows = [];

        const courSysTable = getCourSysTable();
        let usedCourSysTableRows = false;
        if (courSysTable) {
            const courseIndex = getCourseColumnIndex();
            const instructorIndex = getInstructorColumnIndex();
            const termIndex = getColumnIndexByHeaderText(["semester", "term"]);
            const campusIndex = getColumnIndexByHeaderText(["campus", "location"]);
            if (courseIndex >= 0 && instructorIndex >= 0) {
                Array.from(courSysTable.querySelectorAll("tbody tr")).forEach((row) => {
                    const cells = Array.from(row.querySelectorAll("td"));
                    const rowCourse = getCourseCodeFromText(cells[courseIndex]?.textContent || "");
                    if (normalizeCourseCode(rowCourse) !== requested) return;
                    const instructorText = cells[instructorIndex]?.dataset?.sfuRmpOriginalText ?? getInstructorTextFromCell(cells[instructorIndex]);
                    const termText = termIndex >= 0 ? cells[termIndex]?.textContent || "" : "";
                    const campusText = campusIndex >= 0 ? cells[campusIndex]?.textContent || "" : "";
                    rows.push([termText, rowCourse, "", "", instructorText, campusText]);
                    usedCourSysTableRows = true;
                });
            }
        }

        // On CourSys browse, instructor cells already have data-sfu-rmp-original-text. If we scan those
        // nodes after scanning the table rows, every visible offering is counted twice (for example,
        // 17 visible rows became 34 offerings). Only use this generic DOM fallback on pages without a
        // CourSys DataTable row source, such as Calendar, mySchedule, or goSFU.
        if (!usedCourSysTableRows) {
            document.querySelectorAll("[data-sfu-rmp-original-text][data-sfu-rmp-course-code]").forEach((node) => {
                const ownCourse = node.dataset.sfuRmpCourseCode;
                if (normalizeCourseCode(ownCourse) !== requested) return;
                const text = node.dataset.sfuRmpOriginalText ?? getInstructorTextFromCell(node);
                const names = splitInstructorCellText(text);
                if (names.length) rows.push(["", requested, "", "", names.join("; "), ""]);
            });
        }

        return mergeCourseOfferingsByInstructor(rows, requested);
    }

    function instructorSourceQuality(instructors) {
        if (!Array.isArray(instructors) || !instructors.length) return 0;
        const offeringWeight = instructors.reduce((sum, item) => sum + (Number(item.offerings) || 0), 0);
        return instructors.length * 10 + offeringWeight;
    }

    function chooseRicherCourseInstructorCache(a, b) {
        const validA = a && Array.isArray(a.instructors) && a.instructors.length ? a : null;
        const validB = b && Array.isArray(b.instructors) && b.instructors.length ? b : null;
        if (!validA) return validB;
        if (!validB) return validA;
        if (Boolean(validA.full) !== Boolean(validB.full)) return validA.full ? validA : validB;
        const aq = instructorSourceQuality(validA.instructors);
        const bq = instructorSourceQuality(validB.instructors);
        if (aq !== bq) return aq > bq ? validA : validB;
        if (validA.source === "coursys-page-bridge-full" && validB.source !== "coursys-page-bridge-full") return validA;
        if (validB.source === "coursys-page-bridge-full" && validA.source !== "coursys-page-bridge-full") return validB;
        return Number(validA.fetchedAt || 0) >= Number(validB.fetchedAt || 0) ? validA : validB;
    }

    async function persistCourseInstructorCache(cacheKey, result, startedAt) {
        if (!result || !result.full || !Array.isArray(result.instructors) || !result.instructors.length) return;

        const currentLocal = cacheGet(cacheKey);
        const currentShared = await sharedCacheGet(cacheKey);
        const currentBest = chooseRicherCourseInstructorCache(currentLocal, currentShared);
        const nextBest = chooseRicherCourseInstructorCache(currentBest, result);

        if (startedAt > derivedCacheClearedAt) cacheSet(cacheKey, nextBest);
        await sharedCacheSet(cacheKey, nextBest, startedAt);
    }

    async function collectCoursysBridgeCourseOfferings(courseCode) {
        if (!getCourSysTable()) return { instructors: [], full: false, source: "no-table" };

        try {
            const injected = await ensureCourSysDataTablesBridgeInjected();
            if (!injected) return { instructors: [], full: false, source: "bridge-unavailable" };
            const response = await requestCourSysDataTablesBridge("collectCourseRows", {
                courseCode: normalizeCourseCode(courseCode),
                allowFullFallback: true
            }, 30000);
            const rows = Array.isArray(response?.rowData) ? response.rowData : [];
            const instructors = mergeCourseOfferingsByInstructor(rows, courseCode);
            const recordsDisplay = Number(response?.recordsDisplay);
            const full = Boolean(response?.ok && rows.length && !response?.truncated && (!Number.isFinite(recordsDisplay) || rows.length >= recordsDisplay));
            appendActionLog("coursys.bridgeCourseData", {
                course: getDisplayCourseCode(courseCode),
                full,
                instructors: instructors.length,
                offerings: instructors.reduce((sum, item) => sum + (Number(item.offerings) || 0), 0),
                rowData: rows.length,
                recordsDisplay: Number.isFinite(recordsDisplay) ? recordsDisplay : "unknown",
                backgroundFetch: Boolean(response?.backgroundFetch),
                exactCourseFetch: Boolean(response?.exactCourseFetch),
                pageFetches: Number(response?.pageFetches || 0),
                clientSideCache: Boolean(response?.clientSideCache),
                truncated: Boolean(response?.truncated)
            }, "debug", "coursys");
            return {
                instructors,
                full,
                source: full ? "coursys-page-bridge-full" : "coursys-page-bridge-partial",
                response
            };
        } catch (error) {
            appendActionLog("coursys.bridgeCourseData", {
                course: getDisplayCourseCode(courseCode),
                full: false,
                instructors: 0,
                error: error && error.message ? error.message : "bridge failed"
            }, "debug", "coursys");
            return { instructors: [], full: false, source: "bridge-error" };
        }
    }

    async function fetchCoursysInstructorRows(courseCode, options = {}) {
        const normalized = normalizeCourseCode(courseCode);
        if (!normalized) return { instructors: [], source: "none", full: false };

        const cacheKey = `coursys-course-instructors-v21-unassigned-history:${normalized}`;
        const isCourSysBrowseContext = location.hostname === "coursys.sfu.ca" && /\/browse\/?/.test(location.pathname);
        let hasCourSysBridgeContext = Boolean(getCourSysTable());

        const promiseKey = `promise:${cacheKey}`;
        if (memoryCache.has(promiseKey)) return memoryCache.get(promiseKey);

        const startedAt = Date.now();
        const promise = (async () => {
            const localCached = cacheGet(cacheKey);
            const sharedCached = await sharedCacheGet(cacheKey);
            const cached = chooseRicherCourseInstructorCache(localCached, sharedCached);

            if (cached && Array.isArray(cached.instructors)) {
                if (!isCourSysBrowseContext || cached.source === "coursys-page-bridge-full") {
                    appendActionLog("coursys.fullCourseData", {
                        course: getDisplayCourseCode(normalized),
                        source: `${cached.source || "cached-full"}-shared-cache`,
                        full: Boolean(cached.full),
                        instructors: cached.instructors.length,
                        offerings: cached.instructors.reduce((sum, item) => sum + (Number(item.offerings) || 0), 0),
                        quality: instructorSourceQuality(cached.instructors)
                    });
                    return cached;
                }
            }

            // If we are actually on CourSys, wait briefly for the DataTables bridge before using
            // any weaker background/shared-cache result. Opening R immediately after page load used
            // to return the smaller Calendar background cache before the CourSys table was ready.
            if (isCourSysBrowseContext && !hasCourSysBridgeContext) {
                const waitStarted = Date.now();
                while (!getCourSysTable() && Date.now() - waitStarted < 9000) {
                    await new Promise((resolve) => window.setTimeout(resolve, 250));
                }
                hasCourSysBridgeContext = Boolean(getCourSysTable());
            }

            // Try every available source, then keep the richest instructor history.
            // Background CourSys requests can return a small partial slice on some pages, so they must
            // not override the DataTables bridge or the already visible filtered table.
            const visibleFallback = collectVisibleCourseOfferings(normalized);
            const visibleQuality = instructorSourceQuality(visibleFallback);

            const fullTimeoutMs = Number(options.fullTimeoutMs) > 0 ? Number(options.fullTimeoutMs) : 24000;
            const allowDeepScan = Boolean(options.reliableScan || options.highPriority);
            const coursysDataUrls = makeCoursysBrowseDataUrls(normalized);
            const scanCourSysUrl = (url) => withTimeout((async () => {
                const scan = await fetchCoursysCourseRowsFromUrl(url, normalized, {
                    pageSize: 500,
                    maxRows: 12000,
                    deepMaxRows: allowDeepScan ? 65000 : 12000,
                    timeoutMs: fullTimeoutMs,
                    allowDeepScan
                });
                const instructors = scan.rows.length ? mergeCourseOfferingsByInstructor(scan.rows, normalized) : [];
                return { instructors, scan };
            })(), fullTimeoutMs + 1000, { instructors: [], scan: null });

            // First ask CourSys for the exact course history. The old high-priority path also
            // started a full DataTables scan immediately, which downloaded thousands of unrelated
            // rows even when this one-request endpoint succeeded. Only use the page bridge as a
            // fallback after the exact request proves unusable.
            const exactBackgroundPromise = coursysDataUrls[0]
                ? scanCourSysUrl(coursysDataUrls[0])
                : Promise.resolve({ instructors: [], scan: null });
            const exactBackgroundResult = await exactBackgroundPromise;
            const exactBackgroundTrusted = Boolean(exactBackgroundResult?.scan?.trustedFull);

            const bridgePromise = exactBackgroundTrusted
                ? Promise.resolve({ instructors: [], full: false, source: "skipped-exact-background-trusted" })
                : withTimeout(
                    collectCoursysBridgeCourseOfferings(normalized),
                    12000,
                    { instructors: [], full: false, source: "bridge-timeout" }
                );

            const makeResult = (instructors, source, full) => ({
                instructors: Array.isArray(instructors) ? instructors : [],
                source,
                full: Boolean(full),
                fetchedAt: Date.now()
            });

            const logChosen = (label, result) => {
                appendActionLog(label, {
                    course: getDisplayCourseCode(normalized),
                    source: result.source,
                    full: result.full,
                    instructors: result.instructors.length,
                    offerings: result.instructors.reduce((sum, item) => sum + (Number(item.offerings) || 0), 0),
                    quality: instructorSourceQuality(result.instructors)
                });
            };

            // The exact CourSys endpoint with subject[]/number[]/length=-1 is the source of truth.
            // The page bridge is only a fallback/secondary candidate: returning it early caused the same
            // course to show different stats on CourSys vs Calendar/goSFU.
            const bridgeResult = await bridgePromise;
            const bridgeRows = Array.isArray(bridgeResult) ? bridgeResult : (Array.isArray(bridgeResult?.instructors) ? bridgeResult.instructors : []);
            const bridgeFull = Boolean(!Array.isArray(bridgeResult) && bridgeResult?.full);
            const bridgeSource = (!Array.isArray(bridgeResult) && bridgeResult?.source) || (bridgeFull ? "coursys-page-bridge-full" : "coursys-page-bridge-partial");
            const bridgeQuality = instructorSourceQuality(bridgeRows);
            const cachedQuality = cached && Array.isArray(cached.instructors) ? instructorSourceQuality(cached.instructors) : 0;
            void bridgeQuality;
            void cachedQuality;

            let backgroundResults = [exactBackgroundResult];
            if (!exactBackgroundTrusted) {
                const fallbackPromises = coursysDataUrls.slice(1).map((url) => scanCourSysUrl(url));
                const fallbackSettled = await Promise.allSettled(fallbackPromises);
                backgroundResults = backgroundResults.concat(fallbackSettled.map((result) => (
                    result.status === "fulfilled" && result.value ? result.value : { instructors: [], scan: null }
                )));
            }

            let bestTrustedBackground = null;
            let bestPartialBackground = null;
            backgroundResults.forEach((value) => {
                const instructors = Array.isArray(value.instructors) ? value.instructors : [];
                if (!instructors.length) return;
                const candidate = { instructors, scan: value.scan || null };
                const trusted = Boolean(candidate.scan && candidate.scan.trustedFull);
                if (trusted) {
                    if (!bestTrustedBackground || instructorSourceQuality(instructors) > instructorSourceQuality(bestTrustedBackground.instructors)) {
                        bestTrustedBackground = candidate;
                    }
                } else if (!bestPartialBackground || instructorSourceQuality(instructors) > instructorSourceQuality(bestPartialBackground.instructors)) {
                    bestPartialBackground = candidate;
                }
            });

            const bestBackgroundCandidate = bestTrustedBackground || bestPartialBackground || { instructors: [], scan: null };
            const backgroundIsTrusted = Boolean(bestTrustedBackground);
            if (bestBackgroundCandidate.scan) {
                appendActionLog("coursys.backgroundScan", {
                    course: getDisplayCourseCode(normalized),
                    trusted: backgroundIsTrusted,
                    instructors: bestBackgroundCandidate.instructors.length,
                    offerings: bestBackgroundCandidate.instructors.reduce((sum, item) => sum + (Number(item.offerings) || 0), 0),
                    rawRows: bestBackgroundCandidate.scan.rawRows,
                    requestedRows: bestBackgroundCandidate.scan.requestedRows,
                    otherCourseRows: bestBackgroundCandidate.scan.otherCourseRows,
                    recordsFiltered: bestBackgroundCandidate.scan.recordsFiltered,
                    recordsTotal: bestBackgroundCandidate.scan.recordsTotal,
                    deep: Boolean(bestBackgroundCandidate.scan.scannedDeep),
                    exactAllCourse: Boolean(bestBackgroundCandidate.scan.exactAllCourse)
                });
            }

            const candidates = [
                makeResult(bestBackgroundCandidate.instructors, backgroundIsTrusted ? "coursys-background-full" : "coursys-background-partial", backgroundIsTrusted),
                makeResult(bridgeRows, bridgeSource, bridgeFull),
                cached && Array.isArray(cached.instructors) ? makeResult(cached.instructors, cached.source || "cached-full", Boolean(cached.full)) : null,
                makeResult(visibleFallback, "visible-page-fallback", false)
            ].filter((item) => item && item.instructors.length);

            candidates.sort((a, b) => {
                // A partial visible-page fallback must never beat a full CourSys history just because it
                // accidentally has a higher quality score. This caused doubled visible rows to override
                // a correct full result.
                if (a.full !== b.full) return a.full ? -1 : 1;
                const q = instructorSourceQuality(b.instructors) - instructorSourceQuality(a.instructors);
                if (q) return q;
                return a.source.localeCompare(b.source);
            });

            const best = candidates[0] || makeResult([], "none", false);
            if (best.instructors.length && best.full) await persistCourseInstructorCache(cacheKey, best, startedAt);

            if (best.instructors.length) {
                logChosen(best.full ? "coursys.fullCourseData" : "coursys.fallbackVisibleData", best);
                return best;
            }

            appendActionLog("coursys.fallbackVisibleData", {
                course: getDisplayCourseCode(normalized),
                source: "none",
                instructors: 0,
                offerings: 0,
                quality: 0
            });
            return best;
        })();

        setMemoryCache(promiseKey, promise);
        releaseMemoryRequest(promiseKey, promise);
        return promise;
    }

    async function mapWithConcurrency(items, concurrency, worker) {
        const result = new Array(items.length);
        let index = 0;
        const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
            while (index < items.length) {
                const currentIndex = index;
                index += 1;
                result[currentIndex] = await worker(items[currentIndex], currentIndex);
            }
        });
        await Promise.all(runners);
        return result;
    }

    function getCourseDataLabel(data) {
        if (!data) return "no data";
        if (data.scope === "course") {
            const count = Number(data.count) || 0;
            return data.complete === false
                ? `${count}+ recent course review${count === 1 ? "" : "s"}`
                : `${count} course review${count === 1 ? "" : "s"}`;
        }
        if (data.fallbackFromCourse) return "overall fallback";
        return "overall";
    }

    function formatCourseTeachingCount(count) {
        const n = Number(count) || 0;
        if (n <= 0) return "not seen in CourSys history";
        if (n === 1) return "taught once";
        return `taught ${n} times`;
    }

    function formatCourseTeachingCountCompact(count) {
        const n = Number(count) || 0;
        if (n <= 0) return "0 taught";
        return `${n} taught`;
    }

    function formatReviewCountCompact(count) {
        const n = Number(count) || 0;
        return `${n} review${n === 1 ? "" : "s"}`;
    }

    function hasCourseProfessorScore(item) {
        return SFURatings.number(item?.score, 0, 100) !== null;
    }

    function calculateCourseTeacherChance(professors) {
        const rated = (Array.isArray(professors) ? professors : [])
            .filter((item) => hasCourseProfessorScore(item) && Number(item.offerings) > 0);

        const totalOfferings = rated.reduce((sum, item) => sum + (Number(item.offerings) || 0), 0);
        if (!rated.length || totalOfferings <= 0) {
            return { hasData: false, totalOfferings: 0, goodOfferings: 0, badOfferings: 0, goodPercent: null, badPercent: null };
        }

        const goodItems = rated.filter((item) => Number(item.score) >= 75);
        const badItems = rated.filter((item) => Number(item.score) <= 60);
        const goodOfferings = goodItems.reduce((sum, item) => sum + (Number(item.offerings) || 0), 0);
        const badOfferings = badItems.reduce((sum, item) => sum + (Number(item.offerings) || 0), 0);

        return {
            hasData: true,
            totalOfferings,
            ratedProfessorCount: rated.length,
            goodProfessorCount: goodItems.length,
            badProfessorCount: badItems.length,
            goodOfferings,
            badOfferings,
            goodPercent: Math.round((goodOfferings / totalOfferings) * 100),
            badPercent: Math.round((badOfferings / totalOfferings) * 100),
            goodThreshold: 75,
            badThreshold: 60
        };
    }

    function countResolvedRmpProfiles(professors) {
        return (Array.isArray(professors) ? professors : [])
            .filter((item) => hasCourseProfessorScore(item) || SFURatings.stars(item.rating) !== null || SFURatings.stars(item.difficulty) !== null)
            .length;
    }

    function calculateCourseRankingSortScore(professors) {
        const rated = (Array.isArray(professors) ? professors : []).filter(hasCourseProfessorScore);
        if (!rated.length) return null;

        const withOfferings = rated.filter((item) => Number(item.offerings) > 0);
        const source = withOfferings.length ? withOfferings : rated;
        const totalWeight = source.reduce((sum, item) => sum + Math.max(1, Number(item.offerings) || 0), 0);
        if (totalWeight <= 0) return null;

        const weighted = source.reduce((sum, item) => {
            const weight = Math.max(1, Number(item.offerings) || 0);
            return sum + Number(item.score) * weight;
        }, 0);
        return Math.max(0, Math.min(100, Math.round(weighted / totalWeight)));
    }

    function getRankedProfessorKey(item) {
        const url = item?.profileUrl || "";
        const professorId = parseProfessorIdFromUrl(url);
        if (professorId) return `rmp:${professorId}`;
        return `name:${normalizeInstructorNameKey(item?.name || item?.rawName || "")}`;
    }

    function preferRankedProfessorCandidate(candidate, existing) {
        if (!existing) return true;
        const candidateCourse = candidate.dataScope === "course" && !candidate.fallbackFromCourse;
        const existingCourse = existing.dataScope === "course" && !existing.fallbackFromCourse;
        if (candidateCourse !== existingCourse) return candidateCourse;
        if ((candidate.count || 0) !== (existing.count || 0)) return (candidate.count || 0) > (existing.count || 0);
        if ((candidate.score || 0) !== (existing.score || 0)) return (candidate.score || 0) > (existing.score || 0);
        return (candidate.offerings || 0) > (existing.offerings || 0);
    }

    function mergeRankedProfessorDuplicates(items) {
        const byKey = new Map();

        items.filter(Boolean).forEach((item) => {
            const key = getRankedProfessorKey(item);
            const existing = byKey.get(key);
            const mergedTerms = unique([...(existing?.terms || []), ...(item.terms || [])]);
            const mergedAliases = unique([...(existing?.aliases || []), ...(item.aliases || []), item.rawName, item.name]);
            const mergedHistoryMap = new Map();
            [...(existing?.offeringHistory || []), ...(item.offeringHistory || [])].forEach((offering) => {
                if (!offering) return;
                const offeringKey = cleanText(offering.key) || [cleanText(offering.term), cleanText(offering.campus), cleanText(offering.title)].join("|");
                if (offeringKey) mergedHistoryMap.set(offeringKey, offering);
            });
            const mergedOfferingHistory = Array.from(mergedHistoryMap.values());
            const mergedOfferings = (existing?.offerings || 0) + (item.offerings || 0);

            if (preferRankedProfessorCandidate(item, existing)) {
                byKey.set(key, {
                    ...(item || {}),
                    offerings: mergedOfferings || item.offerings || 0,
                    terms: mergedTerms,
                    offeringHistory: mergedOfferingHistory,
                    aliases: mergedAliases
                });
            } else if (existing) {
                existing.offerings = mergedOfferings || existing.offerings || 0;
                existing.terms = mergedTerms;
                existing.offeringHistory = mergedOfferingHistory;
                existing.aliases = mergedAliases;
            }
        });

        return Array.from(byKey.values());
    }

    function getNonOverlappingCourseRankingSlices(professors, limit) {
        const items = Array.isArray(professors) ? professors.filter(Boolean) : [];
        const count = items.length;
        const safeLimit = Math.max(1, Math.min(5, Number(limit) || 5));
        const best = items.slice(0, Math.min(safeLimit, count));
        const worstStart = Math.max(best.length, count - safeLimit);
        const worst = worstStart < count ? items.slice(worstStart).reverse() : [];
        return { best, worst };
    }

    function hasExactCourseFilterInUrl(courseCode) {
        const parts = getCourseSubjectAndNumber(courseCode);
        if (!parts) return false;
        try {
            const params = new URLSearchParams(location.search || "");
            const subjects = [...params.getAll("subject[]"), ...params.getAll("subject")].map((value) => String(value || "").toUpperCase());
            const numbers = [...params.getAll("number[]"), ...params.getAll("number")].map((value) => String(value || "").toUpperCase());
            return subjects.includes(parts.subject) && numbers.includes(parts.number);
        } catch {
            return false;
        }
    }

    function isSpecificCourseHighlightContext(courseCode) {
        const normalized = normalizeCourseCode(courseCode);
        if (!normalized) return false;

        const onCourSysBrowse = location.hostname === "coursys.sfu.ca" && /\/browse\/?/i.test(location.pathname);
        if (!onCourSysBrowse && !getCourSysTable()) return true;
        if (hasExactCourseFilterInUrl(normalized)) return true;

        const rows = getCourSysBodyRows();
        if (!rows.length) return true;

        const visibleCourses = unique(rows
            .map((row) => normalizeCourseCode(getCourseCodeFromRow(row)))
            .filter(Boolean));

        // Highlight only when CourSys is effectively showing one specific course.
        // This avoids firing full ranking requests for a broad all-courses table.
        return visibleCourses.length === 1 && visibleCourses[0] === normalized;
    }

    function rankedProfessorMatchesName(rawName, rankedItem) {
        if (!rawName || !rankedItem) return false;
        const candidates = unique([
            rankedItem.name,
            rankedItem.rawName,
            rankedItem.displayName,
            ...(Array.isArray(rankedItem.aliases) ? rankedItem.aliases : [])
        ].filter(Boolean));

        const rawKey = normalizeInstructorNameKey(rawName);
        return candidates.some((candidate) => {
            if (!candidate) return false;
            if (normalizeInstructorNameKey(candidate) === rawKey) return true;
            return professorIdentityMatch(rawName, candidate).ok || professorIdentityMatch(candidate, rawName).ok;
        });
    }

    function clearCourseProfessorHighlight(wrapper, nameEl) {
        const targetName = nameEl || wrapper?.querySelector?.(".sfu-rmp-name");
        if (wrapper) {
            wrapper.classList.remove("sfu-rmp-prof-highlight-best", "sfu-rmp-prof-highlight-worst", "sfu-rmp-prof-highlight-pending");
            delete wrapper.dataset.sfuRmpHighlightKind;
            delete wrapper.dataset.sfuRmpHighlightRank;
            delete wrapper.dataset.sfuRmpHighlightToken;
        }
        if (targetName) {
            targetName.classList.remove("sfu-rmp-name-highlight-best", "sfu-rmp-name-highlight-worst");
            targetName.removeAttribute("data-sfu-rmp-highlight-label");
            if (targetName.dataset.sfuRmpHighlightTitleManaged === "true") {
                targetName.removeAttribute("title");
                delete targetName.dataset.sfuRmpHighlightTitleManaged;
            }
        }
    }

    function setCourseProfessorHighlight(wrapper, nameEl, kind, rank, item, ranking) {
        const targetName = nameEl || wrapper?.querySelector?.(".sfu-rmp-name");
        if (!wrapper || !targetName || !["best", "worst"].includes(kind)) return;

        clearCourseProfessorHighlight(wrapper, targetName);
        wrapper.classList.add(kind === "best" ? "sfu-rmp-prof-highlight-best" : "sfu-rmp-prof-highlight-worst");
        wrapper.dataset.sfuRmpHighlightKind = kind;
        wrapper.dataset.sfuRmpHighlightRank = String(rank);
        targetName.classList.add(kind === "best" ? "sfu-rmp-name-highlight-best" : "sfu-rmp-name-highlight-worst");
        targetName.dataset.sfuRmpHighlightLabel = kind === "best" ? `Top ${rank}` : `Bottom ${rank}`;

        const displayCourse = getDisplayCourseCode(ranking?.courseCode || wrapper.dataset.sfuRmpCourseCode || "this course");
        const scopeText = ranking?.rankingScope === "course" ? "this-course RMP" : "overall RMP";
        const label = kind === "best" ? "best" : "weakest";
        const currentTitle = targetName.getAttribute("title") || "";
        const highlightTitle = `${kind === "best" ? "Top" : "Bottom"} ${rank} ${label} professor for ${displayCourse} by ${scopeText}. Score: ${item?.score ?? "?"}/100.`;
        targetName.title = currentTitle && !currentTitle.includes("professor for")
            ? `${currentTitle}
${highlightTitle}`
            : highlightTitle;
        targetName.dataset.sfuRmpHighlightTitleManaged = "true";
    }

    async function getCachedCourseProfessorRankings(courseCode, rankingScope) {
        const normalized = normalizeCourseCode(courseCode);
        if (!normalized) return null;
        const scope = rankingScope === "course" ? "course" : "overall";
        const cacheKey = `course-professor-rankings-v19-instructor-forecast:${normalized}:${scope}`;
        const promiseKey = `cached-only:${cacheKey}`;
        if (memoryCache.has(promiseKey)) return memoryCache.get(promiseKey);
        const promise = (async () => {
            const localCached = cacheGet(cacheKey);
            const sharedCached = await sharedCacheGet(cacheKey);
            return chooseRicherCourseRankingCache(localCached, sharedCached);
        })();
        setMemoryCache(promiseKey, promise);
        releaseMemoryRequest(promiseKey, promise);
        return promise;
    }

    async function maybeAttachCourseProfessorHighlight(wrapper, nameEl, rawName, courseCode) {
        const currentSettings = loadSettings();
        clearCourseProfessorHighlight(wrapper, nameEl);

        if (!currentSettings.courseProfessorHighlightEnabled) return;
        if (!wrapper || !nameEl || !rawName) return;
        if (!currentSettings.helperEnabled || !isRmpEnabledForCurrentPage()) return;

        const normalized = normalizeCourseCode(courseCode);
        if (!normalized || !isSpecificCourseHighlightContext(normalized)) return;

        try {
            // Highlighting never starts RMP/CourSys traffic. It only reuses a ranking that
            // was already loaded by an explicit Course R action or a previous session.
            const ranking = await getCachedCourseProfessorRankings(normalized, currentSettings.courseRankScope);
            if (!document.documentElement.contains(wrapper)) return;
            const professors = Array.isArray(ranking?.professors) ? ranking.professors : [];
            if (!professors.length) return;

            const { best, worst } = getNonOverlappingCourseRankingSlices(professors, 1);
            const bestIndex = best.findIndex((item) => rankedProfessorMatchesName(rawName, item));
            if (bestIndex >= 0) {
                setCourseProfessorHighlight(wrapper, nameEl, "best", bestIndex + 1, best[bestIndex], ranking);
                return;
            }

            const worstIndex = worst.findIndex((item) => rankedProfessorMatchesName(rawName, item));
            if (worstIndex >= 0) {
                setCourseProfessorHighlight(wrapper, nameEl, "worst", worstIndex + 1, worst[worstIndex], ranking);
            }
        } catch {
            // Cached highlighting is optional and must never affect the native page.
        }
    }

    function refreshCourseProfessorHighlightsOnPage() {
        document.querySelectorAll(".sfu-rmp-prof-wrapper").forEach((wrapper) => {
            const nameEl = wrapper.querySelector(".sfu-rmp-name");
            const rawName = wrapper.dataset.sfuRmpRawName || nameEl?.textContent || "";
            const courseCode = wrapper.dataset.sfuRmpCourseCode || "";
            maybeAttachCourseProfessorHighlight(wrapper, nameEl, rawName, courseCode);
        });
    }

    function rankingResultQuality(result) {
        if (!result || !Array.isArray(result.professors)) return 0;
        const offerings = result.professors.reduce((sum, item) => sum + (Number(item.offerings) || 0), 0);
        const professorCount = Number(result.professorCount) || result.professors.length;
        return professorCount * 10 + offerings;
    }

    function chooseRicherCourseRankingCache(a, b) {
        const validA = a && Array.isArray(a.professors) && a.professors.length ? a : null;
        const validB = b && Array.isArray(b.professors) && b.professors.length ? b : null;
        if (!validA) return validB;
        if (!validB) return validA;
        if (Boolean(validA.fullData) !== Boolean(validB.fullData)) return validA.fullData ? validA : validB;
        const aq = rankingResultQuality(validA);
        const bq = rankingResultQuality(validB);
        if (aq !== bq) return aq > bq ? validA : validB;
        if (validA.source === "coursys-page-bridge-full" && validB.source !== "coursys-page-bridge-full") return validA;
        if (validB.source === "coursys-page-bridge-full" && validA.source !== "coursys-page-bridge-full") return validB;
        return validA;
    }

    async function persistCourseRankingCache(cacheKey, result, startedAt) {
        if (!result || !result.fullData || !Array.isArray(result.professors) || !result.professors.length) return result;
        const currentLocal = cacheGet(cacheKey);
        const currentShared = await sharedCacheGet(cacheKey);
        const currentBest = chooseRicherCourseRankingCache(currentLocal, currentShared);
        const nextBest = chooseRicherCourseRankingCache(currentBest, result);
        if (startedAt > derivedCacheClearedAt) cacheSet(cacheKey, nextBest);
        await sharedCacheSet(cacheKey, nextBest, startedAt);
        return nextBest;
    }

    async function getCourseProfessorRankings(courseCode, options = {}) {
        const normalized = normalizeCourseCode(courseCode);
        if (!normalized) return { courseCode, source: "none", professors: [] };

        const settings = loadSettings();
        const requestedRankingScope = options.rankingScope || settings.courseRankScope;
        const rankingScope = ["overall", "course"].includes(requestedRankingScope) ? requestedRankingScope : "overall";
        const cacheKey = `course-professor-rankings-v19-instructor-forecast:${normalized}:${rankingScope}`;

        const promiseKey = `promise:${cacheKey}:${options.highPriority ? "hi" : "normal"}`;
        if (memoryCache.has(promiseKey)) return memoryCache.get(promiseKey);

        const startedAt = Date.now();
        const promise = (async () => {
            const localCached = cacheGet(cacheKey);
            const sharedCached = await sharedCacheGet(cacheKey);
            const cached = chooseRicherCourseRankingCache(localCached, sharedCached);
            if (cached && Array.isArray(cached.professors)) {
                appendActionLog("courseRanking.loaded", {
                    course: getDisplayCourseCode(normalized),
                    scope: rankingScope,
                    source: `${cached.source || "cached"}-shared-cache`,
                    fullData: Boolean(cached.fullData),
                    historicalInstructors: cached.professorCount || cached.professors.length,
                    resolvedProfiles: countResolvedRmpProfiles(cached.professors),
                    professors: cached.professors.length,
                    sortScore: Number.isFinite(Number(cached.sortScore)) ? Number(cached.sortScore) : calculateCourseRankingSortScore(cached.professors)
                });
                return cached;
            }

            options.onStage?.("Loading teaching history…");
            const instructorFetch = await fetchCoursysInstructorRows(normalized, {
                fullTimeoutMs: options.highPriority ? 18000 : 14000,
                highPriority: Boolean(options.highPriority),
                reliableScan: Boolean(options.highPriority)
            });
            const instructorRows = Array.isArray(instructorFetch?.instructors) ? instructorFetch.instructors : [];
            // R menu and course-level sorting must use the full historical instructor set.
            // Keep only a very high safety cap to prevent pathological pages from exploding requests;
            // normal SFU courses are far below this. UI hover/highlight limits are applied only when
            // rendering summaries and never here.
            const rankingRows = instructorRows.filter((entry) => !entry.historyOnly && !window.SFUCourseInsights?.isUnassignedInstructor?.(entry.name)).slice(0, 250);
            appendActionLog("courseRanking.historicalInstructors", {
                course: getDisplayCourseCode(normalized),
                scope: rankingScope,
                source: instructorFetch?.source || "unknown",
                fullData: Boolean(instructorFetch?.full),
                historicalInstructors: instructorRows.length,
                resolvedCandidates: rankingRows.length,
                capped: instructorRows.length > rankingRows.length
            }, "info", "courseRanking");

            options.onStage?.("Checking professor ratings…", rankingRows);
            const professors = await mapWithConcurrency(rankingRows, RMP_PROFILE_BATCH_SIZE, async (entry) => {
                const searchName = entry.name || entry.displayName;
                let courseData = null;
                let overallData = null;

                if (rankingScope === "overall") {
                    overallData = await getProfessorDisplayData(searchName, normalized, "overall", { priority: options.highPriority ? 10 : 1 });
                } else {
                    [courseData, overallData] = await Promise.all([
                        getProfessorDisplayData(searchName, normalized, "course", { priority: options.highPriority ? 10 : 1, courseMode: "course", maxPages: 4, minMatches: 5, minPages: 2 }),
                        getProfessorDisplayData(searchName, normalized, "overall", { priority: options.highPriority ? 10 : 1 })
                    ]);
                }

                const rankData = rankingScope === "overall" ? overallData : (courseData || overallData);
                const score = scoreFromData(rankData);

                const professor = rankData.professor || overallData?.professor || {};
                const profileUrl = professor.profileUrl || getSearchUrl(searchName);
                const displayName = professor.professorName || entry.displayName || entry.name;

                return {
                    name: displayName,
                    rawName: entry.name,
                    displayName: entry.displayName || displayName,
                    aliases: entry.aliases || [],
                    profileUrl,
                    score,
                    scoreClass: scoreClass(score),
                    rating: rankData.rating,
                    difficulty: rankData.difficulty,
                    count: rankData.count || 0,
                    topTags: professor.topTags || [],
                    dataScope: rankData.scope,
                    requestedRankScope: rankingScope,
                    fallbackFromCourse: Boolean(rankData.fallbackFromCourse),
                    dataLabel: getCourseDataLabel(rankData),
                    offerings: entry.offerings || 0,
                    terms: entry.terms || [],
                    offeringHistory: entry.offeringHistory || []
                };
            });

            options.onStage?.("Sorting professor ratings…");
            const uniqueProfessors = mergeRankedProfessorDuplicates(professors)
                .sort((a, b) => {
                    const scoreA = hasCourseProfessorScore(a) ? Number(a.score) : -1;
                    const scoreB = hasCourseProfessorScore(b) ? Number(b.score) : -1;
                    return scoreB - scoreA || (b.count || 0) - (a.count || 0) || (b.offerings || 0) - (a.offerings || 0) || a.name.localeCompare(b.name);
                });

            const result = {
                courseCode: normalized,
                source: instructorFetch?.source || (instructorRows.length ? "coursys" : "none"),
                fullData: Boolean(instructorFetch?.full),
                rankingScope,
                professorCount: instructorRows.length,
                listedProfessorCount: uniqueProfessors.length,
                resolvedProfessorCount: countResolvedRmpProfiles(uniqueProfessors),
                sortScore: calculateCourseRankingSortScore(uniqueProfessors),
                instructorHistory: instructorRows,
                unassignedHistory: instructorRows.filter((entry) => entry.historyOnly),
                professors: uniqueProfessors
            };
            const persistedResult = result.fullData ? await persistCourseRankingCache(cacheKey, result, startedAt) : result;
            appendActionLog("courseRanking.loaded", {
                course: getDisplayCourseCode(normalized),
                scope: rankingScope,
                source: persistedResult.source,
                fullData: persistedResult.fullData,
                historicalInstructors: instructorRows.length,
                resolvedProfiles: countResolvedRmpProfiles(persistedResult.professors || uniqueProfessors),
                professors: Array.isArray(persistedResult.professors) ? persistedResult.professors.length : uniqueProfessors.length,
                sortScore: calculateCourseRankingSortScore(persistedResult.professors || uniqueProfessors)
            });
            return persistedResult;
        })();

        setMemoryCache(promiseKey, promise);
        releaseMemoryRequest(promiseKey, promise);
        return promise;
    }

    function shouldShowCourseSpecificWarning(overallData, courseData) {
        if (!overallData || !courseData || courseData.scope !== "course") return false;
        const courseCount = Number(courseData.count) || 0;
        if (courseCount < 2) return false;

        const overallScore = scoreFromData(overallData);
        const courseScore = scoreFromData(courseData);
        const overallRating = numberOrNull(overallData.rating);
        const courseRating = numberOrNull(courseData.rating);

        const overallGood = (overallScore !== null && overallScore >= 70) || (overallRating !== null && overallRating >= 4.0 && Number(overallData.count || 0) >= 5);
        const courseWeak = (courseScore !== null && courseScore <= 58) || (courseRating !== null && courseRating <= 3.1);
        const clearDrop = overallScore !== null && courseScore !== null && overallScore - courseScore >= 15;
        const ratingDrop = overallRating !== null && courseRating !== null && overallRating - courseRating >= 0.8;

        return overallGood && courseWeak && (clearDrop || ratingDrop);
    }

    async function maybeAttachCourseSpecificWarning(wrapper, rawName, courseCode, options = {}) {
        const settings = loadSettings();
        if (!settings.courseWarningEnabled || !normalizeCourseCode(courseCode)) return;
        if (wrapper.dataset.sfuCourseWarningChecked === "true") return;
        wrapper.dataset.sfuCourseWarningChecked = "true";

        try {
            const overallData = await getProfessorDisplayData(rawName, courseCode, "overall", { priority: -5 });
            const overallScore = scoreFromData(overallData);
            const overallRating = numberOrNull(overallData?.rating);
            const overallCount = Number(overallData?.count || 0);
            const couldNeedWarning = (overallScore !== null && overallScore >= 70)
                || (overallRating !== null && overallRating >= 4.0 && overallCount >= 5);
            if (!couldNeedWarning) return;

            const courseData = await getProfessorDisplayData(rawName, courseCode, "course", {
                priority: -5,
                courseMode: "warning",
                maxPages: 2,
                minMatches: 2,
                minPages: 1
            });
            if (!shouldShowCourseSpecificWarning(overallData, courseData)) return;

            const courseScore = scoreFromData(courseData);
            const displayCourse = getDisplayCourseCode(courseCode);
            const professor = courseData.professor || overallData.professor || {};
            const url = professor.profileUrl || getSearchUrl(rawName);
            const warning = document.createElement("a");
            warning.className = `sfu-rmp-course-warning-pill${options.compact ? " compact" : ""}`;
            lockHelperPillPaint(warning);
            warning.href = url;
            warning.target = "_blank";
            warning.rel = "noopener noreferrer";
            warning.textContent = "⚠︎";
            warning.title = [
                `Course-specific warning for ${displayCourse}`,
                `This professor looks strong overall, but weaker in recent RMP reviews tagged with ${displayCourse}.`,
                `Overall: ${overallScore === null ? "?" : `${overallScore}/100`}, ★${formatNumber(overallData.rating)} D${formatNumber(overallData.difficulty)} N${overallData.count || 0}`,
                `${displayCourse}: ${courseScore === null ? "?" : `${courseScore}/100`}, ★${formatNumber(courseData.rating)} D${formatNumber(courseData.difficulty)} N${courseData.count || 0}`
            ].join("\n");
            warning.setAttribute("aria-label", `Course-specific warning for ${professor.professorName || rawName} in ${displayCourse}.`);
            wrapper.appendChild(warning);
        } catch {
            // Keep warnings silent if RMP course-specific data cannot be loaded.
        }
    }

    function ensureCourseHoverCard() {
        if (courseHoverState.card && document.body.contains(courseHoverState.card)) return courseHoverState.card;

        const card = document.createElement("div");
        card.id = "sfu-course-hover-card";
        card.className = "sfu-course-hover-card";
        card.hidden = true;
        card.tabIndex = -1;
        card.setAttribute("role", "dialog");
        card.setAttribute("aria-label", "Course professor ranking");
        card.addEventListener("click", (event) => {
            const closeButton = event.target?.closest?.("[data-sfu-course-card-close]");
            if (closeButton) {
                event.preventDefault();
                event.stopPropagation();
                hideCourseHoverCard();
                return;
            }

            const scopeButton = event.target?.closest?.("[data-sfu-course-card-rank-scope]");
            if (scopeButton) {
                event.preventDefault();
                event.stopPropagation();
                setCourseRankScopeFromCard(scopeButton.dataset.sfuCourseCardRankScope);
                return;
            }

            const historyToggle = event.target?.closest?.("[data-sfu-course-history-toggle]");
            if (historyToggle) {
                event.preventDefault();
                event.stopPropagation();
                const wrapper = historyToggle.closest(".sfu-course-hover-history-card");
                const panel = wrapper?.querySelector?.(".sfu-course-hover-history-panel");
                if (!wrapper || !panel) return;
                const nextExpanded = wrapper.dataset.expanded !== "true";
                wrapper.dataset.expanded = nextExpanded ? "true" : "false";
                panel.hidden = !nextExpanded;
                if (nextExpanded) panel.querySelector(".sfu-course-hover-history-list").scrollTop = 0;
                historyToggle.textContent = nextExpanded ? "Hide list" : "Show list";
                historyToggle.setAttribute("aria-expanded", nextExpanded ? "true" : "false");
                appendActionLog("courseRanking.historyToggle", {
                    course: courseHoverState.currentCourseCode ? getDisplayCourseCode(courseHoverState.currentCourseCode) : "",
                    expanded: nextExpanded,
                    totalProfessors: wrapper.dataset.totalProfessors || ""
                }, "debug", "courseRanking");
                if (courseHoverState.target && courseHoverState.card) positionCourseHoverCard(courseHoverState.target, courseHoverState.card);
                if (nextExpanded) revealHistoryList(card, panel.querySelector(".sfu-course-hover-history-list"));
                return;
            }

            const historySortButton = event.target?.closest?.("[data-sfu-course-history-sort]");
            if (historySortButton) {
                event.preventDefault();
                event.stopPropagation();
                const panel = historySortButton.closest(".sfu-course-hover-history-panel");
                const mode = historySortButton.dataset.sfuCourseHistorySort || "rating";
                applyCourseHoverHistorySort(panel, mode);
                appendActionLog("courseRanking.historySort", {
                    course: courseHoverState.currentCourseCode ? getDisplayCourseCode(courseHoverState.currentCourseCode) : "",
                    mode,
                    totalProfessors: panel?.querySelectorAll?.(".sfu-course-hover-prof-row")?.length || 0
                }, "debug", "courseRanking");
                if (courseHoverState.target && courseHoverState.card) positionCourseHoverCard(courseHoverState.target, courseHoverState.card);
                return;
            }
            event.stopPropagation();
        });
        document.body.appendChild(card);
        courseHoverState.card = card;
        installCourseCardLayoutHandlers();
        applyTheme();
        return card;
    }

    function getCourseCardSideLayout(viewportWidth, viewportHeight, bounds, canReserve = true) {
        const margin=12,gap=16,minWidth=360;
        if(!bounds||bounds.width<=0||viewportHeight<420)return null;
        const right=viewportWidth-bounds.right-margin-gap,left=bounds.left-margin-gap;
        if(right>=minWidth){const width=Math.min(480,Math.floor(right));return {side:'right',width,left:viewportWidth-margin-width,reserve:false};}
        if(left>=minWidth){const width=Math.min(480,Math.floor(left));return {side:'left',width,left:margin,reserve:false};}
        const width=Math.min(480,Math.max(minWidth,Math.round(viewportWidth*.26)));
        if(canReserve&&viewportWidth>=1500&&viewportWidth-width-margin*3>=980)return {side:'right',width,left:viewportWidth-margin-width,reserve:true,naturalWidth:bounds.width,reservedWidth:width+margin*3};
        return null;
    }

    function clearCourseCardSideReservation() {
        const root=document.documentElement;
        root.classList.remove('sfu-course-side-reserved','sfu-course-side-visible');
        root.style.removeProperty('--sfu-course-side-reserve');
        root.style.removeProperty('--sfu-course-main-natural-width');
    }

    function installCourseCardLayoutHandlers() {
        if(courseHoverState.layoutHandlersInstalled)return;
        courseHoverState.layoutHandlersInstalled=true;
        const schedule=()=>{
            if(courseHoverState.layoutFrame||!courseHoverState.card||courseHoverState.card.hidden)return;
            courseHoverState.layoutFrame=window.requestAnimationFrame(()=>{
                courseHoverState.layoutFrame=0;
                const {target,card}=courseHoverState;
                if(target&&card?.isConnected&&!card.hidden)positionCourseHoverCard(target,card);
            });
        };
        window.addEventListener('resize',schedule,{passive:true});
        window.visualViewport?.addEventListener('resize',schedule,{passive:true});
    }

    function handleCourseHoverOutsideClick(event) {
        const card=courseHoverState.card;
        if(!card||card.hidden||card.dataset.sfuCoursePresentation==='side')return;
        if(event.target?.closest?.('#sfu-course-hover-card, .sfu-course-r-pill'))return;
        hideCourseHoverCard();
    }

    function sizeHistoryLists(card) {
        for (const list of card.querySelectorAll(".sfu-course-hover-history-panel:not([hidden]) .sfu-course-hover-history-list, .sfu-course-full-history:not([hidden]) .sfu-course-full-history-list")) {
            if (!list.clientWidth) continue;
            const rows = list.querySelectorAll(":scope > :not([hidden])");
            const fifth = rows[4];
            list.style.maxHeight = rows.length > 5 ? `${fifth.offsetTop + fifth.offsetHeight}px` : "";
        }
    }

    function revealHistoryList(card, list) {
        const bounds = list.getBoundingClientRect();
        const viewport = card.getBoundingClientRect();
        const overflow = bounds.bottom - viewport.bottom + 12;
        if (overflow > 0) card.scrollTop += Math.min(overflow, Math.max(0, bounds.top - viewport.top - 72));
    }

    function positionCourseHoverCard(target, card) {
        if (!target || !card) return;
        if (inCoursePanel) {
            card.dataset.sfuCoursePresentation = "side";
            card.setAttribute("role", "main");
            card.hidden = false;
            sizeHistoryLists(card);
            return;
        }
        // Measure the native layout first; restore only our own reservation rules.
        clearCourseCardSideReservation();
        const margin = 12;
        const scrollLeft = window.scrollX || document.documentElement.scrollLeft || 0;
        const scrollTop = window.scrollY || document.documentElement.scrollTop || 0;
        const viewportWidth = Math.max(280, document.documentElement.clientWidth || window.innerWidth || 360);
        const viewportHeight = Math.max(280, window.innerHeight || document.documentElement.clientHeight || 480);
        const maxHeight = Math.max(220, viewportHeight - margin * 2);
        const main=document.querySelector('#container') || document.querySelector('main, #page-content');
        const layout=getCourseCardSideLayout(viewportWidth,viewportHeight,main?.getBoundingClientRect(),main?.id==='container');
        if(layout){
            document.documentElement.classList.add('sfu-course-side-visible');
            if(layout.reserve){
                document.documentElement.style.setProperty('--sfu-course-side-reserve',`${layout.reservedWidth}px`);
                document.documentElement.style.setProperty('--sfu-course-main-natural-width',`${layout.naturalWidth}px`);
                document.documentElement.classList.add('sfu-course-side-reserved');
            }
            card.dataset.sfuCoursePresentation='side';card.dataset.sfuCourseSide=layout.side;
            card.setAttribute('role','complementary');card.setAttribute('aria-label','Course insights side panel');
            card.style.position='fixed';card.style.width=`${layout.width}px`;card.style.left=`${layout.left}px`;
            card.style.top=`${margin}px`;card.style.maxHeight=`${maxHeight}px`;card.style.visibility='visible';card.hidden=false;
            sizeHistoryLists(card);
            return;
        }
        if(!target.isConnected){hideCourseHoverCard();return;}
        const rect=target.getBoundingClientRect();
        card.dataset.sfuCoursePresentation='popup';delete card.dataset.sfuCourseSide;
        card.setAttribute('role','dialog');card.setAttribute('aria-label','Course professor ranking');
        card.style.position='absolute';card.style.removeProperty('width');

        card.style.visibility = "hidden";
        card.style.left = `${margin + scrollLeft}px`;
        card.style.top = `${margin + scrollTop}px`;
        card.style.maxHeight = `${maxHeight}px`;
        card.hidden = false;
        sizeHistoryLists(card);

        const width = Math.min(card.offsetWidth || 360, viewportWidth - margin * 2);
        const height = Math.min(card.offsetHeight || card.scrollHeight || 280, maxHeight);
        let viewportLeft = rect.left;
        let viewportTop = rect.bottom + 8;

        if (viewportLeft + width + margin > viewportWidth) viewportLeft = viewportWidth - width - margin;
        if (viewportLeft < margin) viewportLeft = margin;
        if (viewportTop + height + margin > viewportHeight) viewportTop = rect.top - height - 8;
        if (viewportTop < margin) viewportTop = margin;

        // The R course menu is anchored to the page location where it was opened.
        // Use document coordinates so it scrolls away with the course row instead of
        // floating over unrelated SFU content.
        card.style.left = `${Math.round(viewportLeft + scrollLeft)}px`;
        card.style.top = `${Math.round(viewportTop + scrollTop)}px`;
        card.style.visibility = "visible";
    }

    function hideCourseHoverCard() {
        clearCourseCardSideReservation();
        if(courseHoverState.layoutFrame){window.cancelAnimationFrame(courseHoverState.layoutFrame);courseHoverState.layoutFrame=0;}
        if (courseHoverState.openTimer) {
            window.clearTimeout(courseHoverState.openTimer);
            courseHoverState.openTimer = null;
        }
        if (courseHoverState.closeTimer) {
            window.clearTimeout(courseHoverState.closeTimer);
            courseHoverState.closeTimer = null;
        }
        courseHoverState.requestId += 1;
        if (courseHoverState.card) courseHoverState.card.hidden = true;
        courseHoverState.target = null;
        courseHoverState.currentCourseCode = null;
        courseHoverState.currentTerm = null;
        courseHoverState.currentCampus = "";
        courseHoverState.currentInstructorNames = [];
        courseHoverState.ranking = null;
    }

    function scheduleHideCourseHoverCard() {
        if(courseHoverState.card?.dataset.sfuCoursePresentation==='side')return;
        if (courseHoverState.closeTimer) window.clearTimeout(courseHoverState.closeTimer);
        courseHoverState.closeTimer = window.setTimeout(hideCourseHoverCard, 180);
    }

    function skeletonShapes(count = 1, className = "") {
        return `<i class="sfu-rmp-skeleton-shape ${className}" aria-hidden="true"></i>`.repeat(count);
    }

    function professorSkeleton(name = "", showTags = false) {
        return `
            <div class="sfu-course-hover-prof-row" aria-hidden="true">
                ${skeletonShapes(1, "sfu-course-hover-score")}
                <div class="sfu-course-hover-prof-info">
                    ${name ? `<span class="sfu-course-hover-prof-name">${escapeHtml(name)}</span>` : skeletonShapes(1, "sfu-rmp-skeleton-name")}
                    ${skeletonShapes(1, "sfu-rmp-skeleton-metrics")}
                    ${skeletonShapes(1, "sfu-rmp-skeleton-source")}
                    ${showTags ? `<span class="sfu-rmp-top-tags">${skeletonShapes(3)}</span>` : ""}
                </div>
            </div>`;
    }

    function coursePrerequisiteSectionPlaceholder() {
        return `<div data-course-card-section="prerequisites">
            <div class="sfu-prerequisite-summary" data-sfu-prerequisite-summary>
                <div class="sfu-rmp-skeleton-lines sfu-skeleton-deferred" role="status" aria-label="Checking prerequisites"><span class="sfu-prerequisite-stage"></span>${skeletonShapes(3)}</div>
            </div>
        </div>`;
    }

    function courseHoverTitle(courseCode) {
        const term = courseHoverState.currentTerm;
        return `<div class="sfu-course-hover-title">
            <span>${escapeHtml(getDisplayCourseCode(courseCode))}</span>${term ? `
            <span class="sfu-course-hover-term">${escapeHtml(term.label)}</span>` : ""}
        </div>`;
    }

    function renderCourseHoverLoading(card, courseCode) {
        card.toggleAttribute("data-show-ai-summary", loadSettings().courseAiSummaryEnabled);
        const instructorCacheKey = `coursys-course-instructors-v21-unassigned-history:${normalizeCourseCode(courseCode)}`;
        const cachedInstructors = cacheGet(instructorCacheKey)?.instructors;
        const quickInstructors = Array.isArray(cachedInstructors) && cachedInstructors.length
            ? cachedInstructors
            : collectVisibleCourseOfferings(courseCode);
        const assigned = courseHoverState.currentInstructorNames;
        const quickNames = unique((quickInstructors || []).map((item) => item.displayName || item.name).filter(Boolean))
            .filter((name) => !isCurrentCourseRankingInstructor({ name })).slice(0, 10);
        const current = assigned.length ? `<div class="sfu-course-hover-section current-section">
            <div class="sfu-course-hover-section-title current">Current section ${assigned.length > 1 ? "instructors" : "instructor"}</div>
            ${assigned.map((name) => professorSkeleton(name, true)).join("")}
        </div>` : "";
        card.innerHTML = `
            <div class="sfu-course-hover-header">
                <div class="sfu-course-hover-heading">
                    <div class="sfu-course-hover-kicker">Course ranking</div>
                    ${courseHoverTitle(courseCode)}
                </div>
                <button type="button" class="sfu-course-hover-close" data-sfu-course-card-close aria-label="Close course ranking">×</button>
            </div>
            <div class="sfu-course-card-body">
                ${coursePrerequisiteSectionPlaceholder()}
                <div class="sfu-rmp-ranking-skeleton" data-sfu-rmp-placeholder="true" role="group" aria-label="Loading professor history and ratings">
                    <span class="sfu-ranking-stage"></span>
                    <div class="sfu-loading-grid">
                        <div data-loading-section="current">${current || skeletonShapes(2)}</div>
                        <div data-loading-section="rankScope" class="sfu-rmp-skeleton-toolbar">${skeletonShapes(3)}</div>
                        <div data-loading-section="rankings" class="sfu-course-hover-sections"></div>
                        ${["offerings", "capacity", "teachingScores", "coursediggers", "teachers"].map(id => `
                            <div class="sfu-loading-panel" data-loading-section="${id}">
                                <strong>${COURSE_CARD_SECTIONS[id]}</strong>${skeletonShapes(3)}
                            </div>`).join("")}
                    </div>
                </div>
            </div>
        `;
        updateCoursePrerequisiteSummary(card, normalizeCourseCode(courseCode));
        const loading = card.querySelector(".sfu-rmp-ranking-skeleton");
        // The current timetable is a partial sample of teaching history.
        if (!cachedInstructors?.length) quickNames.push(...Array(10 - quickNames.length).fill(""));
        updateRankingPreview(loading, quickNames);
        return loading;
    }

    function updateRankingPreview(loading, names) {
        const grid = loading.querySelector('[data-loading-section="rankings"]');
        if (!grid) return;
        const limit = Number(loading.dataset.limit) || DEFAULT_RANKING_COUNT;
        const { best, worst } = getNonOverlappingCourseRankingSlices(names.map(name => ({ name })), limit);
        grid.innerHTML = [best, worst].filter(group => group.length).map(group => `
            <div class="sfu-course-hover-section">
                ${skeletonShapes(1, "sfu-rmp-skeleton-heading")}
                ${group.map(({ name }) => professorSkeleton(name)).join("")}
            </div>`).join("");
    }

    function rankingStage(loading) {
        const stage = loading.querySelector(".sfu-ranking-stage");
        globalThis.sfuThinkingState?.(stage, "Loading professor rankings…");
        return (label, rows) => {
            if (!loading.isConnected) return;
            globalThis.sfuThinkingState?.(stage, label);
            if (rows) updateRankingPreview(loading, unique(rows.map(row => row.displayName || row.name).filter(Boolean)));
        };
    }

    function numberSortValue(value, fallback = 0) {
        const numeric = Number(value);
        return Number.isFinite(numeric) ? numeric : fallback;
    }

    function courseHoverHistorySortValue(item, mode) {
        if (!item) return -1;
        if (mode === "taught") return numberSortValue(item.offerings, 0);
        if (mode === "reviews") return numberSortValue(item.count, 0);

        // The R-menu "Rating" sort must follow the SFU Helper professor score
        // shown in the UI (0–100), not the raw RMP star rating (0–5). The score
        // combines rating, difficulty, and review confidence, so it gives the
        // same order users see in the score pill and top/bottom sections.
        return hasCourseProfessorScore(item) ? Number(item.score) : -1;
    }

    function getSortedCourseHoverHistoryProfessors(professors, mode = "rating") {
        const list = Array.isArray(professors) ? professors.slice() : [];
        const safeMode = ["rating", "taught", "reviews"].includes(mode) ? mode : "rating";
        return list.sort((a, b) => {
            const primary = courseHoverHistorySortValue(b, safeMode) - courseHoverHistorySortValue(a, safeMode);
            if (primary) return primary;
            const rating = courseHoverHistorySortValue(b, "rating") - courseHoverHistorySortValue(a, "rating");
            if (rating) return rating;
            const reviews = courseHoverHistorySortValue(b, "reviews") - courseHoverHistorySortValue(a, "reviews");
            if (reviews) return reviews;
            const taught = courseHoverHistorySortValue(b, "taught") - courseHoverHistorySortValue(a, "taught");
            if (taught) return taught;
            return String(a?.name || "").localeCompare(String(b?.name || ""));
        });
    }

    function setCourseHoverHistoryRowData(row, item) {
        if (!row || !item) return row;
        row.dataset.sfuHistoryRating = String(courseHoverHistorySortValue(item, "rating"));
        row.dataset.sfuHistoryTaught = String(courseHoverHistorySortValue(item, "taught"));
        row.dataset.sfuHistoryReviews = String(courseHoverHistorySortValue(item, "reviews"));
        row.dataset.sfuHistoryName = String(item.name || item.rawName || "").toLowerCase();
        return row;
    }

    function applyCourseHoverHistorySort(panel, mode = "rating") {
        if (!panel) return;
        const safeMode = ["rating", "taught", "reviews"].includes(mode) ? mode : "rating";
        panel.dataset.sortMode = safeMode;
        panel.querySelectorAll("[data-sfu-course-history-sort]").forEach((button) => {
            const active = button.dataset.sfuCourseHistorySort === safeMode;
            button.classList.toggle("active", active);
            button.setAttribute("aria-pressed", active ? "true" : "false");
        });

        const list = panel.querySelector(".sfu-course-hover-history-list");
        if (!list) return;
        const key = safeMode === "taught" ? "sfuHistoryTaught" : safeMode === "reviews" ? "sfuHistoryReviews" : "sfuHistoryRating";
        const rows = Array.from(list.querySelectorAll(".sfu-course-hover-prof-row"));
        rows.sort((a, b) => {
            const primary = numberSortValue(b.dataset[key], -1) - numberSortValue(a.dataset[key], -1);
            if (primary) return primary;
            const rating = numberSortValue(b.dataset.sfuHistoryRating, -1) - numberSortValue(a.dataset.sfuHistoryRating, -1);
            if (rating) return rating;
            const reviews = numberSortValue(b.dataset.sfuHistoryReviews, 0) - numberSortValue(a.dataset.sfuHistoryReviews, 0);
            if (reviews) return reviews;
            const taught = numberSortValue(b.dataset.sfuHistoryTaught, 0) - numberSortValue(a.dataset.sfuHistoryTaught, 0);
            if (taught) return taught;
            return String(a.dataset.sfuHistoryName || "").localeCompare(String(b.dataset.sfuHistoryName || ""));
        });
        rows.forEach((row, index) => {
            const badge = row.querySelector(".sfu-course-hover-rank-badge");
            if (badge) badge.textContent = `#${index + 1}`;
            list.appendChild(row);
        });
        list.scrollTop = 0;
    }

    function addCourseRankingInstructorNames(targetSet, values) {
        (Array.isArray(values) ? values : [values]).forEach((value) => {
            const name = cleanText(value || "");
            if (!name) return;
            splitInstructorCellText(name).forEach((part) => {
                const cleaned = cleanText(part || "");
                if (cleaned) targetSet.add(cleaned);
            });
        });
    }

    function getCourseRankingCurrentInstructorNames(target, courseCode) {
        const names = new Set();
        const normalized = normalizeCourseCode(courseCode);
        if (!target || !normalized) return [];

        const addWrappers = (container) => {
            if (!container?.querySelectorAll) return;
            container.querySelectorAll(".sfu-rmp-prof-wrapper").forEach((wrapper) => {
                const ownCourse = normalizeCourseCode(wrapper.dataset?.sfuRmpCourseCode || normalized);
                if (ownCourse && ownCourse !== normalized) return;
                addCourseRankingInstructorNames(names, wrapper.dataset?.sfuRmpRawName || wrapper.querySelector?.(".sfu-rmp-name")?.textContent || "");
            });
        };

        const row = target.closest?.("tr");
        if (row) {
            addWrappers(row);

            if (location.hostname === "coursys.sfu.ca") {
                const instructorIndex = getInstructorColumnIndex();
                const cells = Array.from(row.querySelectorAll("td"));
                const cell = instructorIndex >= 0 ? cells[instructorIndex] : null;
                addCourseRankingInstructorNames(names, cell?.dataset?.sfuRmpOriginalText || getInstructorTextFromCell(cell) || "");
            } else if (/^(sims\.erp\.sfu\.ca|go\.sfu\.ca)$/i.test(location.hostname)) {
                const instructorTarget = getPeopleSoftInstructorTargetFromRow(row);
                addCourseRankingInstructorNames(names, instructorTarget?.dataset?.sfuRmpOriginalText || instructorTarget?.textContent || "");
            }
        }

        const myScheduleBox = target.closest?.(".course_box");
        if (myScheduleBox) {
            addWrappers(myScheduleBox);
            getMyScheduleInstructorTargets(myScheduleBox).forEach((instructorTarget) => {
                addCourseRankingInstructorNames(names, instructorTarget.dataset?.sfuRmpOriginalText ?? getInstructorTextFromCell(instructorTarget));
            });
        }

        const calendarCourse = target.closest?.(".course");
        if (calendarCourse) addWrappers(calendarCourse);

        const outlineRoot = target.closest?.("#course-outline-details") || document.querySelector("#course-outline-details");
        if (outlineRoot && isCourseOutlinePage()) addWrappers(outlineRoot);

        // On a single-course page the R button can live in the page heading rather than the
        // section row. In that case reuse only professor wrappers for the same visible course.
        if (!names.size && !row && !myScheduleBox && isSpecificCourseHighlightContext(normalized)) {
            document.querySelectorAll(".sfu-rmp-prof-wrapper").forEach((wrapper) => {
                if (normalizeCourseCode(wrapper.dataset?.sfuRmpCourseCode || "") !== normalized) return;
                addCourseRankingInstructorNames(names, wrapper.dataset?.sfuRmpRawName || wrapper.querySelector?.(".sfu-rmp-name")?.textContent || "");
            });
        }

        return unique(Array.from(names));
    }

    function isCurrentCourseRankingInstructor(item) {
        const currentNames = Array.isArray(courseHoverState.currentInstructorNames) ? courseHoverState.currentInstructorNames : [];
        return currentNames.some((name) => rankedProfessorMatchesName(name, item));
    }

    function getCourseRankingSectionContext(target) {
        if (inCoursePanel && panelSelection) return panelSelection;
        const insights = window.SFUCourseInsights;
        const row = target?.closest?.("tr");
        let term = null;
        let campus = "";
        if (row && location.hostname === "coursys.sfu.ca") {
            const cells = Array.from(row.querySelectorAll("td"));
            term = insights?.parseTerm(cells[getColumnIndexByHeaderText(["semester", "term"])]?.textContent || "");
            campus = cells[getColumnIndexByHeaderText(["campus", "location"])]?.textContent || "";
        }
        const box = target?.closest?.(".course_box");
        if (box) {
            const label = document.querySelector(".active-term-label") || document.querySelector(".term_label");
            term = insights?.parseTerm(label?.textContent || "");
            const selector = '[title^="Campus" i], [title^="Location" i]';
            const readCampuses = root => unique(Array.from(root?.querySelectorAll(selector) || [], node => {
                const title = node.getAttribute("title").replace(/^(?:campus|location)\b\s*:?\s*/i, "");
                return insights?.normalizeCampus(title || node.textContent);
            }).filter(Boolean));
            const local = readCampuses(target.closest("tr, .selection_row"));
            const candidates = local.length ? local : readCampuses(box);
            campus = candidates.length === 1 ? candidates[0] : "";
        }
        return { term: term?.season ? term : null, campus: insights?.normalizeCampus(campus) || "" };
    }

    function predictSectionInstructors(history, context) {
        const instructors = (history || []).map(item => ({
            ...item, name: item.displayName || canonicalizeInstructorName(item.name) || item.name
        }));
        return window.SFUCourseInsights?.predictInstructors(instructors, context.term?.label, context.campus);
    }

    function instructorForecastEvidence(forecast, fullData) {
        return fullData && forecast.evidence !== "Limited" ? "Historical estimate" : "Limited history";
    }

    function instructorForecastHistory(candidate, forecast) {
        const season = forecast.target.label.split(" ")[0];
        const evidence = candidate.sameSeason
            ? `${candidate.sameSeason} of ${forecast.sameSeasonTermCount} recorded ${season} terms`
            : `${candidate.offerings} past section${candidate.offerings === 1 ? "" : "s"}`;
        return `${evidence} · Last taught ${candidate.latestTerm}`;
    }

    function renderCourseInstructorForecast(card, courseCode, ranking) {
        const context = getCourseRankingSectionContext(courseHoverState.target);
        const history = ranking?.instructorHistory;
        const forecast = predictSectionInstructors(history ?? ranking?.professors, context);
        if (!forecast) return;
        const panel = document.createElement("section");
        panel.className = "sfu-course-instructor-forecast";
        panel.setAttribute("aria-label", "Estimated instructors for the selected section");
        panel.innerHTML = `
            <div class="sfu-course-forecast-heading"><strong>Who might teach this section?</strong><span>${instructorForecastEvidence(forecast, Boolean(history && (ranking?.instructorHistoryFull ?? ranking?.fullData)))}</span></div>
            <p class="sfu-course-forecast-context">${escapeHtml(forecast.target.label)}${forecast.campus ? ` · ${escapeHtml(forecast.campus)}` : ""} · Instructor not assigned</p>
        `;
        if (!forecast.candidates.length) {
            const empty = document.createElement("p");
            empty.className = "sfu-course-forecast-note";
            empty.textContent = "Not enough dated instructor history to make an estimate yet.";
            panel.appendChild(empty);
        } else {
            const list = document.createElement("ol");
            list.className = "sfu-course-forecast-list";
            forecast.candidates.slice(0, 3).forEach((item) => {
                const li = document.createElement("li");
                li.innerHTML = `<div><strong>${escapeHtml(item.name)}</strong><span>${escapeHtml(instructorForecastHistory(item, forecast))}</span></div>`;
                list.appendChild(li);
            });
            panel.appendChild(list);
        }
        card.replaceChildren(panel);
        if (!history) {
            loadInlineInstructorHistory(courseCode).then(result => {
                if (!panel.isConnected || (!result?.full && !result?.instructors?.length)) return;
                if (courseHoverState.ranking === ranking && ranking) {
                    ranking.instructorHistory = result.instructors;
                    ranking.instructorHistoryFull = Boolean(result.full);
                }
                renderCourseInstructorForecast(card, courseCode, {
                    instructorHistory: result.instructors, fullData: result.full
                });
                if (courseHoverState.target && !courseHoverState.card.hidden) {
                    positionCourseHoverCard(courseHoverState.target, courseHoverState.card);
                }
            }).catch(() => {});
        }
    }

    function runInlineInstructorHistoryQueue() {
        // Limit automatic full-course scans independently of how many empty
        // instructor cells are currently visible. Sections share one request.
        while (inlineInstructorHistoryActive < 2 && inlineInstructorHistoryQueue.length) {
            const job = inlineInstructorHistoryQueue.shift();
            inlineInstructorHistoryActive++;
            fetchCoursysInstructorRows(job.courseCode, { fullTimeoutMs: 12000, highPriority: false, reliableScan: false })
                .then(job.resolve, job.reject)
                .finally(() => {
                    inlineInstructorHistoryActive--;
                    inlineInstructorHistoryPromises.delete(job.courseCode);
                    runInlineInstructorHistoryQueue();
                });
        }
    }

    function loadInlineInstructorHistory(courseCode) {
        if (inlineInstructorHistoryPromises.has(courseCode)) return inlineInstructorHistoryPromises.get(courseCode);
        const promise = new Promise((resolve, reject) => inlineInstructorHistoryQueue.push({ courseCode, resolve, reject }));
        inlineInstructorHistoryPromises.set(courseCode, promise);
        runInlineInstructorHistoryQueue();
        return promise;
    }

    function prepareInlineInstructorTarget(target) {
        const nativeText = getInstructorTextFromCell(target);
        // A site redraw can replace a prediction with a real assignment in the
        // same element. Promote that new native name and invalidate pending work.
        if (inlineInstructorForecastStates.has(target) && splitInstructorCellText(nativeText).length) {
            inlineInstructorForecastStates.delete(target);
            target.querySelectorAll(".sfu-instructor-prediction").forEach((node) => node.remove());
            target.dataset.sfuRmpOriginalText = nativeText;
            target.dataset.sfuRmpProcessed = "false";
        } else if (!target.hasAttribute("data-sfu-rmp-original-text")) {
            target.dataset.sfuRmpOriginalText = nativeText;
        }
        return target.dataset.sfuRmpOriginalText;
    }

    function clearInlineInstructorForecast(target) {
        inlineInstructorForecastStates.delete(target);
        if (!target.querySelector(".sfu-instructor-prediction")) return;
        const nativeText = getInstructorTextFromCell(target);
        target.querySelectorAll(".sfu-instructor-prediction").forEach((node) => node.remove());
        if (!nativeText) target.textContent = target.dataset.sfuRmpOriginalText ?? "";
    }

    function scheduleInlineInstructorForecast(target, courseCode) {
        const insights = window.SFUCourseInsights;
        const normalized = normalizeCourseCode(courseCode);
        const context = getCourseRankingSectionContext(target);
        const now = insights?.currentAcademicTerm();
        if (!normalized || !context.term || !now || context.term.sortValue <= now.sortValue) {
            clearInlineInstructorForecast(target);
            return false;
        }
        if (splitInstructorCellText(getInstructorTextFromCell(target)).length) return false;
        const requestKey = `${normalized}|${context.term.id}|${context.campus}`;
        const previous = inlineInstructorForecastStates.get(target);
        if (previous?.key === requestKey && Date.now() - previous.startedAt < 5 * 60 * 1000) return true;
        if (previous?.key !== requestKey) clearInlineInstructorForecast(target);
        const state = { key: requestKey, startedAt: Date.now() };
        inlineInstructorForecastStates.set(target, state);
        runRmpTaskWhenNearViewport(target, async () => {
            try {
                const settings = loadSettings();
                if (!target.isConnected || !settings.helperEnabled || !settings.courseHoverEnabled || !isRmpEnabledForCurrentPage()) return;
                const placeholder = document.createElement("span");
                placeholder.className = "sfu-instructor-prediction sfu-rmp-prediction-placeholder";
                placeholder.dataset.sfuRmpPlaceholder = "true";
                placeholder.innerHTML = skeletonShapes(2);
                placeholder.setAttribute("aria-label", "Estimating instructor");
                target.appendChild(placeholder);
                const result = await withRmpSkeleton(placeholder, loadInlineInstructorHistory(normalized))
                    .finally(() => placeholder.remove());
                const freshContext = getCourseRankingSectionContext(target);
                const freshCourse = target.closest(".course_box")
                    ? getCourseCodeFromMyScheduleBox(target.closest(".course_box"))
                    : getCourseCodeFromRow(target.closest("tr"));
                const currentSettings = loadSettings();
                if (!target.isConnected || inlineInstructorForecastStates.get(target) !== state ||
                    !currentSettings.helperEnabled || !currentSettings.courseHoverEnabled || !isRmpEnabledForCurrentPage() ||
                    normalizeCourseCode(freshCourse) !== normalized || freshContext.term?.id !== context.term.id || freshContext.campus !== context.campus ||
                    splitInstructorCellText(getInstructorTextFromCell(target)).length) return;
                const forecast = predictSectionInstructors(result?.instructors, context);
                const best = forecast?.candidates?.[0];
                if (!best) return;
                const prediction = document.createElement("span");
                prediction.className = "sfu-instructor-prediction";
                prediction.dataset.sfuHelperUi = "true";
                const name = document.createElement("span");
                name.className = "sfu-instructor-prediction-name";
                name.textContent = best.name;
                const evidence = instructorForecastEvidence(forecast, result.full);
                prediction.append(name, document.createTextNode(" · " + evidence));
                prediction.title = `${forecast.target.label} · ${instructorForecastHistory(best, forecast)} · ${evidence}`;
                prediction.setAttribute("aria-label", `${best.name}, ${evidence}; instructor not assigned`);
                target.replaceChildren(prediction);
            } catch {
                // A missing history response leaves the site's original field intact.
                if (inlineInstructorForecastStates.get(target) === state) inlineInstructorForecastStates.delete(target);
            }
        });
        return true;
    }

    function createCourseHoverProfessorRow(item, rank, kind) {
        const row = document.createElement("a");
        const isBest = kind === "Best";
        const isWorst = kind === "Worst";
        const rowKind = isBest ? "best" : isWorst ? "worst" : "neutral";
        const isCurrentInstructor = isCurrentCourseRankingInstructor(item);
        row.className = `sfu-course-hover-prof-row ${rowKind}${isCurrentInstructor && kind !== "Current" ? " current-instructor" : ""}`;
        row.href = item.profileUrl || getSearchUrl(item.rawName || item.name);
        row.target = "_blank";
        row.rel = "noopener noreferrer";

        const score = document.createElement("span");
        score.className = `sfu-course-hover-score ${item.scoreClass || scoreClass(item.score)}`;
        const scoreValue = hasCourseProfessorScore(item) ? String(item.score) : "?";
        score.textContent = scoreValue;
        score.setAttribute("aria-label", scoreValue === "?" ? "Score unavailable" : `Score ${scoreValue} out of 100`);

        const info = document.createElement("span");
        info.className = "sfu-course-hover-prof-info";

        const titleLine = document.createElement("span");
        titleLine.className = "sfu-course-hover-prof-title-line";

        const name = document.createElement("span");
        name.className = "sfu-course-hover-prof-name";
        name.textContent = item.name;

        const rankBadge = document.createElement("span");
        rankBadge.className = `sfu-course-hover-rank-badge ${rowKind}`;
        rankBadge.textContent = isBest ? `Top ${rank}` : isWorst ? `Bottom ${rank}` : `#${rank}`;

        titleLine.append(name);
        if (rank) titleLine.append(rankBadge);

        const meta = document.createElement("span");
        meta.className = "sfu-course-hover-prof-meta";
        const scopeText = item.fallbackFromCourse ? "overall fallback" : item.dataLabel;
        const teachingText = formatCourseTeachingCount(item.offerings);
        const ratingText = Number.isFinite(Number(item.rating)) && Number(item.rating) > 0
            ? `★${formatNumber(item.rating)} D${formatNumber(item.difficulty)}`
            : "RMP rating unavailable";
        meta.textContent = `${ratingText} · ${formatReviewCountCompact(item.count)}`;
        if (item.offerings != null) meta.textContent += ` · ${formatCourseTeachingCountCompact(item.offerings)}`;

        const source = document.createElement("span");
        source.className = "sfu-course-hover-source-badge";
        source.textContent = scopeText || "RMP data";

        if (kind === "Current") {
            row.classList.add("sfu-current-instructor-card");
            const logo = document.createElement("img");
            logo.src = chrome.runtime.getURL("icons/rmp.png");
            logo.alt = "Rate My Professors";
            logo.width = 18;
            logo.height = 18;
            titleLine.prepend(logo);
            const scoreSummary = document.createElement("span");
            scoreSummary.className = "sfu-current-instructor-score";
            const scoreLabel = document.createElement("span");
            scoreLabel.textContent = "Score";
            scoreLabel.setAttribute("aria-hidden", "true");
            scoreSummary.append(source, scoreLabel, score);
            titleLine.append(scoreSummary);

            const metrics = document.createElement("span");
            metrics.className = "sfu-current-instructor-metrics";
            const metricsByLabel = [
                ["Rating", item.rating > 0 ? formatNumber(item.rating) + "/5" : "—"],
                ["Difficulty", item.difficulty > 0 ? formatNumber(item.difficulty) + "/5" : "—"],
                ["Reviews", item.count ?? "—"],
                ["Times taught", item.offerings ?? "—"]
            ];
            metrics.innerHTML = metricsByLabel.map(([label, value]) => `
                <span class="sfu-current-instructor-metric">
                    <span>${label}</span>
                    <strong>${escapeHtml(String(value))}</strong>
                </span>
            `).join("");

            if (scopeText === "overall") source.textContent = "Overall RMP";
            if (scopeText === "overall fallback") source.textContent = "Overall RMP · fallback";
            info.append(titleLine, metrics);
            appendProfessorTopTags(info, item.topTags);
            row.append(info);
        } else {
            info.append(titleLine, meta, source);
            row.append(score, info);
        }
        const label = kind === "Current" ? "Current instructor" : kind === "Semester" ? "Instructor this semester"
            : isBest ? "Best" : isWorst ? "Worst" : "Ranked";
        const currentLabel = isCurrentInstructor ? "\nCurrent instructor for the opened section." : "";
        row.title = `${label}: ${item.name}
Score: ${scoreValue === "?" ? "unavailable" : `${scoreValue}/100`}
Rating: ★${formatNumber(item.rating)} Difficulty: D${formatNumber(item.difficulty)}
Reviews: ${formatReviewCountCompact(item.count)}
Rank data: ${scopeText}
CourSys history: ${teachingText}${currentLabel}`;
        return row;
    }

    function getCourseHoverCourseDiggersUrl(courseCode) {
        const pretty = prettyCourseCodeForDisplay(courseCode);
        return getKnownCourseDiggersUrl(pretty) || getCourseDiggersFallbackUrl(pretty);
    }

    function renderCourseHoverToolbar(card, rankingScope) {
        const toolbar = document.createElement("div");
        toolbar.className = "sfu-course-hover-toolbar";

        const rankSwitch = document.createElement("div");
        rankSwitch.className = "sfu-course-hover-rank-switch";
        rankSwitch.setAttribute("role", "group");
        rankSwitch.setAttribute("aria-label", "Rank professors by");
        rankSwitch.innerHTML = `
            <span>Rank professors by</span>
            <button type="button" data-sfu-course-card-rank-scope="overall" aria-pressed="${rankingScope === "overall"}" class="${rankingScope === "overall" ? "active" : ""}">Overall</button>
            <button type="button" data-sfu-course-card-rank-scope="course" aria-pressed="${rankingScope === "course"}" class="${rankingScope === "course" ? "active" : ""}">This course</button>
        `;
        toolbar.appendChild(rankSwitch);
        card.appendChild(toolbar);
    }

    function updateRankScopeButtons(card, scope) {
        card.querySelectorAll("[data-sfu-course-card-rank-scope]").forEach(button => {
            const active = button.dataset.sfuCourseCardRankScope === scope;
            button.classList.toggle("active", active);
            button.setAttribute("aria-pressed", String(active));
        });
    }

    if (location.hostname === "myschedule.erp.sfu.ca") {
        document.addEventListener("sfu-semester-difficulty-open", applyTheme);
        window.SFUGetSemesterStats = async (course, instructorNames = []) => {
            const [stats, ranking] = await Promise.all([
                withTimeout(getCourseDiggersStats(course), 15000, null),
                withTimeout(getCachedCourseProfessorRankings(course, "course"), 3000, null)
            ]);
            const reviews = (ranking?.professors || []).filter(p => p.dataScope === "course" &&
                !p.fallbackFromCourse && p.count > 0 && p.difficulty >= 1 && p.difficulty <= 5);
            const selectedReviews = await Promise.all(instructorNames.map(async name => {
                const matches = reviews.filter(review => rankedProfessorMatchesName(name, review));
                if (matches.length === 1) {
                    const {difficulty, count} = matches[0];
                    return {name, difficulty, count, courseSpecific: true};
                }
                const data = await withTimeout(getProfessorDisplayData(name, course, "course", {
                    courseMode: "warning", maxPages: 2, priority: -5
                }), 10000, null);
                if (data?.difficulty >= 1 && data.difficulty <= 5) {
                    return {name, difficulty: data.difficulty, count: data.count, courseSpecific: data.scope === "course"};
                }
                return null;
            }));
            const otherReviews = reviews.filter(review =>
                !instructorNames.some(name => rankedProfessorMatchesName(name, review)));
            const count = otherReviews.reduce((sum, review) => sum + Number(review.count), 0);
            return {
                ...stats,
                credits: getCreditsFromCatalogForSettings(course, loadSettings().takenCourseCreditCatalog),
                instructorReviews: selectedReviews.filter(Boolean),
                courseReviews: count ? {
                    count, difficulty: otherReviews.reduce((sum, p) => sum + p.count * p.difficulty, 0) / count
                } : null
            };
        };
    }

    async function getCourseDiggersStats(courseCode) {
        const normalized = normalizeCourseCode(courseCode);
        const id = getCourseDiggersIndexedId(normalized);
        const insights = window.SFUCourseInsights;
        if (!normalized || !id || !insights?.parseCourseDiggersStats) return null;

        const url = getCourseDiggersShowUrlFromId(id);
        const cacheKey = `coursediggers-stats-v2:${normalized}`;
        const maxAge = 24 * 60 * 60 * 1000;
        const localCached = cacheGet(cacheKey);
        if (localCached?.stats && Date.now() - Number(localCached.fetchedAt || 0) < maxAge) return localCached.stats;
        const startedAt = Date.now();
        const sharedCached = await sharedCacheGet(cacheKey);
        if (sharedCached?.stats && Date.now() - Number(sharedCached.fetchedAt || 0) < maxAge) {
            return sharedCached.stats;
        }

        const [html, gradeData] = await Promise.all([
            requestText(url),
            requestJsonNoMemoryCache(getCourseDiggersDataUrlFromId(id))
        ]);
        const metrics = insights.parseCourseDiggersStats(html);
        const distribution = insights.parseCourseDiggersDistribution(gradeData, normalized);
        if (!metrics && !distribution) return null;
        const stats = { ...metrics, distribution };
        if (!gradeData) return stats;
        const payload = { stats, fetchedAt: Date.now(), url };
        if (startedAt > derivedCacheClearedAt) cacheSet(cacheKey, payload);
        sharedCacheSet(cacheKey, payload, startedAt).catch(() => {});
        return stats;
    }

    const DISTRIBUTION_FORMAT = new Intl.NumberFormat("en-CA", { maximumFractionDigits: 1 });

    function renderDistributionColumns(entries, total, label, unit, showCounts = false) {
        if (!entries.length) return "";
        const maxCount = Math.max(1, ...entries.map(({ count }) => count ?? 0));
        return `
            <ul aria-label="${escapeHtml(label)}" style="--sfu-cd-grade-columns:${entries.length}">
                ${entries.map(({ grade, count }) => {
                    const percent = count === null ? "" : DISTRIBUTION_FORMAT.format(count / total * 100) + "%";
                    const value = count === null ? "—" : DISTRIBUTION_FORMAT.format(count);
                    const tooltip = count === null ? "Not reported" : `${value} ${unit} (${percent})`;
                    return `<li title="${escapeHtml(grade)} · ${escapeHtml(tooltip)}">
                        <span class="sfu-cd-grade-label">${escapeHtml(grade)}</span>
                        <span class="sfu-cd-grade-track" aria-hidden="true"><span style="height:${(count ?? 0) / maxCount * 100}%"></span></span>
                        <span class="sfu-cd-grade-percent">${showCounts ? value : percent}</span>
                    </li>`;
                }).join("")}
            </ul>`;
    }

    function renderCourseDiggersDistribution(distribution) {
        if (!distribution) return "";
        const { grades, total } = distribution;
        return `
            <div class="sfu-cd-distribution">
                <div class="sfu-cd-distribution-head">
                    <strong>Grade distribution</strong>
                    <span>${DISTRIBUTION_FORMAT.format(total)} recorded grades</span>
                </div>
                ${renderDistributionColumns(grades, total, "Grade distribution", "grades")}
            </div>`;
    }

    function courseDiggersHeading(courseCode, exactUrl) {
        const url = exactUrl || getCourseDiggersFallbackUrl(courseCode);
        const label = exactUrl ? "CourseDiggers" : "Search CourseDiggers";
        const title = url
            ? `<a class="sfu-course-hover-cd-link" href="${escapeHtmlAttribute(url)}" target="_blank" rel="noopener noreferrer"
                aria-label="${label} for ${escapeHtmlAttribute(getDisplayCourseCode(courseCode))}">CourseDiggers ↗</a>`
            : "CourseDiggers";
        return `<div class="sfu-course-insight-head">
            <div class="sfu-course-insight-heading">
                <strong class="sfu-cd-title"><img src="${chrome.runtime.getURL("icons/coursediggers.png")}" alt="" width="18" height="18">${title}</strong>
                <span class="sfu-course-insight-source">Student course data</span>
            </div>
        </div>`;
    }

    function updateCourseDiggersStatsSection(card, courseCode, stats) {
        if (!card) return;
        const slot = card.querySelector("[data-sfu-coursediggers-stats]");
        if (!slot) return;

        const exactUrl = getKnownCourseDiggersUrl(courseCode);
        if (!stats) {
            const message = exactUrl
                ? "CourseDiggers did not return usable statistics for this course yet."
                : "No exact CourseDiggers match is available for this course yet.";
            slot.innerHTML = `
                ${courseDiggersHeading(courseCode, exactUrl)}
                <div class="sfu-course-insight-empty">${escapeHtml(message)}</div>
            `;
            return;
        }

        const metrics = [
            [stats.difficulty, "Difficulty", "/5"],
            [stats.workload, "Workload", "/5"],
            [stats.digPercent, "Would take", "%"],
            [stats.averageGrade, "Average grade", "%"],
            [stats.failRate, "Fail rate", "%"]
        ].filter(([value]) => value != null && Number.isFinite(Number(value)));

        slot.innerHTML = `
            ${courseDiggersHeading(courseCode, exactUrl)}
            ${metrics.length ? `<div class="sfu-course-insight-grid">
                ${metrics.map(([value, label, suffix]) => `<div class="sfu-course-insight-card"><strong>${escapeHtml(formatNumber(value))}${suffix}</strong><span>${escapeHtml(label)}</span></div>`).join("")}
            </div>` : ""}
            ${renderCourseDiggersDistribution(stats.distribution)}
        `;
    }

    function renderCourseDiggersStatsSection(card, courseCode, stats = undefined) {
        const slot = document.createElement("section");
        slot.className = "sfu-course-teaching-terms sfu-course-diggers-panel";
        slot.dataset.sfuCoursediggersStats = "true";
        slot.setAttribute("aria-label", `CourseDiggers insights for ${getDisplayCourseCode(courseCode)}`);

        const exactUrl = getKnownCourseDiggersUrl(courseCode);
        if (stats === undefined && exactUrl) {
            slot.innerHTML = `
                ${courseDiggersHeading(courseCode, exactUrl)}
                <div class="sfu-course-insight-grid sfu-skeleton-deferred" role="status" aria-label="Loading CourseDiggers statistics">
                    <span class="sfu-stats-stage" style="grid-column: 1 / -1"></span>
                    ${`<div class="sfu-course-insight-card">${skeletonShapes(2)}</div>`.repeat(5)}
                </div>
            `;
        } else {
            slot.innerHTML = "";
        }

        globalThis.sfuThinkingState?.(slot.querySelector(".sfu-stats-stage"), "Loading CourseDiggers statistics…");
        card.appendChild(slot);
        if (stats !== undefined || !exactUrl) {
            updateCourseDiggersStatsSection(card, courseCode, stats ?? null);
        }
    }

    function courseHistoryCampusToken(campus) {
        const text = cleanText(campus).toLowerCase();
        if (!text) return "unknown";
        if (text.includes("burnaby")) return "burnaby";
        if (text.includes("surrey")) return "surrey";
        if (text.includes("vancouver") || text.includes("harbour")) return "vancouver";
        if (text.includes("online") || text.includes("distance") || text.includes("remote")) return "online";
        return "other";
    }

    function collectCourseCapacity(rows) {
        const insights = window.SFUCourseInsights;
        const sections = new Map();
        for (const row of rows) {
            const [semester, course, , enrollment, , campusValue] = getArrayishValues(row);
            const term = insights.parseTerm(textFromHtmlish(semester));
            if (!term?.season) continue;
            const campus = insights.normalizeCampus(textFromHtmlish(campusValue));
            const section = textFromHtmlish(course);
            const match = textFromHtmlish(enrollment).match(/^\s*[\d,]+\s*\/\s*(\d+(?:,\d{3})*)(?:\s*\(\+\s*(\d+(?:,\d{3})*)\))?\s*$/);
            const capacity = match ? Number(match[1].replaceAll(",", "")) : null;
            const waitlist = Number(match?.[2]?.replaceAll(",", "") || 0);
            const key = JSON.stringify([term.id, campus, section]);
            if (sections.get(key)?.capacity != null) continue;
            sections.set(key, { term, section, campus, waitlist: Number.isSafeInteger(waitlist) ? waitlist : 0, capacity: Number.isSafeInteger(capacity) ? capacity : null });
        }
        return [...sections.values()];
    }

    function summarizeCourseCapacity(sections, campus, currentTerm) {
        const terms = new Map();
        for (const section of sections) {
            if (campus && section.campus !== campus) continue;
            const { term, capacity } = section;
            if (!terms.has(term.id)) terms.set(term.id, {
                ...term, scheduled: term.sortValue > currentTerm.sortValue, total: 0, recorded: 0, sections: []
            });
            const summary = terms.get(term.id);
            summary.sections.push(section);
            if (capacity == null) continue;
            summary.total += capacity;
            summary.recorded += 1;
        }
        return [...terms.values()].sort((a, b) => a.sortValue - b.sortValue);
    }

    // Keep the same enrollment data when professor updates redraw the offerings.
    const capacitySectionsByPanel = new WeakMap();

    function createCourseCapacityPanel(courseCode, initialCampus) {
        const panel = document.createElement("section");
        panel.className = "sfu-course-teaching-terms sfu-course-capacity";
        panel.setAttribute("aria-label", "Seat capacity by semester");
        panel.innerHTML = `
            <div class="sfu-course-capacity-heading">
                <div class="sfu-course-insight-heading"><strong>Seat capacity by semester</strong><span class="sfu-course-insight-source">CourSys</span></div>
                <button type="button" class="sfu-capacity-trigger" hidden></button>
                <div class="sfu-capacity-filters" popover role="group" aria-label="Campuses for seat capacity"></div>
            </div>
            <div class="sfu-course-capacity-body"><div class="sfu-course-hover-empty" role="status">Loading seat capacity…</div></div>`;
        const body = panel.querySelector(".sfu-course-capacity-body");
        const parts = getCourseSubjectAndNumber(courseCode);
        if (!parts) {
            body.textContent = "No recorded seat capacity.";
            return panel;
        }
        const enrollment = fetchCoursysCourseRowsFromUrl(makeCoursysExactAllCourseDataUrl(parts), courseCode, { timeoutMs: 12000 })
            .then(scan => ({
                sections: collectCourseCapacity(scan.rows),
                partial: !scan.trustedFull || scan.rawRows < scan.recordsFiltered
            }));
        capacitySectionsByPanel.set(panel, enrollment);
        enrollment.then(({ sections, partial }) => {
            if (!panel.isConnected) return;
            if (!sections.length) {
                body.firstElementChild.textContent = "No recorded seat capacity.";
                return;
            }
            const filter = panel.querySelector(".sfu-capacity-filters");
            const trigger = panel.querySelector(".sfu-capacity-trigger");
            trigger.popoverTargetElement = filter;
            trigger.hidden = false;
            const campuses = unique([initialCampus, ...sections.map(section => section.campus)].filter(Boolean)).sort();
            const currentTerm = window.SFUCourseInsights.currentAcademicTerm();
            const palette = ["#3988dd", "#239873", "#a76bd3", "#ce892e"];
            const series = ["", ...campuses].map((campus, index) => {
                const label = campus || "All campuses";
                const color = index ? palette[(index - 1) % palette.length] : "#ed4853";
                const control = document.createElement("label");
                const input = document.createElement("input");
                input.type = "checkbox";
                input.checked = campus === (initialCampus || "");
                control.style.setProperty("--series-color", color);
                control.append(label, input);
                filter.append(control);
                const terms = summarizeCourseCapacity(sections, campus, currentTerm);
                return { campus, label, color, input, terms: new Map(terms.map(term => [term.id, term])) };
            });
            const allTerms = [...series[0].terms.values()];
            // Keep one scale across campus filters so seat totals are comparable.
            const maxValue = Math.max(100, Math.ceil(Math.max(...allTerms.map(term => term.total)) / 100) * 100);
            function render() {
                const previous = readSemesterChartState(body);
                const active = series.filter(item => item.input.checked);
                const selection = active.map(item => item.label).join(", ");
                trigger.replaceChildren(...active.map(item => {
                    const name = document.createElement("span");
                    name.className = "sfu-capacity-choice";
                    name.style.setProperty("--series-color", item.color);
                    name.textContent = item.label;
                    return name;
                }));
                if (!active.length) trigger.textContent = "Campuses";
                trigger.setAttribute("aria-label", `Choose campuses: ${selection || "none selected"}`);
                const terms = allTerms.filter(term => active.some(item => item.terms.has(term.id))).map(term => {
                    const entries = active.map(item => {
                        const summary = item.terms.get(term.id);
                        const value = summary?.recorded ? summary.total : null;
                        const valueLabel = value == null ? "Capacity unavailable" : `${value.toLocaleString("en-CA")} seats`;
                        return { summary, value, valueLabel, label: item.label };
                    });
                    return { ...term, points: entries.map(entry => entry.value),
                        valueLabel: entries.map(entry => active.length > 1 ? `${entry.label}: ${entry.valueLabel}` : entry.valueLabel).join(", ") };
                });
                if (!terms.length) {
                    body.textContent = active.length ? "No sections recorded for this campus." : "Select a campus to show seat capacity.";
                    return;
                }
                body.innerHTML = `<div class="sfu-cd-distribution-head"><strong>Total seats</strong><span>Recorded section limits${partial ? " · Partial history" : ""}</span></div>`;
                renderSemesterChart(body, terms, {
                    label: "Seat capacity by CourSys semester",
                    description: "Each line shows recorded seat totals for a selected campus filter.",
                    maxValue,
                    previous,
                    seriesColors: active.map(item => item.color),
                    renderDetail(detail, term) {
                        const colors = new Map(active.map(item => [item.campus, item.color]));
                        const sections = term.sections.filter(section => colors.has("") || colors.has(section.campus));
                        const recorded = sections.filter(section => section.capacity != null);
                        const total = recorded.reduce((sum, section) => sum + section.capacity, 0);
                        const valueLabel = recorded.length ? `${total.toLocaleString("en-CA")} seats` : "Capacity unavailable";
                        renderCourseCapacityDetail(detail, { ...term, sections, recorded: recorded.length, valueLabel }, colors);
                    }
                });
            }
            filter.addEventListener("change", render);
            render();
            const { target, card } = courseHoverState;
            if (!card?.hidden && card?.contains(panel) && !panel.closest("[hidden]")) positionCourseHoverCard(target, card);
        }).catch(() => {
            if (panel.isConnected) body.textContent = "Seat capacity is unavailable.";
        });
        return panel;
    }

    function renderCourseCapacityDetail(detail, term, colors) {
        const count = `${term.sections.length} section${term.sections.length === 1 ? "" : "s"}`;
        const coverage = term.recorded === term.sections.length ? count : `${term.recorded} of ${count} with capacity`;
        detail.insertAdjacentHTML("beforeend", `<div class="sfu-course-capacity-total">${escapeHtml(term.valueLabel)} · ${escapeHtml(coverage)}</div>
            <div role="list" aria-label="Sections in ${escapeHtmlAttribute(term.label)}">
                ${term.sections.map(({ section, campus, capacity }) => `
                    <div class="sfu-course-hover-prof-row sfu-course-capacity-row" role="listitem" style="--series-color: ${colors.get(campus) || colors.get("")}">
                        <span class="sfu-course-hover-score">${capacity == null ? "—" : capacity.toLocaleString("en-CA")}</span>
                        <span class="sfu-course-hover-prof-info">
                            <strong class="sfu-course-hover-prof-name">${escapeHtml(section || "Course section")}</strong>
                            <span class="sfu-course-hover-prof-meta">${escapeHtml(campus || "Campus unavailable")} · ${capacity == null ? "Capacity unavailable" : "Seat capacity"}</span>
                        </span>
                    </div>`).join("")}
            </div>`);
    }

    function appendCourseWaitlist(link, term, sections, partial) {
        if (!link.isConnected) return;
        const total = sections.reduce((sum, section) => section.term.id === term.id ? sum + section.waitlist : sum, 0);
        if (!total) return;
        const badge = document.createElement("span");
        badge.className = "sfu-course-waitlist";
        badge.innerHTML = `<svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
            <circle cx="9" cy="7" r="4"/><path d="M2 21v-2a5 5 0 0 1 5-5h4m6-11a4 4 0 0 1 0 8"/>
            <circle cx="17" cy="17" r="5"/><path d="M17 14.5V17l1.5 1"/>
        </svg>`;
        const label = total.toLocaleString("en-CA") + (partial ? "+ waitlisted" : " waitlisted");
        badge.append(label);
        link.append(badge);
        link.setAttribute("aria-label", link.getAttribute("aria-label") + " " + label + ".");
        link.title += " · " + label + (partial ? " in available sections" : " across all sections");
    }

    function renderCourseTeachingTerms(card, professors, courseCode, enrollment) {
        const parts = getCourseSubjectAndNumber(courseCode);
        function offeringLink(term) {
            const suffix = { spring: 1, summer: 4, fall: 7 }[term?.season];
            if (!parts || !suffix || !Number.isInteger(term.year)) return null;
            const filters = new URLSearchParams({
                semester: String((term.year - 1900) * 10 + suffix),
                subject: parts.subject,
                number: parts.number
            });
            const link = document.createElement("a");
            link.href = "https://coursys.sfu.ca/browse/#!" + filters;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.title = `View ${parts.subject} ${parts.number} sections for ${term.label} in CourSys`;
            link.className = "sfu-offering-link";
            return link;
        }

        const summary = window.SFUCourseInsights?.summarizeTeachingTerms?.(professors || []);
        if (!summary) return;
        const pattern=window.SFUCourseInsights.summarizeOfferingPattern(summary.terms);
        const panel=document.createElement('section');
        panel.className='sfu-course-teaching-terms sfu-course-teaching-history';
        panel.setAttribute('aria-label','Usual course offering seasons');
        const header=document.createElement('div');header.className='sfu-course-teaching-terms-head sfu-course-history-overview-head';
        header.innerHTML = `<strong>When is this course offered?</strong>
            <button type="button" class="sfu-course-history-total" aria-expanded="false"
                title="View semester history">${pattern.pastCount} past term${pattern.pastCount === 1 ? "" : "s"}</button>`;
        const historyToggle = header.querySelector(".sfu-course-history-total");
        historyToggle.disabled = !summary.terms.length;
        panel.append(header);
        const seasons=document.createElement('div');seasons.className='sfu-course-season-grid';seasons.setAttribute('role','group');seasons.setAttribute('aria-label','Spring, Summer, Fall availability');
        const labels={usual:'Usually offered',occasional:'Occasionally',past:'Past records only',none:'No past record'};
        pattern.seasons.forEach(season=>{
            const item = document.createElement('button');
            item.type = 'button';
            item.className = `sfu-course-season ${season.status}`;
            item.dataset.sfuCourseSeason = season.season;
            item.disabled = !season.count && !season.scheduled;
            item.setAttribute('aria-expanded', 'false');
            let status = labels[season.status];
            if (season.cycle > 1) {
                status = season.status === 'past' ? `Previously every ${season.cycle} years` : `Every ${season.cycle} years`;
            } else if (season.count === 1 && season.status === 'occasional') {
                status = 'Recorded once';
            }
            item.innerHTML=`<span class="sfu-course-season-dot" aria-hidden="true"></span><strong>${season.label}</strong><span class="sfu-course-season-status">${status}</span>${season.scheduled?'<span class="sfu-course-season-scheduled">Upcoming section</span>':''}`;
            item.setAttribute('aria-label',`${season.label}: ${status}, ${season.count} recorded past term${season.count===1?'':'s'}${season.scheduled?', upcoming section scheduled':''}`);seasons.append(item);
        });panel.append(seasons);
        const dates=document.createElement('div');dates.className='sfu-course-offering-dates';dates.setAttribute('role','group');dates.setAttribute('aria-label','Last and next course offerings');
        const latest = offeringLink(pattern.latest) || document.createElement('div');latest.className+=' sfu-course-last-offered sfu-course-offering-date';
        latest.innerHTML=`<div class="sfu-course-offering-date-head"><span class="sfu-course-offering-date-label">Last Offered</span></div><strong>${escapeHtml(pattern.latest?.label || 'No past record')}</strong>`;dates.append(latest);
        const next = offeringLink(pattern.next) || document.createElement('div');next.className+=` sfu-course-next-offered sfu-course-offering-date ${pattern.next?'scheduled':pattern.expected?'estimated':'unknown'}`;
        const upcoming=pattern.next || pattern.expected;
        const nextState=pattern.next?'Scheduled':pattern.expected?'Estimated':'Unknown';
        next.innerHTML=`<div class="sfu-course-offering-date-head"><span class="sfu-course-offering-date-label">Next Offered</span><span class="sfu-course-offering-date-state">${nextState}</span></div><strong>${escapeHtml(upcoming?.label || 'Not announced')}</strong>`;
        next.setAttribute('aria-label',`Next offered: ${upcoming?.label || 'not announced'}. ${pattern.next?'Scheduled in CourSys':pattern.expected?`Estimated from a ${pattern.expected.interval}-year historical cycle`:'No future section or reliable estimate available'}.`);dates.append(next);panel.append(dates);
        if (pattern.next && enrollment) {
            enrollment.then(({ sections, partial }) => appendCourseWaitlist(next, pattern.next, sections, partial), () => {
                // The capacity panel reports CourSys request failures.
            });
        }
        const cadence=document.createElement('div');cadence.className='sfu-course-offering-cadence';
        cadence.innerHTML=`<span>${pattern.stale?'Past pattern':'Typical pattern'}</span><strong>${escapeHtml(pattern.rhythm)}</strong>`;
        panel.append(cadence);

        const historyBody = document.createElement("div");
        historyBody.className = "sfu-course-full-history";
        historyBody.hidden = true;
        const campuses = Array.isArray(summary.campuses) ? summary.campuses : [];
        if (campuses.length > 1) {
            const filters = document.createElement("div");
            filters.className = "sfu-course-campus-filters";
            filters.setAttribute("role", "group");
            filters.setAttribute("aria-label", "Filter teaching history by campus");
            const filterItems = [{ label: "All campuses", token: "all" }, ...campuses.map((campus) => ({ label: campus, token: courseHistoryCampusToken(campus) }))];
            const seenTokens = new Set();
            filterItems.forEach(({ label, token }) => {
                if (seenTokens.has(token)) return;
                seenTokens.add(token);
                const button = document.createElement("button");
                button.type = "button";
                button.className = `sfu-course-campus-filter${token === "all" ? " active" : ""}`;
                button.dataset.sfuCourseCampusFilter = token;
                button.setAttribute("aria-pressed", token === "all" ? "true" : "false");
                button.textContent = label;
                filters.appendChild(button);
            });
            historyBody.appendChild(filters);
        }

        const historyList = document.createElement("div");
        historyList.className = "sfu-course-full-history-list";
        historyList.setAttribute("role", "list");
        summary.terms.forEach((term, index) => {
            const row = document.createElement("div");
            row.className = "sfu-course-full-history-row";
            row.setAttribute("role", "listitem");
            const termCampuses = Array.isArray(term.campuses) ? term.campuses : [];
            const tokens = termCampuses.length ? unique(termCampuses.map(courseHistoryCampusToken)) : ["unknown"];
            row.dataset.sfuCourseCampusTokens = tokens.join(" ");
            const campusMarkup = termCampuses.length
                ? termCampuses.map((campus) => `<span class="sfu-course-campus-chip compact">${escapeHtml(campus)}</span>`).join("")
                : `<span class="sfu-course-campus-unavailable">Campus unavailable</span>`;
            const meta = [];
            if (Number(term.offeringCount) > 0) meta.push(`${term.offeringCount} offering${term.offeringCount === 1 ? "" : "s"}`);
            if (term.sortValue > window.SFUCourseInsights.currentAcademicTerm().sortValue) meta.push("Scheduled");
            row.innerHTML = `
                <div class="sfu-course-full-history-term">
                    <span class="sfu-course-history-index">${index + 1}</span>
                    <div><strong>${escapeHtml(term.label)}</strong>${meta.length ? `<span>${escapeHtml(meta.join(" · "))}</span>` : ""}</div>
                </div>
                <div class="sfu-course-full-history-campuses">${campusMarkup}</div>
                <div class="sfu-course-history-instructors">${escapeHtml(term.instructors?.join(", ") || "Instructor not assigned / not listed")}</div>
            `;
            const link = offeringLink(term);
            if (link) {
                const label = row.querySelector(".sfu-course-full-history-term strong");
                label.replaceWith(link);
                link.append(label);
            }
            row.dataset.season = term.season;
            historyList.appendChild(row);
        });
        historyBody.appendChild(historyList);
        panel.appendChild(historyBody);

        let selectedSeason = "";
        let selectedCampus = "all";
        function filterHistory() {
            let count = 0;
            seasons.querySelectorAll("button").forEach(button => {
                button.setAttribute("aria-expanded", String(!historyBody.hidden && selectedSeason === button.dataset.sfuCourseSeason));
            });
            historyList.querySelectorAll("[data-sfu-course-campus-tokens]").forEach(row => {
                const matchesCampus = selectedCampus === "all" || row.dataset.sfuCourseCampusTokens.split(" ").includes(selectedCampus);
                row.hidden = !matchesCampus || Boolean(selectedSeason && row.dataset.season !== selectedSeason);
                if (!row.hidden) row.querySelector(".sfu-course-history-index").textContent = String(++count);
            });
            historyList.scrollTop = 0;
            if (!historyBody.hidden) sizeHistoryLists(card);
        }

        function toggleHistory(season) {
            historyBody.hidden = !historyBody.hidden && selectedSeason === season;
            selectedSeason = historyBody.hidden ? "" : season;
            historyToggle.setAttribute("aria-expanded", String(!historyBody.hidden && !selectedSeason));
            filterHistory();
            const { target, card: frame } = courseHoverState;
            if (target && frame) positionCourseHoverCard(target, frame);
            if (!historyBody.hidden && frame?.contains(historyList)) revealHistoryList(frame, historyList);
        }
        historyToggle.addEventListener("click", () => toggleHistory(""));
        seasons.addEventListener("click", event => {
            const button = event.target.closest("[data-sfu-course-season]");
            if (button && !button.disabled) toggleHistory(button.dataset.sfuCourseSeason);
        });

        historyBody.addEventListener("click", event => {
            const filter = event.target.closest("[data-sfu-course-campus-filter]");
            if (!filter) return;
            selectedCampus = filter.dataset.sfuCourseCampusFilter;
            historyBody.querySelectorAll("[data-sfu-course-campus-filter]").forEach(candidate => {
                candidate.classList.toggle("active", candidate === filter);
                candidate.setAttribute("aria-pressed", String(candidate === filter));
            });
            filterHistory();
        });

        card.appendChild(panel);
    }

    function setCourseRankScopeFromCard(scope) {
        if (!["overall", "course"].includes(scope)) return;
        const settings = loadSettings();
        if (settings.courseRankScope === scope) {
            const rankings = courseHoverState.card?.querySelector('[data-course-card-section="rankings"]');
            if (rankings && !rankings.querySelector(".sfu-rmp-scope-skeleton") && rankings.dataset.loadedScope !== scope) {
                refreshOpenCourseRankingCard();
            }
            return;
        }
        settings.courseRankScope = scope;
        saveSettings(settings);
        appendActionLog("courseRanking.rankScopeChanged", { scope });
        refreshOpenCourseRankingCard();
    }

    async function refreshOpenCourseRankingCard() {
        const card = courseHoverState.card;
        if (!card || card.hidden) return;
        const target = courseHoverState.target;
        const courseCode = courseHoverState.currentCourseCode;
        const settings = loadSettings();
        if (!target || !courseCode || !settings.helperEnabled || !settings.courseHoverEnabled || !isRmpEnabledForCurrentPage()) {
            hideCourseHoverCard();
            return;
        }
        appendActionLog("courseRanking.refreshOpenCard", { course: getDisplayCourseCode(courseCode), scope: settings.courseRankScope });
        const rankings = card.querySelector('[data-course-card-section="rankings"]');
        if (!rankings) {
            showCourseHoverCard(target, courseCode);
            return;
        }

        const scope = settings.courseRankScope;
        const pending = rankings.querySelector(".sfu-rmp-scope-skeleton");
        if (pending?.dataset.scope === scope) return;
        pending?.remove();
        rankings.querySelector(".sfu-rmp-scope-error")?.remove();
        updateRankScopeButtons(card, scope);
        if (rankings.dataset.loadedScope === scope) return;

        const skeleton = document.createElement("div");
        skeleton.className = "sfu-rmp-ranking-skeleton sfu-rmp-scope-skeleton";
        skeleton.dataset.scope = scope;
        skeleton.dataset.sfuRmpPlaceholder = "true";
        skeleton.setAttribute("role", "group");
        skeleton.setAttribute("aria-label", "Loading professor rankings");
        const groups = [...rankings.querySelectorAll(".sfu-course-hover-sections > .sfu-course-hover-section")];
        const rowCounts = groups.length ? groups.map(group => group.querySelectorAll(".sfu-course-hover-prof-row:not([hidden])").length) : [3];
        skeleton.innerHTML = `<span class="sfu-ranking-stage"></span><div class="sfu-course-hover-sections">${rowCounts.map(count => `
            <div class="sfu-course-hover-section">
                ${skeletonShapes(1, "sfu-rmp-skeleton-heading")}
                ${professorSkeleton().repeat(count)}
            </div>`).join("")}</div>`;
        rankings.append(skeleton);

        try {
            const ranking = await withRmpSkeleton(skeleton, getCourseProfessorRankings(courseCode, {
                highPriority: true, rankingScope: scope, onStage: rankingStage(skeleton)
            }), RMP_RANKING_DISPLAY_TIMEOUT_MS);
            if (!skeleton.isConnected || card.hidden) return;
            const stats = courseHoverState.ranking?.courseDiggersStats;
            courseHoverState.ranking = { ...ranking, courseDiggersStats: stats };
            renderCourseHoverRanking(card, courseCode, courseHoverState.ranking, true);
            positionCourseHoverCard(target, card);
            refreshCourseProfessorHighlightsOnPage();
        } catch {
            if (!skeleton.isConnected || card.hidden) return;
            const notice = document.createElement("div");
            notice.className = "sfu-course-hover-empty sfu-rmp-scope-error";
            notice.setAttribute("role", "status");
            notice.textContent = "Could not update rankings. Select the ranking scope again to retry.";
            rankings.append(notice);
        } finally {
            skeleton.remove();
        }
    }

    function appendCourseHoverChance(section, chance, kind, fullData) {
        if (!chance.hasData) return;

        const good = kind === "good";
        const label = good ? "Good-prof chance" : "Bad-risk chance";
        const percent = good ? chance.goodPercent : chance.badPercent;
        const offerings = good ? chance.goodOfferings : chance.badOfferings;
        const threshold = good ? `${chance.goodThreshold} or higher` : `${chance.badThreshold} or lower`;
        const count = `${offerings}/${chance.totalOfferings} past offerings`;
        const source = fullData ? "CourSys history" : "available course history";

        const item = document.createElement("div");
        item.className = `sfu-course-hover-chance-item ${kind}`;
        item.tabIndex = 0;
        item.title = `Share of past offerings with a score of ${threshold}, based on ${source}. Only offerings with a known score are counted.`;
        item.setAttribute("aria-label", `${label}: ${percent}%. ${count}. ${item.title}`);
        item.innerHTML = `<span>${label}</span><strong>${percent}%</strong><small>${count}</small>`;
        section.appendChild(item);
    }

    const COURSE_CARD_LAYOUT_KEY = STORAGE_PREFIX + "course-card-layout";
    function renderCoursePlan(section, course) {
        const semesters = loadSettings().takenCourseSemesters;
        const pretty = getDisplayCourseCode(course);
        const panel = document.createElement("div");
        panel.className = "sfu-course-plan";
        panel.innerHTML = '<div class="sfu-course-hover-section-title"><a target="_blank" rel="noopener">Course Planner ↗</a></div>';
        const link = panel.querySelector("a");
        link.href = chrome.runtime.getURL("taken-courses.html");
        link.addEventListener("click", event => {
            event.preventDefault();
            event.stopPropagation();
            openExtensionPage("taken-courses.html").catch(() => {
                link.textContent = "Open Course Planner from the SFU Helper popup";
            });
        });
        const watched = loadSettings().courseWatchlist.includes(course);
        const bookmark = document.createElement("button");
        bookmark.type = "button";
        bookmark.className = "sfu-plan-watch";
        bookmark.setAttribute("aria-pressed", String(watched));
        bookmark.title = watched ? `Remove ${pretty} from Course Watchlist` : `Save ${pretty} to Course Watchlist`;
        bookmark.setAttribute("aria-label", bookmark.title);
        bookmark.innerHTML = '<svg aria-hidden="true" width="14" height="16" viewBox="0 0 16 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M2 2h12v16l-6-4-6 4z"/></svg>';
        bookmark.append(watched ? "Saved to watchlist" : "Save to watchlist");
        bookmark.addEventListener("click", async event => {
            event.stopPropagation();
            bookmark.disabled = true;
            try {
                applySettingsUpdate(await SFUSettingsStorage.setCourseWatched(course, !watched));
            } catch {
                bookmark.textContent = "Watchlist update failed · Retry";
            } finally {
                bookmark.disabled = false;
            }
        });
        panel.append(bookmark);
        const tiles = document.createElement("div");
        tiles.className = "sfu-plan-terms";
        panel.appendChild(tiles);
        for (const termId of SFUSettingsStorage.upcomingTerms()) {
            const label = getTakenCourseImportTermLabel(termId);
            const semester = semesters.find(item => item.termId === termId);
            const courses = semester?.courses || [];
            const record = semester?.courseRecords.find(item => item.course === course);
            const added = courses.includes(course);
            const removable = record?.status === "Planned" && !record.grade;
            const row = document.createElement("div");
            row.className = "sfu-plan-row";
            const term = document.createElement("strong");
            term.textContent = label;
            const list = document.createElement("span");
            list.textContent = courses.map(code => formatCourseCodeForSettings(code).replace(" ", "\u00a0")).join(" · ") || "No courses";
            const button = document.createElement("button");
            button.type = "button";
            button.disabled = added && !removable;
            button.setAttribute("aria-pressed", String(added));
            button.textContent = (added ? "✓ " : "+ ") + pretty;
            button.title = removable ? `Remove ${pretty} from ${label}`
                : added ? `${pretty} is already in ${label}` : `Add ${pretty} to ${label} as Planned`;
            button.setAttribute("aria-label", button.title);
            button.addEventListener("click", async event => {
                event.stopPropagation();
                button.disabled = true;
                try {
                    const result = await chrome.runtime.sendMessage({ type: "SFU_PLAN_COURSE", course, termId, remove: removable });
                    if (!result?.ok) throw new Error("Planner update failed");
                    // Also refresh if a different tab already added this course.
                    applySettingsUpdate(await SFUSettingsStorage.read());
                } catch {
                    button.disabled = false;
                    button.textContent = "Retry";
                    button.title = `Could not update ${pretty} for ${label}. Try again.`;
                    button.setAttribute("aria-label", button.title);
                }
            });
            row.append(term, list, button);
            tiles.appendChild(row);
        }
        section.replaceChildren(panel);
        addCourseSectionCopy(section, COURSE_CARD_SECTIONS.planner);
    }

    const COURSE_CARD_SECTIONS = {
        prerequisites: "Prerequisites",
        current: "Section instructor",
        rankScope: "Rank professors by",
        rankings: "Professor rankings and risks",
        coursediggers: "CourseDiggers",
        planner: "Course Planner",
        offerings: "Course offering history",
        capacity: "Seat capacity by semester",
        prerequisiteTree: "Course Prerequisite Tree",
        teachingScores: "Instructor scores by semester",
        teachers: "Historical teachers"
    };

    const COURSE_CARD_PRESETS = [
        {
            name: "Overview",
            hint: "All sections",
            icon: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
            visible: Object.keys(COURSE_CARD_SECTIONS)
        },
        {
            name: "Instructors",
            hint: "Ratings & history",
            icon: "M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2",
            visible: ["current", "rankScope", "rankings", "teachingScores", "teachers", "coursediggers"]
        },
        {
            name: "Planning",
            hint: "Terms & seats",
            icon: "M3 5h18v16H3z M3 10h18 M8 3v4 M16 3v4 M8 15l3 3 5-5",
            visible: ["planner", "prerequisites", "prerequisiteTree", "offerings", "capacity", "current"]
        }
    ].map(({ visible, ...preset }) => {
        const hidden = Object.keys(COURSE_CARD_SECTIONS).filter(id => !visible.includes(id));
        return { ...preset, order: [...visible, ...hidden], hidden };
    });

    const INSTRUCTOR_DETAILS = {
        ratings: "Rating breakdown",
        history: "Professor History",
        reviews: "Reviews"
    };
    const DEFAULT_RANKING_COUNT = 3;
    const RANKING_COUNTS = [1, 3, 5];
    const layoutDrafts = new WeakMap();

    function normalizeCourseCardLayout(value) {
        const ids = Object.keys(COURSE_CARD_SECTIONS);
        const savedOrder = Array.isArray(value?.order) ? value.order : [];
        const savedHidden = Array.isArray(value?.hidden) ? value.hidden : [];
        const order = savedOrder.map(id => id === "forecast" && !savedOrder.includes("current") ? "current" : id);
        if (order.includes("prerequisites") && !order.includes("planner")) {
            order.splice(order.indexOf("prerequisites") + 1, 0, "planner");
        }
        if (order.includes("prerequisites") && !order.includes("prerequisiteTree")) {
            order.splice(order.indexOf("prerequisites") + 1, 0, "prerequisiteTree");
        }
        const rankingsIndex = order.indexOf("rankings");
        if (rankingsIndex !== -1 && !order.includes("rankScope")) order.splice(rankingsIndex, 0, "rankScope");
        const offeringsIndex = order.indexOf("offerings");
        if (offeringsIndex !== -1 && !order.includes("capacity")) order.splice(offeringsIndex + 1, 0, "capacity");
        const hidden = savedHidden.filter(id => ids.includes(id) &&
            (id !== "current" || !savedOrder.includes("forecast") || savedHidden.includes("forecast")));
        return {
            order: [...new Set([...order.filter(id => ids.includes(id)), ...ids])],
            hidden: [...new Set(hidden)],
            hiddenDetails: Object.keys(INSTRUCTOR_DETAILS).filter(id => Array.isArray(value?.hiddenDetails) && value.hiddenDetails.includes(id)),
            topCount: RANKING_COUNTS.includes(value?.topCount) ? value.topCount : DEFAULT_RANKING_COUNT
        };
    }

    async function loadCourseCardLayout() {
        try {
            const stored = await chrome.storage.local.get(COURSE_CARD_LAYOUT_KEY);
            return normalizeCourseCardLayout(stored[COURSE_CARD_LAYOUT_KEY]);
        } catch {
            return normalizeCourseCardLayout();
        }
    }

    async function courseSectionPng(section, label) {
        const card = section.closest("#sfu-course-hover-card");
        const course = getDisplayCourseCode(courseHoverState.currentCourseCode);
        const row = courseHoverState.target?.closest("tr, .course_box");
        const code = course.replace(/\s/g, "").replace(/(\D)(\d)/, "$1\\s*$2");
        const offering = row?.innerText.match(new RegExp(code + "\\s+([A-Z]\\d{3})\\b", "i"))?.[1];
        const term = courseHoverState.currentTerm;
        const semester = term?.label || section.querySelector(".sfu-teaching-score-detail > strong")?.textContent;
        const title = [course, offering, semester].filter(Boolean).join("  ·  ");
        const width = section.offsetWidth;
        const height = section.offsetHeight;

        // Freeze the live layout, including selected controls and nested scroll positions.
        const clone = section.cloneNode(true);
        const originals = [section, ...section.querySelectorAll("*")];
        [clone, ...clone.querySelectorAll("*")].forEach((copy, index) => {
            const source = originals[index];
            const style = getComputedStyle(source);
            for (const name of style) {
                if (!name.startsWith("--")) copy.style.setProperty(name, style.getPropertyValue(name));
            }
            copy.style.animation = "none";
            copy.style.transition = "none";
            // The plot is translated to the current scroll offset below. Native
            // scrollbars in the SVG would take space away from its axis labels.
            if (source.classList.contains("sfu-teaching-score-scroll")) {
                copy.style.overflow = "clip";
            } else if (source.classList.contains("sfu-teaching-score-label")) {
                const axis = source.closest(".sfu-teaching-score-scroll").getBoundingClientRect();
                const label = source.getBoundingClientRect();
                if (label.left < axis.left || label.right > axis.right) copy.style.visibility = "hidden";
            }
            const parent = source.parentElement;
            if (source !== section && (parent.scrollLeft || parent.scrollTop)) {
                copy.style.translate = `-${parent.scrollLeft}px -${parent.scrollTop}px`;
            }
            if (source instanceof HTMLOptionElement) copy.toggleAttribute("selected", source.selected);
            copy.removeAttribute("href");
            copy.removeAttribute("src");
        });
        clone.querySelector(".sfu-section-copy").remove();
        clone.style.cssText += `;margin:0;width:${width}px;box-sizing:border-box`;
        // SVG foreignObject cannot load external images. Only embed packaged icons.
        for (const [selector, path] of [
            ['img[alt="Rate My Professors"]', "icons/rmp.png"],
            [".sfu-cd-title img", "icons/coursediggers.png"]
        ]) {
            const icons = clone.querySelectorAll(selector);
            if (!icons.length) continue;
            try {
                const response = await fetch(chrome.runtime.getURL(path));
                if (!response.ok) throw new Error("Missing snapshot icon");
                const bytes = new Uint8Array(await response.arrayBuffer());
                const src = "data:image/png;base64," + btoa(String.fromCharCode(...bytes));
                icons.forEach(icon => { icon.src = src; });
            } catch {
                icons.forEach(icon => icon.remove());
            }
        }
        const markup = new XMLSerializer().serializeToString(clone);
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%">${markup}</foreignObject></svg>`;
        const image = new Image();
        image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
        const canvas = document.createElement("canvas");
        const ctx = SFUSnapshotFrame.draw(canvas, width + 32, height + 80, 16, title, label, SFUSnapshotFrame.palette(card.dataset.theme));
        await image.decode();
        ctx.drawImage(image, 16, 64);
        return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("PNG encoding failed"))));
    }

    function addCourseSectionCopy(section, label) {
        if (!section.firstElementChild || section.querySelector(".sfu-section-copy")) return;
        const button = document.createElement("button");
        button.type = "button";
        button.className = "sfu-section-copy";
        const hint = `Copy ${label} as image`;
        button.title = hint;
        button.setAttribute("aria-label", hint);
        const icon = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <rect x="8" y="8" width="13" height="13" rx="3"/>
            <path d="M15 5a3 3 0 0 0-3-3H5a3 3 0 0 0-3 3v7a3 3 0 0 0 3 3"/>
        </svg>`;
        button.innerHTML = icon;
        button.addEventListener("click", async event => {
            event.stopPropagation();
            if (button.disabled) return;
            button.disabled = true;
            try {
                await navigator.clipboard.write([new ClipboardItem({ "image/png": courseSectionPng(section, label) })]);
                button.textContent = "✓";
                button.title = "Image copied";
            } catch {
                button.textContent = "!";
                button.title = "Could not copy image. Check clipboard permissions and try again.";
            }
            button.setAttribute("aria-label", button.title);
            setTimeout(() => {
                button.disabled = false;
                button.innerHTML = icon;
                button.title = hint;
                button.setAttribute("aria-label", hint);
            }, 1800);
        });
        section.appendChild(button);
    }

    function applyCourseCardLayout(body, layout) {
        const sections = new Map(Array.from(body.children, section => [section.dataset.courseCardSection, section]));
        let next = body.firstElementChild;
        layout.order.forEach(id => {
            const section = sections.get(id);
            if (!section) return;
            if (id === "current") section.dataset.hiddenDetails = layout.hiddenDetails.join(" ");
            if (id === "rankings" && Number(section.dataset.limit) !== layout.topCount) {
                renderRankingLists(section, courseHoverState.ranking, layout.topCount);
            }
            if (id !== "rankScope") addCourseSectionCopy(section, COURSE_CARD_SECTIONS[id]);
            section.hidden = layout.hidden.includes(id);
            if (section !== next) body.insertBefore(section, next);
            next = section.nextElementSibling;
        });
        sections.get("current")?.querySelectorAll(".sfu-current-instructor-panel").forEach(container => {
            instructorReviewControls.get(container)?.syncLayout();
        });
        if (inCoursePanel) updateSectionMenu(body);
    }

    function updateSectionMenu(body) {
        const card = body.closest("#sfu-course-hover-card");
        const menu = card.querySelector(".course-section-menu");
        if (!menu) return;
        const options = [new Option("Sections", ""), new Option("Back to top", "top")];
        for (const section of body.children) {
            const id = section.dataset.courseCardSection;
            if (section.hidden || !COURSE_CARD_SECTIONS[id] || !section.querySelector(":scope > :not(.sfu-section-copy)")) continue;
            options.push(new Option(COURSE_CARD_SECTIONS[id], id));
        }
        menu.replaceChildren(...options);
        menu.onchange = () => {
            const id = menu.value;
            menu.selectedIndex = 0;
            if (id === "top") card.scrollTop = 0;
            else if (id) {
                const section = body.querySelector(`[data-course-card-section="${id}"]`);
                if (!section) return;
                const header = card.querySelector(".sfu-course-hover-header");
                card.scrollTop += section.getBoundingClientRect().top - header.getBoundingClientRect().bottom - 8;
                section.tabIndex = -1;
                section.focus({ preventScroll: true });
            }
        };
    }

    function enableCourseCardSectionDrag(list, scrollArea, onReorder) {
        let drag;

        function followPointer() {
            if (!drag) return;
            const { row, slot, offset, y } = drag;
            const top = y - offset;
            row.style.translate = `0 ${top - list.getBoundingClientRect().top - list.clientTop}px`;
            const midpoint = top + row.offsetHeight / 2;
            const next = Array.from(list.children).find(other => {
                if (other === row || other === slot) return false;
                const rect = other.getBoundingClientRect();
                return midpoint < rect.top + rect.height / 2;
            });
            if (slot.nextElementSibling !== (next || null)) list.insertBefore(slot, next || null);
        }

        function scrollWhileDragging() {
            if (!drag || !list.isConnected || scrollArea.hidden) return;
            const bounds = scrollArea.getBoundingClientRect();
            const header = inCoursePanel ? scrollArea.querySelector(".sfu-course-hover-header") : null;
            const actions = list.nextElementSibling;
            const topEdge = Math.max(header?.getBoundingClientRect().bottom ?? bounds.top, 0) + 28;
            const bottomEdge = Math.min(actions.getBoundingClientRect().top, bounds.bottom, window.innerHeight) - 28;
            const distance = drag.y < topEdge ? drag.y - topEdge : Math.max(0, drag.y - bottomEdge);
            if (distance) {
                const previous = scrollArea.scrollTop;
                scrollArea.scrollTop += Math.max(-12, Math.min(12, distance));
                if (scrollArea.scrollTop !== previous) followPointer();
            }
            drag.frame = window.requestAnimationFrame(scrollWhileDragging);
        }

        list.addEventListener("pointerdown", event => {
            const handle = event.target.closest(".sfu-course-layout-handle");
            if (!handle || drag || !event.isPrimary || event.button !== 0) return;
            const row = handle.closest("li");
            const rect = row.getBoundingClientRect();
            const slot = document.createElement("li");
            slot.className = "sfu-course-layout-slot";
            slot.style.height = `${rect.height}px`;
            slot.setAttribute("aria-hidden", "true");
            event.preventDefault();
            list.setPointerCapture(event.pointerId);
            drag = { row, slot, pointerId: event.pointerId, offset: event.clientY - rect.top, y: event.clientY };
            row.before(slot);
            row.classList.add("is-dragging");
            followPointer();
            drag.frame = window.requestAnimationFrame(scrollWhileDragging);
        });
        list.addEventListener("pointermove", event => {
            if (event.pointerId !== drag?.pointerId) return;
            drag.y = event.clientY;
            followPointer();
        });

        function finish(event) {
            if (event.pointerId !== drag?.pointerId) return;
            const { row, slot, frame } = drag;
            drag = null;
            window.cancelAnimationFrame(frame);
            if (event.type === "pointerup") slot.replaceWith(row);
            else slot.remove();
            row.classList.remove("is-dragging");
            row.style.removeProperty("translate");
            if (event.type === "pointerup") onReorder(Array.from(list.children, child => child.dataset.layoutSection));
        }
        ["pointerup", "pointercancel", "lostpointercapture"].forEach(type => list.addEventListener(type, finish));
    }

    function openCourseCardLayoutEditor(button, body) {
        if (button.getAttribute("aria-expanded") === "true") {
            const editor = body.previousElementSibling;
            if (editor?.matches(".sfu-course-layout-editor") && !editor.inert) {
                editor.querySelector("[data-layout-cancel]").click();
            }
            return;
        }
        button.setAttribute("aria-expanded", "true");
        const card = body.parentElement;
        const previousScroll = card.scrollTop;
        let draft = normalizeCourseCardLayout(courseHoverState.layout);
        const editor = document.createElement("section");
        editor.className = "sfu-course-layout-editor";
        editor.setAttribute("aria-label", "Customize course card");
        editor.innerHTML = `<div class="sfu-course-layout-heading"><strong role="heading" aria-level="2">Card layout</strong>
            <span data-layout-summary aria-live="polite"></span></div>
            <div class="sfu-course-layout-presets" role="group" aria-label="Layout presets">
                ${COURSE_CARD_PRESETS.map(preset => `<button type="button" aria-label="${preset.name}" title="${preset.hint}">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                        stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d="${preset.icon}"/>
                    </svg>
                    <strong>${preset.name}</strong><span>${preset.hint}</span>
                </button>`).join("")}
            </div>
            <div class="sfu-course-layout-heading"><strong>Section order</strong>
                <span>Drag or use the arrows</span></div>
            <ol aria-label="Section order"></ol>
            <div class="sfu-course-layout-actions">
                <button type="button" data-layout-reset>Reset layout</button>
                <button type="button" data-layout-cancel>Cancel</button>
                <button type="button" data-layout-save>Save</button>
                <div role="status"></div>
            </div>`;
        const list = editor.querySelector("ol");
        const presets = editor.querySelectorAll(".sfu-course-layout-presets button");
        presets.forEach((control, index) => control.addEventListener("click", () => {
            draft = normalizeCourseCardLayout({ ...draft, ...COURSE_CARD_PRESETS[index] });
            renderRows();
        }));
        function previewLayout() {
            const active = COURSE_CARD_PRESETS.findIndex(preset =>
                preset.order.every((id, index) => draft.order[index] === id) &&
                preset.hidden.length === draft.hidden.length && preset.hidden.every(id => draft.hidden.includes(id)));
            presets.forEach((control, index) => control.setAttribute("aria-pressed", String(index === active)));
            editor.querySelector("[data-layout-summary]").textContent =
                `${active < 0 ? "Custom · " : ""}${draft.order.length - draft.hidden.length} of ${draft.order.length} visible`;
            layoutDrafts.set(body, draft);
            applyCourseCardLayout(body, draft);
        }
        function renderRows(focusId, direction) {
            list.replaceChildren();
            draft.order.forEach((id, index) => {
                const row = document.createElement("li");
                row.dataset.layoutSection = id;
                const label = id === "current" ? "Current section instructor" : COURSE_CARD_SECTIONS[id];
                row.innerHTML = `<div class="sfu-course-layout-handle"><span class="sfu-course-layout-grip" aria-hidden="true"></span><span>${label}</span></div>
                    <div class="sfu-course-layout-move">
                        <button type="button" data-move="-1" aria-label="Move ${label} up" ${index === 0 ? "disabled" : ""}>
                            <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 10l5-5 5 5"/></svg>
                        </button>
                        <button type="button" data-move="1" aria-label="Move ${label} down" ${index === draft.order.length - 1 ? "disabled" : ""}>
                            <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 6l5 5 5-5"/></svg>
                        </button>
                    </div>
                    <label class="sfu-course-layout-visibility"><input type="checkbox" aria-label="${label}" ${draft.hidden.includes(id) ? "" : "checked"}></label>`;
                row.querySelector("input").addEventListener("change", event => {
                    draft.hidden = draft.hidden.filter(value => value !== id);
                    if (!event.target.checked) draft.hidden.push(id);
                    row.toggleAttribute("data-section-hidden", !event.target.checked);
                    previewLayout();
                });
                row.toggleAttribute("data-section-hidden", draft.hidden.includes(id));
                row.querySelectorAll("[data-move]").forEach(control => control.addEventListener("click", () => {
                    const step = Number(control.dataset.move);
                    moveSection(id, index + step, step);
                }));
                if (id === "current") {
                    const details = document.createElement("div");
                    details.className = "sfu-layout-options";
                    details.setAttribute("role", "group");
                    details.setAttribute("aria-label", "Instructor details");
                    for (const [key, title] of Object.entries(INSTRUCTOR_DETAILS)) {
                        const toggle = document.createElement("label");
                        toggle.className = "sfu-course-layout-visibility";
                        toggle.innerHTML = `<span>${title}</span><input type="checkbox" ${draft.hiddenDetails.includes(key) ? "" : "checked"}>`;
                        toggle.addEventListener("change", event => {
                            draft.hiddenDetails = draft.hiddenDetails.filter(id => id !== key);
                            if (!event.target.checked) draft.hiddenDetails.push(key);
                            previewLayout();
                        });
                        details.append(toggle);
                    }
                    row.append(details);
                }
                if (id === "rankings") {
                    const counts = document.createElement("div");
                    counts.className = "sfu-layout-options sfu-layout-counts";
                    counts.setAttribute("role", "group");
                    counts.setAttribute("aria-label", "Top & Bottom");
                    const caption = document.createElement("span");
                    caption.textContent = "Top & Bottom";
                    counts.append(caption);
                    for (const count of RANKING_COUNTS) {
                        const option = document.createElement("button");
                        option.type = "button";
                        option.textContent = String(count);
                        option.setAttribute("aria-pressed", String(draft.topCount === count));
                        option.addEventListener("click", () => {
                            draft.topCount = count;
                            for (const button of counts.querySelectorAll("button")) button.setAttribute("aria-pressed", String(button === option));
                            previewLayout();
                        });
                        counts.append(option);
                    }
                    row.append(counts);
                }
                list.appendChild(row);
                if (id === focusId) {
                    const control = row.querySelector(`[data-move="${direction}"]:not(:disabled)`) || row.querySelector("input");
                    control.focus();
                }
            });
            previewLayout();
        }
        function moveSection(id, index, direction) {
            draft.order.splice(draft.order.indexOf(id), 1);
            draft.order.splice(index, 0, id);
            renderRows(id, direction);
        }
        function closeEditor() {
            layoutDrafts.delete(body);
            applyCourseCardLayout(body, layoutDrafts.get(body) || courseHoverState.layout);
            editor.remove();
            button.setAttribute("aria-expanded", "false");
            button.focus({ preventScroll: true });
            if (inCoursePanel) card.scrollTop = previousScroll;
        }
        editor.addEventListener("keydown", event => {
            if (event.key !== "Escape" || editor.inert) return;
            event.preventDefault();
            event.stopPropagation();
            closeEditor();
        });
        editor.querySelector("[data-layout-reset]").addEventListener("click", () => {
            draft = normalizeCourseCardLayout();
            renderRows();
        });
        editor.querySelector("[data-layout-cancel]").addEventListener("click", closeEditor);
        const save = editor.querySelector("[data-layout-save]");
        save.addEventListener("click", async () => {
            const layout = normalizeCourseCardLayout(draft);
            editor.inert = true;
            try {
                await chrome.storage.local.set({ [COURSE_CARD_LAYOUT_KEY]: layout });
                if (editor.isConnected) {
                    courseHoverState.layout = layout;
                    closeEditor();
                }
            } catch {
                editor.inert = false;
                save.focus();
                editor.querySelector('[role="status"]').textContent = "Could not save the layout.";
            }
        });
        body.before(editor);
        enableCourseCardSectionDrag(list, body.parentElement, order => {
            draft.order = order;
            renderRows();
        });
        renderRows();
        if (inCoursePanel) card.scrollTop = 0;
        if (inCoursePanel || button.matches(":focus-visible")) {
            (editor.querySelector('.sfu-course-layout-presets [aria-pressed="true"]') || presets[0]).focus({ preventScroll: true });
        }
    }

    async function instructorRatingCounts(legacyId) {
        const html = await requestText(profileUrlFromLegacyId(legacyId));
        if (html) {
            const doc = new DOMParser().parseFromString(html, "text/html");
            const counts = [null];
            for (const key of ["awful", "ok", "good", "great", "awesome"]) {
                const value = doc.querySelector(`meter#rating-${key}`)?.getAttribute("value");
                if (!/^\d+$/.test(value || "")) break;
                counts.push(Number(value));
            }
            if (counts.length === 6) return { counts, complete: true };
        }

        return instructorReviewPages(legacyId);
    }

    function instructorReviewPages(legacyId) {
        const key = "instructor-reviews:" + legacyId;
        if (memoryCache.has(key)) return memoryCache.get(key);
        const request = fetchInstructorReviewPages(legacyId).catch(() => null);
        setMemoryCache(key, request);
        request.then(result => {
            if (!result?.complete && memoryCache.get(key) === request) memoryCache.delete(key);
        });
        return request;
    }

    async function fetchInstructorReviewPages(legacyId) {
        const reviews = [];
        const professor = { id: teacherGlobalIdFromLegacyId(legacyId) };
        const counts = [null, 0, 0, 0, 0, 0];
        const limit = Math.min(8, loadSettings().maxGraphqlPages);
        let after = null;
        let skipped = false;
        for (let page = 0; page < limit && !isRmpGraphqlRateLimited(); page++) {
            const node = await enqueueRatingsPageBatch(professor, after, 40, { priority: 10, history: true });
            const ratings = node?.ratings;
            if (!Array.isArray(ratings?.edges)) break;
            for (const edge of ratings.edges) {
                reviews.push(edge?.node);
                const value = edge?.node?.helpfulRating;
                if (!Number.isInteger(value) || value < 0 || value > 5) {
                    skipped = true;
                    continue;
                }
                counts[value] = (counts[value] ?? 0) + 1;
            }
            if (ratings.pageInfo?.hasNextPage === false) return { counts, reviews, complete: !skipped };
            const cursor = ratings.pageInfo?.endCursor;
            if (!cursor || cursor === after) break;
            after = cursor;
        }
        return { counts, reviews, complete: false };
    }

    async function addInstructorDistribution(row, profileUrl) {
        const legacyId = parseProfessorIdFromUrl(profileUrl);
        if (!legacyId) return;

        const chart = document.createElement("div");
        chart.className = "sfu-cd-distribution sfu-instructor-ratings";
        chart.innerHTML = `
            <div class="sfu-cd-distribution-head">
                <strong>Rating breakdown · All courses</strong>
                <span role="status">Loading ratings…</span>
            </div>`;
        row.parentElement.append(chart);

        const key = "instructor-distribution:" + legacyId;
        let request = memoryCache.get(key);
        if (!request) {
            request = instructorRatingCounts(legacyId).catch(() => null);
            setMemoryCache(key, request);
        }
        const result = await request;
        if (!result?.complete && memoryCache.get(key) === request) memoryCache.delete(key);
        if (!chart.isConnected) return;

        const status = chart.querySelector('[role="status"]');
        const counts = result?.counts.slice(1);
        const total = counts?.reduce((sum, count) => sum + (count ?? 0), 0);
        if (!total) {
            status.textContent = result?.complete ? "No ratings from 1 to 5" : "Ratings unavailable";
            return;
        }

        status.textContent = (result.complete ? "" : "Partial · ") +
            DISTRIBUTION_FORMAT.format(total) + (total === 1 ? " rating" : " ratings");
        const entries = counts.map((count, index) => ({ grade: String(index + 1), count }));
        chart.insertAdjacentHTML("beforeend", renderDistributionColumns(entries, total, "Overall Rate My Professors ratings", "ratings", true));
        chart.querySelectorAll("li").forEach((bar, index) => {
            if (!counts[index]) return;
            const button = document.createElement("button");
            button.type = "button";
            button.hidden = true;
            button.dataset.reviewRating = String(index + 1);
            button.setAttribute("aria-label", `Show reviews rated ${index + 1} out of 5`);
            bar.append(button);
        });
        instructorReviewControls.get(chart.parentElement)?.syncBars();
        const { card, target } = courseHoverState;
        if (card?.contains(chart) && !card.hidden && target) positionCourseHoverCard(target, card);
    }

    const reviewDateFormat = new Intl.DateTimeFormat("en-US", {
        month: "short", day: "numeric", year: "numeric", timeZone: "UTC"
    });

    function formatReviewComment(value) {
        // Some RMP exports escape numeric emoji references twice.
        const text = String(value || "").replace(/\\?&(?:amp;)?(?=#(?:\d+|x[\da-f]+);)/gi, "&");
        return decodeHtmlEntities(text).trim()
            .replace(/([\p{L}\p{N}])(?=❤)/gu, "$1 ")
            .replace(/(❤\uFE0F?)(?=[\p{L}\p{N}])/gu, "$1 ");
    }

    function appendReviewGroup(detail, label, entries, byCourse) {
        const list = document.createElement("ul");
        list.className = "sfu-semester-reviews";
        list.setAttribute("aria-label", `${label} reviews`);
        for (const review of entries) {
            const item = document.createElement("li");
            const meta = document.createElement("div");
            meta.className = "sfu-review-meta";
            const course = normalizeCourseCode(review.class);
            const title = document.createElement("strong");
            title.textContent = byCourse ? review.termLabel : course ? getDisplayCourseCode(course) : "Course unspecified";
            const rating = document.createElement("span");
            rating.className = "sfu-review-rating";
            rating.dataset.level = review.helpfulRating >= 4 ? "high" : review.helpfulRating < 3 ? "low" : "mid";
            rating.innerHTML = '<svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="m12 1.5 3.25 6.65 7.35 1.07-5.3 5.18 1.25 7.31L12 18.26l-6.55 3.45L6.7 14.4 1.4 9.22l7.35-1.07z"/></svg>';
            rating.append(`${review.helpfulRating}/5`);
            const date = document.createElement("time");
            date.dateTime = review.date.slice(0, 10);
            date.textContent = reviewDateFormat.format(new Date(date.dateTime));
            meta.append(title, rating, date);
            const comment = document.createElement("p");
            comment.textContent = formatReviewComment(review.comment) || "No written comment.";
            item.append(meta, comment);
            list.append(item);
        }
        detail.append(list);
    }

    const instructorReviewControls = new WeakMap();

    function addProfessorHistory(container, legacyId, courseCode, onResize) {
        if (!legacyId || !window.SFUCourseInsights?.summarizeReviewHistory) return;
        const section = container.closest('[data-course-card-section="current"]');
        const panel = document.createElement("div");
        panel.className = "sfu-instructor-feedback";
        panel.innerHTML = `
            <div class="sfu-review-scope" role="group" aria-label="Review history scope">
                <select aria-label="Filter reviews by subject or course" disabled>
                    <option value="">All courses</option>
                </select>
                <button type="button" aria-pressed="false" title="Toggle current course" disabled>${escapeHtml(getDisplayCourseCode(courseCode))}</button>
            </div>
            <div class="sfu-history-caption" role="status"></div>
            <section class="sfu-professor-history" aria-label="Professor History">
                <strong>Professor History</strong>
                <div class="sfu-history-graph"></div>
            </section>
            <section class="sfu-professor-reviews" aria-label="Reviews">
                <div class="sfu-reviews-heading">
                    <strong>Reviews</strong>
                    <span role="status"></span>
                    <select aria-label="Sort reviews">
                        <option value="semester">By semester</option>
                        <option value="course">By course</option>
                    </select>
                    <button type="button" hidden>Clear filter</button>
                </div>
                <div class="sfu-reviews-scroll" tabindex="0" role="region" aria-label="Reviews by semester"></div>
            </section>`;
        container.append(panel);
        const caption = panel.querySelector(".sfu-history-caption");
        const history = panel.querySelector(".sfu-professor-history");
        const graph = history.querySelector(".sfu-history-graph");
        const reviews = panel.querySelector(".sfu-professor-reviews");
        const count = reviews.querySelector('[role="status"]');
        const sort = reviews.querySelector("select");
        const clear = reviews.querySelector("button");
        const list = reviews.querySelector(".sfu-reviews-scroll");
        const scope = panel.querySelector(".sfu-review-scope select");
        const currentCourse = panel.querySelector(".sfu-review-scope button");
        let result;
        let terms = [];
        let loading = false;
        let rating = null;
        let selectedTerm = null;

        function renderReviews(filter = null, termFilter = null) {
            rating = filter;
            selectedTerm = termFilter;
            clear.hidden = !rating && !selectedTerm;
            list.replaceChildren();
            if (reviews.hidden || !result) return;
            const byCourse = sort.value === "course";
            list.setAttribute("aria-label", byCourse ? "Reviews by course" : "Reviews by semester");
            const groups = new Map();
            let total = 0;
            // Both terms and their reviews are traversed newest first.
            for (const term of [...terms].reverse()) {
                if (selectedTerm && term.id !== selectedTerm.id) continue;
                for (const review of term.reviews) {
                    if (rating && review.helpfulRating !== rating) continue;
                    const key = byCourse ? normalizeCourseCode(review.class) : term.id;
                    if (!groups.has(key)) {
                        const label = byCourse ? (key ? getDisplayCourseCode(key) : "Course unspecified") : term.label;
                        groups.set(key, { key, label, entries: [] });
                    }
                    groups.get(key).entries.push({ ...review, termLabel: term.label });
                    total++;
                }
            }
            const ordered = [...groups.values()];
            if (byCourse) ordered.sort((a, b) => {
                if (!a.key || !b.key) return Number(!a.key) - Number(!b.key);
                return a.key.localeCompare(b.key, "en", { numeric: true });
            });
            for (const { key, label, entries } of ordered) {
                const group = document.createElement("div");
                if (byCourse) group.dataset.reviewCourse = key || "";
                else group.dataset.reviewTerm = key;
                const title = document.createElement("strong");
                title.textContent = label;
                group.append(title);
                appendReviewGroup(group, label, entries, byCourse);
                list.append(group);
            }
            count.textContent = rating ? `${total} rated ${rating}/5`
                : selectedTerm ? `${total} · ${selectedTerm.label}` : String(total);
            if (!total) list.textContent = "No matching reviews.";
            list.scrollTop = 0;
        }

        function revealReviews(termId) {
            if (reviews.hidden || panel.hidden || !result) return;
            const group = termId && list.querySelector(`[data-review-term="${termId}"]`);
            if (termId && !group) return;
            for (const node of list.children) node.toggleAttribute("data-selected", node === group);
            list.scrollTop = group ? group.offsetTop : 0;
            const card = container.closest("#sfu-course-hover-card");
            const top = card.getBoundingClientRect().top + (inCoursePanel ? card.querySelector(".sfu-course-hover-header").offsetHeight : 0);
            const bounds = reviews.getBoundingClientRect();
            if (bounds.top < top || bounds.bottom > card.getBoundingClientRect().bottom) {
                card.scrollTop += bounds.top - top - 12;
            }
        }

        function populateScopes() {
            const subjects = new Set();
            const courses = new Set([courseCode]);
            for (const term of window.SFUCourseInsights.summarizeReviewHistory(result.reviews)) {
                for (const review of term.reviews) {
                    const parts = getCourseSubjectAndNumber(review.class);
                    if (!parts) continue;
                    subjects.add(parts.subject);
                    courses.add(parts.normalized);
                }
            }
            for (const [label, values] of [["Subjects", subjects], ["Courses", courses]]) {
                if (!values.size) continue;
                const group = document.createElement("optgroup");
                group.label = label;
                for (const value of [...values].sort()) {
                    group.append(new Option(label === "Subjects" ? value : getDisplayCourseCode(value), value));
                }
                scope.append(group);
            }
            scope.disabled = currentCourse.disabled = false;
        }

        function selectScope() {
            const value = scope.value;
            currentCourse.setAttribute("aria-pressed", String(value === courseCode));
            const source = value ? result.reviews.filter(review => {
                const parts = getCourseSubjectAndNumber(review?.class);
                return parts?.subject === value || parts?.normalized === value;
            }) : result.reviews;
            terms = window.SFUCourseInsights.summarizeReviewHistory(source);
            const partial = !result.complete || terms.reduce((sum, term) => sum + term.count, 0) < source.length;
            caption.textContent = (partial ? "Partial history · " : "") + (terms.length
                ? "RMP reviews by posting semester" : "No dated ratings in the available reviews.");
            renderReviews();
            graph.replaceChildren();
            if (terms.length) {
                const series = terms.map(term => ({
                    ...term, points: [term.average], lineValue: term.average,
                    valueLabel: `${term.average.toFixed(1)}/5 · ${term.count} review${term.count === 1 ? "" : "s"}`
                }));
                renderSemesterChart(graph, series, {
                    label: "Professor ratings by semester", description: "Average RMP rating by review posting semester",
                    previous: { term: series.at(-1).id }, maxValue: 5,
                    onSelect(term) {
                        if (reviews.hidden) return;
                        if (sort.value === "course") {
                            renderReviews(null, term);
                            revealReviews();
                        } else {
                            if (rating) renderReviews();
                            revealReviews(term.id);
                        }
                    },
                    renderDetail(detail, term) {
                        detail.append(term.valueLabel);
                        const previous = series[term.column - 2];
                        if (previous) {
                            const delta = Number((term.average - previous.average).toFixed(1));
                            const change = delta ? (delta > 0 ? "+" : "") + delta.toFixed(1) : "No change";
                            detail.append(` · ${change} vs ${previous.label}`);
                        }
                        onResize();
                    }
                });
            }
            onResize();
        }
        scope.addEventListener("change", selectScope);
        currentCourse.addEventListener("click", () => {
            scope.value = scope.value === courseCode ? "" : courseCode;
            selectScope();
        });
        sort.addEventListener("change", () => {
            const term = selectedTerm;
            renderReviews(rating);
            if (term) revealReviews(term.id);
        });
        clear.addEventListener("click", () => { renderReviews(); list.focus({ preventScroll: true }); });

        function syncBars() {
            for (const button of container.querySelectorAll("[data-review-rating]")) {
                button.hidden = panel.hidden || reviews.hidden || !result;
                button.onclick = () => {
                    if (reviews.hidden || !result) return;
                    renderReviews(Number(button.dataset.reviewRating));
                    revealReviews();
                };
            }
        }
        async function load() {
            if (loading || result || panel.hidden) return;
            loading = true;
            caption.textContent = "Loading reviews…";
            result = await instructorReviewPages(legacyId);
            loading = false;
            if (!panel.isConnected) return;
            if (!result?.complete && !result?.reviews.length) {
                result = null;
                caption.textContent = "Ratings unavailable. ";
                const retry = document.createElement("button");
                retry.type = "button";
                retry.textContent = "Retry";
                retry.addEventListener("click", load);
                caption.append(retry);
                return;
            }
            populateScopes();
            selectScope();
            syncBars();
        }
        function syncLayout() {
            const hidden = (section.dataset.hiddenDetails || "").split(" ");
            history.hidden = hidden.includes("history");
            const wasHidden = reviews.hidden;
            reviews.hidden = hidden.includes("reviews");
            panel.hidden = section.hidden || (history.hidden && reviews.hidden);
            if (wasHidden !== reviews.hidden) renderReviews();
            syncBars();
            if (!panel.hidden && !result && !caption.textContent) load();
        }
        instructorReviewControls.set(container, { syncLayout, syncBars });
        if (section.hasAttribute("data-hidden-details")) syncLayout();
    }

    function appendCurrentInstructor(section, name, item, courseCode, ambiguous) {
        const container = document.createElement("div");
        container.className = "sfu-current-instructor-panel";
        section.append(container);
        const addInsights = (profile) => {
            if (ambiguous) return;
            const onResize = () => {
                const { card, target } = courseHoverState;
                if (card?.contains(container) && !card.hidden && target) positionCourseHoverCard(target, card);
            };
            const legacyId = parseProfessorIdFromUrl(item?.profileUrl || profile?.profileUrl) || profile?.legacyId;
            addProfessorHistory(container, legacyId, courseCode, onResize);
            window.SFUReviewInsights?.mount(container, courseCode, item, profile, onResize);
        };
        const row = createCourseHoverProfessorRow(item || { name }, 0, "Current");
        if (Array.isArray(item?.topTags)) {
            container.appendChild(row);
            addInstructorDistribution(row, item.profileUrl);
            addInsights();
            return;
        }

        // Keep known metrics visible while an older ranking catches up with the profile.
        const pending = document.createElement("div");
        pending.dataset.sfuRmpPlaceholder = "true";
        if (item) {
            pending.className = "sfu-rmp-top-tags";
            pending.innerHTML = skeletonShapes(3);
            row.querySelector(".sfu-course-hover-prof-info").appendChild(pending);
            container.appendChild(row);
        } else {
            pending.innerHTML = professorSkeleton(name, true);
            container.appendChild(pending);
        }

        const request = getProfessorDisplayData(name, courseCode, "overall", { priority: 10 });
        withRmpSkeleton(pending, request).catch(() => null).then((data) => {
            if (!pending.isConnected) return;
            addInsights(data?.professor);
            if (item) {
                pending.remove();
                addInstructorDistribution(row, item.profileUrl || data?.professor?.profileUrl);
                appendProfessorTopTags(row.querySelector(".sfu-course-hover-prof-info"), data?.professor?.topTags);
            } else if (data?.professor) {
                const resolvedRow = createCourseHoverProfessorRow({
                    name,
                    profileUrl: data.professor.profileUrl,
                    topTags: data.professor.topTags,
                    score: scoreFromData(data),
                    rating: data.rating,
                    difficulty: data.difficulty,
                    count: data.count,
                    dataLabel: getCourseDataLabel(data)
                }, 0, "Current");
                pending.replaceWith(resolvedRow);
                addInstructorDistribution(resolvedRow, data.professor.profileUrl);
            } else {
                pending.replaceWith(row);
            }
            if (!courseHoverState.card.hidden) positionCourseHoverCard(courseHoverState.target, courseHoverState.card);
        });
    }

    function renderCourseTeachingScores(section, professors, ranking) {
        const insights = window.SFUCourseInsights;
        if (!insights) return;
        const currentTerm = insights.currentAcademicTerm();
        const selectedCourseTerm = courseHoverState.currentTerm;
        const byTerm = new Map();
        if (selectedCourseTerm) byTerm.set(selectedCourseTerm.id, {
            ...selectedCourseTerm, scheduled: selectedCourseTerm.sortValue > currentTerm.sortValue, instructors: []
        });
        for (const professor of [...professors, ...(ranking?.unassignedHistory || [])]) {
            const terms = [...(professor.terms || []), ...(professor.offeringHistory || []).map(offering => offering.term)];
            const seen = new Set();
            for (const value of terms) {
                const term = insights.parseTerm(value);
                if (!term?.season || seen.has(term.id)) continue;
                seen.add(term.id);
                if (!byTerm.has(term.id)) byTerm.set(term.id, {
                    ...term, scheduled: term.sortValue > currentTerm.sortValue, instructors: []
                });
                if (!professor.historyOnly && !insights.isUnassignedInstructor(professor.name)) {
                    byTerm.get(term.id).instructors.push(professor);
                }
            }
        }
        const terms = [...byTerm.values()].sort((a, b) => a.sortValue - b.sortValue).map(term => {
            const scores = term.instructors.filter(hasCourseProfessorScore).map(item => Number(item.score));
            const points = [...new Set(scores)];
            return {
                ...term,
                points,
                lineValue: scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : null,
                valueLabel: points.length ? points.map(score => `${score}/100`).join(", ") : "No score"
            };
        });
        const previous = readSemesterChartState(section);
        const panel = document.createElement("section");
        panel.className = "sfu-course-teaching-terms sfu-course-teaching-scores";
        panel.setAttribute("aria-label", "Instructor scores by semester");
        panel.innerHTML = `
            <div class="sfu-course-insight-head">
                <div class="sfu-course-insight-heading">
                    <strong>Instructor scores by semester</strong>
                    <span class="sfu-course-insight-source">CourSys</span>
                </div>
            </div>`;
        section.replaceChildren(panel);
        if (!terms.length) {
            panel.insertAdjacentHTML("beforeend", '<div class="sfu-course-hover-empty">No recorded teaching semesters.</div>');
            return;
        }

        panel.insertAdjacentHTML("beforeend", `
            <div class="sfu-cd-distribution-head">
                <strong>Score / 100</strong>
                <span>${ranking?.rankingScope === "course" ? "Course score where available" : "Overall score"}${ranking?.fullData ? "" : " · Partial history"}</span>
            </div>`);
        renderSemesterChart(panel, terms, {
            label: "Instructor scores by CourSys semester",
            description: "The line shows the average instructor score in each semester with scores.",
            previous,
            renderDetail(detail, term) {
                if (term.instructors.length) {
                    detail.append(...term.instructors.map(item => createCourseHoverProfessorRow(item, 0, "Semester")));
                } else {
                    detail.insertAdjacentHTML("beforeend", '<div class="sfu-course-hover-empty">Instructor not recorded</div>');
                }
            }
        });
    }

    function readSemesterChartState(panel) {
        return {
            term: panel.querySelector('.sfu-teaching-score-term[aria-pressed="true"]')?.dataset.term,
            scrollLeft: panel.querySelector(".sfu-teaching-score-scroll")?.scrollLeft,
            view: panel.querySelector(".sfu-teaching-score-chart")?.dataset.view
        };
    }

    function renderSemesterChart(panel, semesterData, { label, description, previous, maxValue = 100, seriesColors, renderDetail, onSelect }) {
        const terms = semesterData.map((term, index) => ({
            ...term,
            column: index + 1,
            shortLabel: `${term.label.slice(0, 2)} ${String(term.year).slice(-2)}`
        }));
        const fitAll = previous.view ? previous.view === "fit" : terms.length <= 3;
        const selected = terms.find(term => term.id === previous.term)
            || terms.find(term => term.id === courseHoverState.currentTerm?.id)
            || terms.findLast(term => !term.scheduled)
            || terms.at(-1);
        const fitLabels = terms.length <= 3 ? terms : [terms[0], terms.at(-1)];
        const percent = value => 100 * value / maxValue;
        const paths = (seriesColors || ["currentColor"]).map((color, seriesIndex) => {
            const linePoints = terms.map(term => ({
                x: term.column - 0.5,
                value: seriesColors ? term.points[seriesIndex] : term.lineValue
            })).filter(point => point.value != null).map(point => ({ x: point.x, y: 100 - percent(point.value) }));
            const linePath = linePoints.map(({ x, y }, index) => {
                const previousPoint = linePoints[index - 1];
                if (!previousPoint || (seriesColors && x - previousPoint.x > 1)) return `M ${x} ${y}`;
                // Horizontal tangents keep the curve between adjacent values.
                const midpoint = (previousPoint.x + x) / 2;
                return `C ${midpoint} ${previousPoint.y} ${midpoint} ${y} ${x} ${y}`;
            }).join(" ");
            return linePoints.length > 1 ? `<path d="${linePath}" fill="none" stroke="${color}" stroke-width="1.5"
                vector-effect="non-scaling-stroke" stroke-linecap="round"/>` : "";
        }).join("");
        panel.insertAdjacentHTML("beforeend", `
            <div class="sfu-course-hover-rank-switch sfu-teaching-score-view" role="group" aria-label="Chart view">
                <button type="button" data-view="scroll">Scroll</button>
                <button type="button" data-view="fit">Fit all</button>
            </div>
            <div class="sfu-teaching-score-chart" role="group" aria-label="${escapeHtmlAttribute(label)}"
                aria-description="${escapeHtmlAttribute(description)}">
                <div class="sfu-teaching-score-axis" aria-hidden="true"><span>${maxValue.toLocaleString("en-CA")}</span><span>${(maxValue / 2).toLocaleString("en-CA")}</span><span>0</span></div>
                <div class="sfu-teaching-score-scroll">
                    <div class="sfu-teaching-score-plot" style="--terms: ${terms.length}">
                        ${paths ? `<svg class="sfu-teaching-score-line" viewBox="0 0 ${terms.length} 100" preserveAspectRatio="none" aria-hidden="true">
                            ${paths}
                        </svg>` : ""}
                        ${terms.map(term => {
                            const termLabel = `${term.label}${term.scheduled ? " · Scheduled" : ""} · ${term.valueLabel}`;
                            return `<button type="button" class="sfu-teaching-score-term" data-term="${term.id}"
                                style="grid-column: ${term.column}" aria-label="${escapeHtmlAttribute(termLabel)}" aria-pressed="false">
                                ${term.points.map((value, index) => value == null ? "" : `<span class="sfu-teaching-score-dot" aria-hidden="true" style="bottom: ${percent(value)}%;${seriesColors ? `background: ${seriesColors[index]}` : ""}"></span>`).join("")}
                                <span class="sfu-teaching-score-label" aria-hidden="true">${escapeHtml(term.shortLabel)}</span>
                            </button>`;
                        }).join("")}
                    </div>
                    <div class="sfu-teaching-score-range" aria-hidden="true">
                        ${fitLabels.map(term => {
                            const position = 100 * (term.column - 0.5) / terms.length;
                            return `<span style="--term-position: ${position}%">${escapeHtml(term.shortLabel)}</span>`;
                        }).join("")}
                    </div>
                </div>
            </div>
            <div class="sfu-teaching-score-detail" aria-live="polite"></div>`);
        const chart = panel.querySelector(".sfu-teaching-score-chart");
        const plot = panel.querySelector(".sfu-teaching-score-plot");
        const scroll = plot.parentElement;
        const views = panel.querySelector(".sfu-teaching-score-view");
        const detail = panel.querySelector(".sfu-teaching-score-detail");
        function select(term, button) {
            plot.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
            button.setAttribute("aria-pressed", "true");
            detail.innerHTML = `<strong>${escapeHtml(term.label)}${term.scheduled ? " · Scheduled" : ""}</strong>`;
            renderDetail(detail, term);
        }
        function setView(view) {
            chart.dataset.view = view;
            views.querySelectorAll("button").forEach(button => {
                const active = button.dataset.view === view;
                button.classList.toggle("active", active);
                button.setAttribute("aria-pressed", String(active));
            });
        }
        function centerSelectedTerm() {
            const activeTerm = plot.querySelector('[aria-pressed="true"]');
            scroll.scrollLeft = activeTerm.offsetLeft + (activeTerm.offsetWidth - scroll.clientWidth) / 2;
        }
        views.addEventListener("click", event => {
            const button = event.target.closest("button");
            if (!button || button.dataset.view === chart.dataset.view) return;
            setView(button.dataset.view);
            if (button.dataset.view === "scroll") centerSelectedTerm();
        });
        plot.addEventListener("click", event => {
            const button = event.target.closest(".sfu-teaching-score-term");
            if (!button) return;
            const term = terms.find(term => term.id === button.dataset.term);
            select(term, button);
            if (chart.dataset.view === "scroll") {
                const left = button.offsetLeft - scroll.scrollLeft;
                if (left < 0) scroll.scrollLeft += left;
                else if (left + button.offsetWidth > scroll.clientWidth) {
                    scroll.scrollLeft += left + button.offsetWidth - scroll.clientWidth;
                }
            }
            onSelect?.(term);
        });
        setView(fitAll ? "fit" : "scroll");
        select(selected, plot.querySelector(`[data-term="${selected.id}"]`));
        if (!fitAll) {
            window.requestAnimationFrame(() => {
                if (chart.dataset.view !== "scroll") return;
                if (previous.scrollLeft == null || selected.id !== previous.term) centerSelectedTerm();
                else scroll.scrollLeft = previous.scrollLeft;
            });
        }
    }

    function renderRankingLists(rankings, ranking, limit) {
        rankings.dataset.limit = String(limit);
        rankings.querySelector(":scope > .sfu-course-hover-sections, :scope > .sfu-course-hover-empty")?.remove();
        const professors = Array.isArray(ranking?.professors) ? ranking.professors : [];
        const summaryProfessors = loadSettings().courseRankHideUnrated ? professors.filter(hasCourseProfessorScore) : professors;
        const { best, worst } = getNonOverlappingCourseRankingSlices(summaryProfessors, limit);
        const chance = calculateCourseTeacherChance(professors);
        if (best.length) {
            const sections = document.createElement("div");
            sections.className = "sfu-course-hover-sections";
            const bestSection = document.createElement("div");
            bestSection.className = "sfu-course-hover-section";
            bestSection.innerHTML = `<div class="sfu-course-hover-section-title">Top ${best.length}</div>`;
            appendCourseHoverChance(bestSection, chance, "good", ranking?.fullData);
            if (!worst.length) appendCourseHoverChance(bestSection, chance, "bad", ranking?.fullData);
            best.forEach((item, index) => bestSection.appendChild(createCourseHoverProfessorRow(item, index + 1, "Best")));
            sections.appendChild(bestSection);

            if (worst.length) {
                const worstSection = document.createElement("div");
                worstSection.className = "sfu-course-hover-section";
                worstSection.innerHTML = `<div class="sfu-course-hover-section-title worst">Bottom ${worst.length}</div>`;
                appendCourseHoverChance(worstSection, chance, "bad", ranking?.fullData);
                worst.forEach((item, index) => worstSection.appendChild(createCourseHoverProfessorRow(item, index + 1, "Worst")));
                sections.appendChild(worstSection);
            }
            rankings.appendChild(sections);
        } else {
            const empty = document.createElement("div");
            empty.className = "sfu-course-hover-empty";
            empty.textContent = professors.length ? "No professors with a score to rank." : "No reliable professor ranking found for this course yet.";
            rankings.appendChild(empty);
        }
    }

    function renderCourseHoverRanking(card, courseCode, ranking, keepFrame = false) {
        const settings = loadSettings();
        const body = card.querySelector(".sfu-course-card-body");
        const limit = (layoutDrafts.get(body) || courseHoverState.layout).topCount;
        const normalized = normalizeCourseCode(courseCode) || courseCode;
        const pretty = getDisplayCourseCode(courseCode);
        const professors = Array.isArray(ranking?.professors) ? ranking.professors : [];
        appendActionLog("courseRanking.renderMenu", {
            course: pretty,
            scope: ranking?.rankingScope || settings.courseRankScope || "overall",
            totalProfessors: professors.length,
            summaryLimit: limit,
            fullListShown: "collapsed-by-default",
            historicalPanelInitiallyOpen: false,
            source: ranking?.source || "unknown",
            fullData: Boolean(ranking?.fullData),
            sortScore: calculateCourseRankingSortScore(professors)
        }, "info", "courseRanking");

        const loading = body.querySelector(":scope > .sfu-rmp-ranking-skeleton");
        if (loading) {
            const close = card.querySelector("[data-sfu-course-card-close]");
            const actions = document.createElement("div");
            actions.className = "sfu-course-hover-actions";
            actions.innerHTML = `
                <div class="sfu-course-hover-count"></div>
                <button type="button" class="sfu-course-hover-close sfu-course-layout-edit" aria-label="Customize course card" title="Customize course card" aria-expanded="false">✎</button>
            `;
            if (inCoursePanel) {
                const menu = document.createElement("select");
                menu.className = "course-section-menu";
                menu.setAttribute("aria-label", "Jump to course section");
                actions.prepend(menu);
                actions.querySelector(".sfu-course-layout-edit").innerHTML =
                    '<svg width="17" height="17" aria-hidden="true"><use href="ui/tool-icons.svg#settings"/></svg>';
            }
            close.before(actions);
            actions.appendChild(close);
            const editButton = actions.querySelector(".sfu-course-layout-edit");
            editButton.addEventListener("click", () => openCourseCardLayoutEditor(editButton, body));
            loading.remove();
        }
        const count = card.querySelector(".sfu-course-hover-count");
        if (count) {
            if (inCoursePanel) {
                const kicker = card.querySelector(".sfu-course-hover-kicker");
                kicker.textContent = professors.length
                    ? `${professors.length} instructor${professors.length === 1 ? "" : "s"}` : "Course details";
            }
            count.textContent = String(professors.length);
            count.setAttribute("aria-label", professors.length + " unique instructors found");
            count.title = professors.length + " unique instructors found in CourSys history for this course.";
        }

        function section(id) {
            let element = body.querySelector(`[data-course-card-section="${id}"]`);
            if (!element) {
                element = document.createElement("div");
                element.dataset.courseCardSection = id;
                body.appendChild(element);
            }
            return element;
        }

        const planner = section("planner");
        if (!planner.firstElementChild) renderCoursePlan(planner, normalized);
        const instructor = section("current");
        const currentNames = courseHoverState.currentInstructorNames;
        if (currentNames.length) {
            const currentSection = document.createElement("div");
            currentSection.className = "sfu-course-hover-section current-section";
            currentSection.innerHTML = `<div class="sfu-course-hover-section-title current">Current section${currentNames.length > 1 ? " instructors" : " instructor"}</div>`;
            instructor.replaceChildren(currentSection);
            const shown = new Set();
            for (const name of currentNames) {
                const matches = professors.filter((entry) => rankedProfessorMatchesName(name, entry));
                const item = matches[0];
                if (shown.has(item || name)) continue;
                shown.add(item || name);
                appendCurrentInstructor(currentSection, name, item, normalized, matches.length > 1);
            }
        } else {
            instructor.replaceChildren();
            renderCourseInstructorForecast(instructor, normalized, ranking);
        }

        const scope = ranking?.rankingScope || settings.courseRankScope;
        const rankScope = section("rankScope");
        if (rankScope.firstElementChild) {
            updateRankScopeButtons(rankScope, scope);
        } else {
            renderCourseHoverToolbar(rankScope, scope);
        }
        const rankings = section("rankings");
        rankings.replaceChildren();
        rankings.dataset.loadedScope = scope;

        renderRankingLists(rankings, ranking, limit);

        if (!keepFrame) renderCourseDiggersStatsSection(section("coursediggers"), normalized, ranking?.courseDiggersStats);
        const offerings = section("offerings");
        offerings.replaceChildren();
        const capacity = section("capacity");
        if (!capacity.firstElementChild) {
            capacity.appendChild(createCourseCapacityPanel(normalized, courseHoverState.currentCampus));
        }
        renderCourseTeachingTerms(offerings, [...professors, ...(ranking?.unassignedHistory || [])], normalized, capacitySectionsByPanel.get(capacity.firstElementChild));
        renderCourseTeachingScores(section("teachingScores"), professors, ranking);

        if (!professors.length) {
            body.querySelector('[data-course-card-section="teachers"]')?.remove();
            applyCourseCardLayout(body, layoutDrafts.get(body) || courseHoverState.layout);
            return;
        }

        const historyCard = document.createElement("div");
        historyCard.className = "sfu-course-hover-history-card";
        historyCard.dataset.expanded = "false";
        historyCard.dataset.totalProfessors = String(professors.length);

        const historySummary = document.createElement("div");
        historySummary.className = "sfu-course-hover-history-summary";
        historySummary.innerHTML = `
            <div class="sfu-course-hover-history-min">
                <div class="sfu-course-hover-history-title-row">
                    <div class="sfu-course-hover-history-title">Historical teachers</div>
                    <span class="sfu-course-hover-history-badge">${escapeHtml(professors.length)} found</span>
                </div>
            </div>
        `;

        const historyToggle = document.createElement("button");
        historyToggle.type = "button";
        historyToggle.className = "sfu-course-hover-history-toggle";
        historyToggle.dataset.sfuCourseHistoryToggle = "true";
        historyToggle.setAttribute("aria-expanded", "false");
        historyToggle.textContent = "Show list";
        historySummary.appendChild(historyToggle);
        historyCard.appendChild(historySummary);

        const historyPanel = document.createElement("div");
        historyPanel.className = "sfu-course-hover-section sfu-course-hover-all-section sfu-course-hover-history-panel";
        historyPanel.hidden = true;
        historyPanel.dataset.sortMode = "rating";

        const historyPanelHeader = document.createElement("div");
        historyPanelHeader.className = "sfu-course-hover-history-panel-header";
        historyPanelHeader.innerHTML = `
            <div class="sfu-course-hover-section-title all">Teachers</div>
            <div class="sfu-course-hover-history-sort" role="group" aria-label="Sort historical teachers">
                <button type="button" class="active" data-sfu-course-history-sort="rating" aria-pressed="true" title="Sort by SFU Helper professor score out of 100">Rating</button>
                <button type="button" data-sfu-course-history-sort="taught" aria-pressed="false" title="Sort by how many times they taught this course">Times taught</button>
                <button type="button" data-sfu-course-history-sort="reviews" aria-pressed="false" title="Sort by number of RMP reviews">Reviews</button>
            </div>
        `;
        historyPanel.appendChild(historyPanelHeader);

        const historyList = document.createElement("div");
        historyList.className = "sfu-course-hover-history-list";
        getSortedCourseHoverHistoryProfessors(professors, "rating").forEach((item, index) => {
            historyList.appendChild(setCourseHoverHistoryRowData(createCourseHoverProfessorRow(item, index + 1, "All"), item));
        });
        historyPanel.appendChild(historyList);
        historyCard.appendChild(historyPanel);
        section("teachers").replaceChildren(historyCard);
        applyCourseCardLayout(body, layoutDrafts.get(body) || courseHoverState.layout);

    }

    function runCourseHoverPrefetchQueue() {
        const state = courseHoverPrefetchState;
        if (state.timer) {
            window.clearTimeout(state.timer);
            state.timer = null;
        }

        while (state.active < state.concurrency && state.queue.length) {
            const courseCode = state.queue.shift();
            state.active += 1;
            fetchCoursysInstructorRows(courseCode, {
                fullTimeoutMs: 12000,
                highPriority: false,
                reliableScan: false
            }).then((result) => {
                if (!result || !result.full) state.seen.delete(courseCode);
            }).catch(() => {
                state.seen.delete(courseCode);
            }).finally(() => {
                state.active -= 1;
                if (state.queue.length) runCourseHoverPrefetchQueue();
            });
        }
    }

    function scheduleCourseHoverPrefetch(courseCode) {
        const settings = loadSettings();
        if (!settings.helperEnabled || !settings.courseHoverEnabled || !isRmpEnabledForCurrentPage()) return;

        // Prefetch only on the CourSys table, where the page is already a course-history page.
        // On goSFU Course Cart / mySchedule, eager full-history requests overloaded CourSys and
        // made the R menu fall back to partial page data. Those pages now fetch full data on click.
        if (!getCourSysTable()) return;

        const normalized = normalizeCourseCode(courseCode);
        if (!normalized) return;
        if (courseHoverPrefetchState.seen.has(normalized)) return;
        if (courseHoverPrefetchState.seen.size >= courseHoverPrefetchState.maxCourses) return;

        courseHoverPrefetchState.seen.add(normalized);
        courseHoverPrefetchState.queue.push(normalized);

        if (!courseHoverPrefetchState.timer) {
            courseHoverPrefetchState.timer = window.setTimeout(runCourseHoverPrefetchQueue, 140);
        }
    }

    async function showCourseHoverCard(target, courseCode) {
        const settings = loadSettings();
        if (!settings.helperEnabled || !settings.courseHoverEnabled || !isRmpEnabledForCurrentPage()) return;
        const normalized = normalizeCourseCode(courseCode);
        if (!normalized) return;

        const card = ensureCourseHoverCard();
        const requestId = (courseHoverState.requestId || 0) + 1;
        courseHoverState.requestId = requestId;
        courseHoverState.target = target;
        courseHoverState.currentCourseCode = normalized;
        const { term, campus } = getCourseRankingSectionContext(target);
        courseHoverState.currentTerm = term;
        courseHoverState.currentCampus = campus;
        courseHoverState.currentInstructorNames = panelSelection?.instructors ?? getCourseRankingCurrentInstructorNames(target, normalized);
        courseHoverState.ranking = null;
        const loading = renderCourseHoverLoading(card, normalized);
        card.scrollTop = 0;
        applyTheme();
        positionCourseHoverCard(target, card);
        card.focus({ preventScroll: true });
        appendActionLog("courseRanking.open", { course: getDisplayCourseCode(normalized), scope: settings.courseRankScope });

        try {
            const courseDiggersPromise = withTimeout(getCourseDiggersStats(normalized), 15000, null);
            const [ranking, layout] = await withRmpSkeleton(loading, Promise.all([
                getCourseProfessorRankings(normalized, { highPriority: true, onStage: rankingStage(loading) }),
                loadCourseCardLayout().then(layout => {
                    const planner = document.createElement("div");
                    planner.dataset.courseCardSection = "planner";
                    planner.hidden = layout.hidden.includes("planner");
                    renderCoursePlan(planner, normalized);
                    const tree = document.createElement("div");
                    tree.dataset.courseCardSection = "prerequisiteTree";
                    tree.hidden = layout.hidden.includes("prerequisiteTree");
                    window.SFUPrerequisiteTree?.mount(tree, normalized, loadSettings, code =>
                        withTimeout(getCoursePrerequisites(code, target), 20000, { text: "" }));
                    // Keep the early panels in their final relative order so ranking updates preserve focus.
                    if (layout.order.indexOf("planner") < layout.order.indexOf("prerequisiteTree")) {
                        loading.before(planner, tree);
                    } else {
                        loading.before(tree, planner);
                    }
                    loading.dataset.limit = String(layout.topCount);
                    const grid = loading.querySelector(".sfu-loading-grid");
                    for (const id of layout.order) {
                        const panel = grid.querySelector(`[data-loading-section="${id}"]`);
                        if (!panel) continue;
                        panel.hidden = layout.hidden.includes(id);
                        grid.append(panel);
                    }
                    return layout;
                })
            ]), RMP_RANKING_DISPLAY_TIMEOUT_MS);
            if (courseHoverState.requestId !== requestId || courseHoverState.currentCourseCode !== normalized || courseHoverState.target !== target) return;
            courseHoverState.ranking = ranking;
            courseHoverState.layout = layout;
            renderCourseHoverRanking(card, normalized, ranking);
            positionCourseHoverCard(target, card);
            refreshCourseProfessorHighlightsOnPage();
            courseDiggersPromise.then((stats) => {
                if (courseHoverState.requestId !== requestId || courseHoverState.currentCourseCode !== normalized || courseHoverState.target !== target) return;
                if (courseHoverState.ranking) courseHoverState.ranking.courseDiggersStats = stats;
                updateCourseDiggersStatsSection(card, normalized, stats);
                positionCourseHoverCard(target, card);
            });
        } catch {
            if (courseHoverState.requestId !== requestId || courseHoverState.currentCourseCode !== normalized || courseHoverState.target !== target) return;
            const error = document.createElement("div");
            error.className = "sfu-course-hover-subtitle";
            error.textContent = "Could not load CourSys/RMP rankings.";
            if (loading.isConnected) loading.replaceWith(error);
            else card.querySelector(".sfu-course-card-body")?.appendChild(error);
            positionCourseHoverCard(target, card);
        }
    }

    function showCourseRankingCardFromClick(target, courseCode) {
        const course = normalizeCourseCode(courseCode);
        if (!course || !target) return;
        const { term, campus } = getCourseRankingSectionContext(target);
        const calendar = location.pathname.match(/calendar\/(\d{4})\/(spring|summer|fall)/i);
        sendRuntimeMessageCompat({
            type: "SFU_OPEN_COURSE_PANEL", course, campus,
            term: term || (calendar ? window.SFUCourseInsights?.parseTerm(calendar[1] + " " + calendar[2]) : null),
            instructors: getCourseRankingCurrentInstructorNames(target, course),
            siteKey: getCurrentRmpSiteInfo()?.key
        }, response => {
            if (!response?.ok && target.isConnected) showInlineCourseCard(target, course);
        });
    }

    function showInlineCourseCard(target, courseCode) {
        const normalized = normalizeCourseCode(courseCode);
        if (!normalized || !target) return;
        const card = ensureCourseHoverCard();
        if (!card.hidden && courseHoverState.currentCourseCode === normalized && courseHoverState.target === target) {
            appendActionLog("courseRanking.close", { course: getDisplayCourseCode(normalized) });
            hideCourseHoverCard();
            return;
        }
        showCourseHoverCard(target, normalized);
    }

    function hasAdjacentCourseRankPill(target) {
        if (!target) return false;
        if (target.querySelector?.(".sfu-course-r-pill")) return true;
        let node = target.nextElementSibling;
        let hops = 0;
        while (node && hops < 5) {
            if (node.classList?.contains("sfu-course-r-pill")) return true;
            if (!node.classList?.contains("sfu-cd-pill") && !node.classList?.contains("sfu-course-r-pill")) break;
            node = node.nextElementSibling;
            hops += 1;
        }
        return false;
    }

    const prerequisiteRequests = new Map();
    let prerequisiteActive = 0;
    const prerequisiteQueue = [];
    function runPrerequisiteQueue() {
        while (prerequisiteActive < 3 && prerequisiteQueue.length) {
            const task = prerequisiteQueue.shift(); prerequisiteActive++;
            task().finally(() => { prerequisiteActive--; runPrerequisiteQueue(); });
        }
    }
    function getCoursePrerequisites(course, target) {
        const period = location.href.match(/calendar\/(\d{4})\/(spring|summer|fall)/);
        const context = getCourseRankingSectionContext(target).term;
        const now = new Date(), year = period?.[1] || context?.year || now.getFullYear(), term = period?.[2] || context?.season || (now.getMonth()<4?'spring':now.getMonth()<8?'summer':'fall');
        const key = `${year}/${term}/${course}`;
        if (!prerequisiteRequests.has(key)) prerequisiteRequests.set(key, new Promise(resolve => {
            prerequisiteQueue.push(async () => {
                const parts = course.match(/^([A-Z]+)(\d{3}[A-Z]?|X99)$/);
                if (!parts) { resolve({text:'',url:''}); return; }
                const url = `https://www.sfu.ca/students/calendar/${year}/${String(term).toLowerCase()}/courses/${parts[1].toLowerCase()}/${parts[2].toLowerCase()}.html`;
                try {
                    const html = await requestText(url);
                    const doc = new DOMParser().parseFromString(html, 'text/html');
                    const root = doc.querySelector('section.main, main, .main');
                    const heading = root?.querySelector('h1');
                    if (!heading || !normalizeCourseCode(heading.textContent)?.includes(course)) throw new Error('Course mismatch');
                    const paragraphs = [...root.querySelectorAll('p')].filter(p=>!p.closest('.course-sections'));
                    const text = paragraphs.map(p=>cleanText(p.textContent)).find(t=>/\bPrerequisites?\s*:/i.test(t));
                    const prerequisite = text?.match(/\bPrerequisites?\s*:\s*([\s\S]*)/i)?.[1] || '';
                    const extra = paragraphs.map(p=>cleanText(p.textContent)).filter(t=>/^(?:Corequisites?|Students (?:with credit|may not|must)|Enrollment|Enrolment|Restricted)/i.test(t)).join(' and ');
                    resolve({text:[prerequisite,extra].filter(Boolean).join(' and ') || 'None',url});
                } catch { resolve({text:'',url}); }
            });
            runPrerequisiteQueue();
        }));
        return prerequisiteRequests.get(key);
    }
    function prerequisiteLabel(state) { return {met:'Prerequisites met',unmet:'Prerequisites not met',unknown:'Prerequisites need review'}[state]; }
    function paintPrerequisiteBadge(pill, result) {
        if (!pill.isConnected) return;
        let badge = pill.querySelector('.sfu-prerequisite-badge');
        if (!badge) { badge=document.createElement('span'); badge.className='sfu-prerequisite-badge'; pill.appendChild(badge); }
        badge.textContent = {met:'✓',unmet:'×',unknown:'?'}[result.state];
        badge.dataset.state=result.state; badge.setAttribute('aria-hidden','true');
        pill.setAttribute('aria-label', `Open professor ranking. ${prerequisiteLabel(result.state)}`);
    }
    function attachPrerequisiteStatus(pill, course) {
        const start=()=>getCoursePrerequisites(course, pill).then(data=>paintPrerequisiteBadge(pill,window.SFUPrerequisites.evaluate(data.text,loadSettings())));
        const badge=document.createElement('span');badge.className='sfu-prerequisite-badge';badge.textContent='?';badge.dataset.state='unknown';badge.setAttribute('aria-hidden','true');pill.appendChild(badge);
        if (window.IntersectionObserver) {
            const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){observer.disconnect();start();}});
            observer.observe(pill);
        } else start();
    }
    async function updateCoursePrerequisiteSummary(card, course) {
        const slot=card.querySelector('[data-sfu-prerequisite-summary]');
        if (!slot) return;
        globalThis.sfuThinkingState?.(slot.querySelector(".sfu-prerequisite-stage"), "Checking prerequisites…");
        const data = await withTimeout(getCoursePrerequisites(course, courseHoverState.target), 20000, { text: "", url: "" });
        if (!slot.isConnected || courseHoverState.currentCourseCode!==course) return;
        const result=window.SFUPrerequisites.evaluate(data.text,loadSettings());
        slot.dataset.state=result.state;
        const heading=document.createElement('strong');heading.textContent=`${{met:'✓',unmet:'×',unknown:'?'}[result.state]} ${prerequisiteLabel(result.state)}`;slot.replaceChildren(heading);
        const sentence=document.createElement('p');sentence.className='sfu-prerequisite-sentence';
        const text = data.url ? document.createElement("a") : sentence;
        if (data.url) {
            text.href = data.url;
            text.target = "_blank";
            text.rel = "noopener";
            text.className = "sfu-prerequisite-source";
            text.title = "Open prerequisites in the SFU Calendar";
        }
        const segments=result.segments?.length?result.segments:[{text:'Official prerequisite information could not be verified.',state:'unknown'}];
        for(const segment of segments){
            const span=document.createElement('span');span.textContent=segment.text;span.dataset.state=segment.state;
            span.className='sfu-prerequisite-condition';
            if (segment.note) span.title = prerequisiteLabel(segment.state) || "Verify requirement";
            text.appendChild(span);
        }
        if (data.url) {
            const arrow = document.createElement("span");
            arrow.className = "sfu-prerequisite-source-arrow";
            arrow.setAttribute("aria-hidden", "true");
            arrow.textContent = "\u00a0↗";
            text.appendChild(arrow);
            sentence.appendChild(text);
        }
        slot.appendChild(sentence);
        document.querySelectorAll('.sfu-course-r-pill').forEach(pill=>{if(pill.dataset.sfuCourseRankCourse===course)getCoursePrerequisites(course,pill).then(own=>paintPrerequisiteBadge(pill,window.SFUPrerequisites.evaluate(own.text,loadSettings())));});
    }

    function createCourseRankPill(courseCode, options = {}) {
        const normalized = normalizeCourseCode(courseCode);
        const pretty = prettyCourseCodeForDisplay(normalized || courseCode);
        const pill = document.createElement("button");
        pill.type = "button";
        pill.className = `sfu-course-r-pill${options.compact ? " compact" : ""}`;
        lockHelperPillPaint(pill);
        pill.dataset.sfuCourseRankCourse = normalized || compactCourseCode(courseCode);
        pill.textContent = "R";
        attachPrerequisiteStatus(pill, normalized);
        pill.title = `Open best/worst professor ranking for ${pretty}`;
        pill.setAttribute("aria-label", `Open best/worst professor ranking for ${pretty}`);
        const warmCourseHistory = () => scheduleCourseHoverPrefetch(normalized);
        pill.addEventListener("pointerenter", warmCourseHistory, { passive: true });
        pill.addEventListener("focus", warmCourseHistory);
        pill.addEventListener("pointerdown", warmCourseHistory, { passive: true });
        pill.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (typeof event.stopImmediatePropagation === "function") event.stopImmediatePropagation();
            showCourseRankingCardFromClick(pill, pill.dataset.sfuCourseRankCourse || courseCode);
        });
        return pill;
    }

    function findAdjacentCourseActionPill(target, className) {
        if (!target) return null;
        const own = target.querySelector?.(`.${className}`);
        if (own) return own;
        let node = target.nextElementSibling;
        let hops = 0;
        while (node && hops < 8) {
            if (node.classList?.contains(className)) return node;
            if (!node.classList?.contains("sfu-cd-pill") && !node.classList?.contains("sfu-course-r-pill")) break;
            node = node.nextElementSibling;
            hops += 1;
        }
        return null;
    }

    function insertCourseRankPill(target, pill, isAnchor) {
        const cdPill = findAdjacentCourseActionPill(target, "sfu-cd-pill");
        if (isAnchor) {
            if (cdPill && cdPill.parentNode === target.parentNode) {
                cdPill.before(pill, document.createTextNode(" "));
            } else {
                target.after(document.createTextNode(" "), pill);
            }
            return;
        }

        if (cdPill && cdPill.parentNode === target) {
            cdPill.before(pill, document.createTextNode(" "));
        } else {
            target.appendChild(document.createTextNode(" "));
            target.appendChild(pill);
        }
    }

    function attachCourseHoverTarget(target, courseCode, options = {}) {
        const settings = loadSettings();
        if (!isRmpEnabledForCurrentPage()) return false;
        if (!settings.courseHoverEnabled || !target || !courseCode) return false;
        if (target.closest?.(".sfu-taken-course-hidden") || isTakenCourseHidden(courseCode, settings)) return false;
        const normalized = normalizeCourseCode(courseCode);
        if (!normalized) return false;

        target.classList.remove("sfu-course-hover-target");
        target.classList.add("sfu-course-r-target");
        target.dataset.sfuCourseRankCourse = normalized;

        if (hasAdjacentCourseRankPill(target)) return true;

        const pill = createCourseRankPill(normalized, options);
        const isAnchor = target.matches?.("a");
        insertCourseRankPill(target, pill, isAnchor);
        return true;
    }

    function removeCourseHoverTargets() {
        hideCourseHoverCard();
        document.querySelectorAll(".sfu-course-r-pill").forEach((pill) => {
            const prev = pill.previousSibling;
            if (prev && prev.nodeType === Node.TEXT_NODE && /^\s*$/.test(prev.textContent || "")) {
                prev.remove();
            }
            pill.remove();
        });
        document.querySelectorAll(".sfu-course-hover-target, .sfu-course-r-target").forEach((target) => {
            target.classList.remove("sfu-course-hover-target", "sfu-course-r-target");
            if (target.dataset) {
                delete target.dataset.sfuCourseHoverCourse;
                delete target.dataset.sfuCourseHoverBound;
                delete target.dataset.sfuCourseRankCourse;
            }
        });
    }

    function processCourseHoverTargets() {
        const settings = loadSettings();
        if (!settings.helperEnabled || !settings.courseHoverEnabled || !isRmpEnabledForCurrentPage()) {
            removeCourseHoverTargets();
            return 0;
        }

        let count = 0;
        const add = (target, courseCode, options = {}) => {
            if (attachCourseHoverTarget(target, courseCode, options)) count += 1;
        };

        const courSysTable = getCourSysTable();
        if (courSysTable) {
            const courseIndex = getCourseColumnIndex();
            if (courseIndex >= 0) {
                Array.from(courSysTable.querySelectorAll("tbody tr")).forEach((row) => {
                    const cells = Array.from(row.querySelectorAll("td"));
                    const courseCode = getCourseCodeFromText(cells[courseIndex]?.textContent || "");
                    add(cells[courseIndex], courseCode);
                });
            }
        }

        getPeopleSoftExplicitRows().forEach((row) => {
            const target = getPeopleSoftClassTargetFromRow(row);
            add(target, getCourseCodeFromText(target?.textContent || ""), { compact: true });
        });

        getPeopleSoftCourseCartTables().forEach((table) => {
            const classIndex = getColumnIndexByHeaderTextForTable(table, ["class"]);
            if (classIndex < 0) return;
            getDirectTableRows(table).forEach((row) => {
                const cells = getDirectRowCells(row);
                const target = getPeopleSoftClassTargetFromRow(row) || cells[classIndex];
                add(target, getCourseCodeFromText(target?.textContent || ""), { compact: true });
            });
        });

        getMyScheduleCourseBoxes().forEach((box) => {
            const header = getMyScheduleCourseHeaderTarget(box);
            add(header, getCourseCodeFromMyScheduleBox(box), { compact: true });
        });

        if (location.hostname === "www.sfu.ca") {
            const calendarCourseSmall = document.querySelector("h1 small.course_number");
            if (calendarCourseSmall) add(calendarCourseSmall, getCourseCodeFromCalendarPage());

            document.querySelectorAll("h2 a[href*='/courses/'], h3 a[href*='/courses/'], h4 a[href*='/courses/']").forEach((el) => {
                if (isSfuCalendarCourseListingAnchor(el)) {
                    add(el, getSfuCalendarCourseCodeFromHref(el.getAttribute("href")) || getCourseCodeFromText(el.textContent || ""));
                }
            });

            document.querySelectorAll(".course a.course-link, a.course-link").forEach((el) => {
                const courseCode = getCourseCodeFromText(el.textContent || "") || getSfuCalendarCourseCodeFromHref(el.getAttribute("href"));
                if (courseCode) add(el, courseCode);
            });

            const outlineCourse = getCourseCodeFromOutlinePage();
            const isSfuOutlinePage = Boolean(document.querySelector("#course-outline-details")) || /\/outlines\.html/i.test(location.pathname);
            if (outlineCourse && isSfuOutlinePage) {
                add(
                    document.querySelector("#course-outline-details .custom-header #name") ||
                    document.querySelector("#course-outline-details #name") ||
                    document.querySelector("#name") ||
                    document.querySelector("h1"),
                    outlineCourse
                );
            }
        }

        return count;
    }

    function getCourseCodeFromCalendarPage() {
        const small = document.querySelector("h1 small.course_number");
        if (small) {
            const text = cleanText(small.textContent);
            const subjectMatch = text.match(/\b([A-Z]{2,5})\b/i);
            const numberMatch = text.match(/\b([0-9]{3}[A-Z]?)\b/i);

            if (subjectMatch && numberMatch) {
                return `${subjectMatch[1].toUpperCase()} ${numberMatch[1].toUpperCase()}`;
            }
        }

        const breadcrumb = cleanText(document.querySelector(".breadcrumb")?.textContent || "");
        return getCourseCodeFromText(breadcrumb || document.title);
    }

    function getCourseCodeFromCalendarTable(table) {
        const courseContainer = table.closest(".course");
        const courseLinkText = cleanText(courseContainer?.querySelector(".course-link")?.textContent || "");
        return getCourseCodeFromText(courseLinkText) || getCourseCodeFromCalendarPage();
    }

    function getInstructorColumnIndexForTable(table) {
        const headers = Array.from(table.querySelectorAll("tr:first-child th, thead th"));
        return headers.findIndex((th) => cleanText(th.textContent).toLowerCase().includes("instructor"));
    }

    function processCalendarInstructorCell(cell, courseCode) {
        if (!cell) return false;

        if (!cell.dataset.sfuRmpOriginalText) {
            cell.dataset.sfuRmpOriginalText = getInstructorTextFromCell(cell);
        }

        cell.dataset.sfuRmpCourseCode = normalizeCourseCode(courseCode) || courseCode || "";

        if (cell.dataset.sfuRmpProcessed === "true") return true;

        const instructors = splitInstructorCellText(cell.dataset.sfuRmpOriginalText);
        if (!instructors.length) return false;

        cell.dataset.sfuRmpProcessed = "true";
        cell.classList.add("sfu-rmp-calendar-instructor-cell");
        cell.textContent = "";

        instructors.forEach((name, index) => {
            if (index > 0) cell.appendChild(document.createTextNode(" "));
            cell.appendChild(createProfessorElement(name, courseCode));
        });

        return true;
    }

    function processCalendarSections() {
        if (!isRmpEnabledForSetting("rmpCalendarEnabled")) return 0;
        const tables = Array.from(document.querySelectorAll(".course-sections table, table"));
        let scanned = 0;

        tables.forEach((table) => {
            const instructorIndex = getInstructorColumnIndexForTable(table);
            if (instructorIndex < 0) return;

            const courseCode = getCourseCodeFromCalendarTable(table);
            if (courseCode && isTakenCourseHidden(courseCode)) {
                markTakenCourseHidden(table, courseCode, "calendar-section-table");
                return;
            }
            const rows = Array.from(table.querySelectorAll("tr")).filter((row) => row.querySelectorAll("td").length);

            rows.forEach((row) => {
                const cells = Array.from(row.querySelectorAll("td"));
                if (processCalendarInstructorCell(cells[instructorIndex], courseCode)) scanned += 1;
            });
        });

        return scanned;
    }

    function getCourseCodeFromOutlinePage() {
        const outlineTitle = cleanText(document.querySelector("#course-outline-details #name, #name")?.textContent || "");
        const fromTitle = getCourseCodeFromText(outlineTitle || document.title);
        if (fromTitle) return fromTitle;

        // Course outline URLs look like: /outlines.html?2026/summer/cmpt/409/d100
        const urlText = `${location.pathname}${location.search}`;
        const match = urlText.match(/\/([a-z]{2,5})\/(\d{3}[a-z]?)\//i);
        if (match) return `${match[1].toUpperCase()} ${match[2].toUpperCase()}`;

        return null;
    }

    function extractOutlineInstructorNames(item) {
        const clone = item.cloneNode(true);

        clone.querySelectorAll("h1,h2,h3,h4,h5,h6,a[href^='mailto:'],script,style").forEach((node) => node.remove());

        const text = cleanText((clone.innerText || clone.textContent || "")
            .replace(/Instructor:?/gi, " ")
            .replace(/Instructors:?/gi, " ")
            .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, " "));

        return splitInstructorCellText(text);
    }

    function processOutlineInstructorBlock(item) {
        if (!item) return false;

        if (!item.dataset.sfuRmpOriginalHtml) {
            item.dataset.sfuRmpOriginalHtml = item.innerHTML;
            item.dataset.sfuRmpOriginalText = getInstructorTextFromCell(item);
        }

        if (item.dataset.sfuRmpProcessed === "true") return true;

        const names = extractOutlineInstructorNames(item);
        if (!names.length) return false;

        const courseCode = getCourseCodeFromOutlinePage();
        item.dataset.sfuRmpCourseCode = normalizeCourseCode(courseCode) || courseCode || "";
        const heading = item.querySelector("h1,h2,h3,h4,h5,h6")?.cloneNode(true);
        const mailLinks = Array.from(item.querySelectorAll("a[href^='mailto:']")).map((link) => link.cloneNode(true));

        item.dataset.sfuRmpProcessed = "true";
        item.classList.add("sfu-rmp-outline-instructor");
        item.innerHTML = "";

        if (heading) item.appendChild(heading);

        names.forEach((name, index) => {
            if (index > 0) item.appendChild(document.createTextNode(" "));
            item.appendChild(createProfessorElement(name, courseCode));
        });

        if (mailLinks.length) {
            item.appendChild(document.createElement("br"));
            mailLinks.forEach((link, index) => {
                if (index > 0) item.appendChild(document.createTextNode(" "));
                item.appendChild(link);
            });
        }

        return true;
    }

    function processOutlineInstructors() {
        if (!isRmpEnabledForSetting("rmpOutlinesEnabled")) return 0;
        if (!document.querySelector("#course-outline-details") && !/\/outlines\.html/i.test(location.pathname)) {
            return 0;
        }

        const blocks = Array.from(new Set([
            ...document.querySelectorAll("#course-outline-details li.instructor"),
            ...document.querySelectorAll("#course-outline-details [class*='instructorBlock'] li"),
            ...document.querySelectorAll("li.instructor")
        ]));

        let scanned = 0;
        blocks.forEach((block) => {
            if (processOutlineInstructorBlock(block)) scanned += 1;
        });

        return scanned;
    }

    function createProfessorElement(rawName, courseCode, options = {}) {
        const settings = loadSettings();
        const wrapper = document.createElement("span");
        const shouldStackRating = Boolean(options.stackRating && (options.mySchedule || options.peopleSoft) && settings.displayMode === "rating");
        const wrapperClasses = ["sfu-rmp-prof-wrapper"];
        if (options.compact) wrapperClasses.push("compact");
        if (options.mySchedule) wrapperClasses.push("myschedule");
        if (options.peopleSoft) wrapperClasses.push("peoplesoft");
        if (shouldStackRating) wrapperClasses.push("stack-rating");
        wrapper.className = wrapperClasses.join(" ");
        wrapper.dataset.sfuRmpRawName = rawName;
        wrapper.dataset.sfuRmpCourseCode = normalizeCourseCode(courseCode) || courseCode || "";

        const nameSpan = document.createElement("span");
        nameSpan.className = "sfu-rmp-name";
        nameSpan.textContent = rawName;
        wrapper.appendChild(nameSpan);
        maybeAttachCourseProfessorHighlight(wrapper, nameSpan, rawName, courseCode);

        if (shouldStackRating) {
            const metricsLine = document.createElement("span");
            metricsLine.className = "sfu-rmp-metrics-line";
            metricsLine.appendChild(createRatingBadge(rawName, courseCode, options));
            if (settings.scorePillsEnabled) {
                metricsLine.appendChild(createScorePill(rawName, courseCode, options));
            }
            wrapper.appendChild(metricsLine);
            runRmpTaskWhenNearViewport(metricsLine, () => maybeAttachCourseSpecificWarning(metricsLine, rawName, courseCode, options), { eager: Boolean(options.eagerRmp) });
            return wrapper;
        }

        if (settings.displayMode === "rating") {
            wrapper.appendChild(createRatingBadge(rawName, courseCode, options));
        } else if (settings.displayMode === "button") {
            wrapper.appendChild(createSmallButton(rawName, { ...options, courseCode }));
        }

        if (settings.scorePillsEnabled) {
            wrapper.appendChild(createScorePill(rawName, courseCode, options));
        }

        runRmpTaskWhenNearViewport(wrapper, () => maybeAttachCourseSpecificWarning(wrapper, rawName, courseCode, options), { eager: Boolean(options.eagerRmp) });
        return wrapper;
    }

    function logCourSysRowInstructors(courseCode, instructors, reason = "") {
        const displayCourse = getDisplayCourseCode(courseCode);
        const key = `${displayCourse}|${reason || "ok"}|${(instructors || []).join(";").toLowerCase()}`;
        if (courSysRowInstructorLogSeen.has(key)) return;
        if (courSysRowInstructorLogSeen.size > 500) courSysRowInstructorLogSeen.clear();
        courSysRowInstructorLogSeen.add(key);
        appendActionLog("coursys.rowInstructors", reason ? {
            course: displayCourse,
            instructors: 0,
            reason
        } : {
            course: displayCourse,
            instructors: instructors.length,
            names: instructors.slice(0, 8)
        }, "debug", "coursys");
    }

    function processInstructorCell(cell, row) {
        if (!cell) return;

        const courseCode = getCourseCodeFromRow(row);

        prepareInlineInstructorTarget(cell);

        cell.dataset.sfuRmpOriginalText = stripInstructorArtifacts(cell.dataset.sfuRmpOriginalText);
        cell.dataset.sfuRmpCourseCode = normalizeCourseCode(courseCode) || courseCode || "";

        let instructors = splitInstructorCellText(cell.dataset.sfuRmpOriginalText);
        if (!instructors.length) {
            const recoveredText = getInstructorTextFromCell(cell);
            instructors = splitInstructorCellText(recoveredText);
            if (instructors.length) cell.dataset.sfuRmpOriginalText = stripInstructorArtifacts(recoveredText);
        }
        if (!instructors.length) {
            logCourSysRowInstructors(courseCode, [], "empty-after-parse");
            scheduleInlineInstructorForecast(cell, courseCode);
            return;
        }

        if (cell.dataset.sfuRmpProcessed === "true") return;

        logCourSysRowInstructors(courseCode, instructors);

        cell.dataset.sfuRmpProcessed = "true";
        cell.textContent = "";

        instructors.forEach((name, index) => {
            if (index > 0) cell.appendChild(document.createTextNode(" "));
            cell.appendChild(createProfessorElement(name, courseCode));
        });
    }


    function getDirectRowCells(row) {
        if (!row) return [];
        return Array.from(row.children).filter((child) => /^(TD|TH)$/i.test(child.tagName || ""));
    }

    function getDirectCellText(cell) {
        return cleanText(cell?.textContent || cell?.innerText || "");
    }

    function getDirectTableRows(table) {
        if (!table) return [];
        const sections = Array.from(table.children).filter((child) => /^(THEAD|TBODY|TFOOT)$/i.test(child.tagName || ""));
        if (sections.length) {
            return sections.flatMap((section) => Array.from(section.children).filter((child) => /^TR$/i.test(child.tagName || "")));
        }
        return Array.from(table.children).filter((child) => /^TR$/i.test(child.tagName || ""));
    }

    function getColumnIndexByHeaderTextForTable(table, words) {
        if (!table) return -1;
        const rows = getDirectTableRows(table);

        for (const row of rows) {
            const cells = getDirectRowCells(row);
            if (!cells.length) continue;

            const headerish = cells.filter((cell) => {
                const text = getDirectCellText(cell).toLowerCase();
                const isHeader = cell.tagName === "TH" || /GRIDCOLUMNHDR|COLUMNHDR|HEADER/i.test(cell.className || "");
                return isHeader && text;
            });

            if (!headerish.length) continue;

            const index = cells.findIndex((cell) => {
                const text = getDirectCellText(cell).toLowerCase();
                return words.some((word) => text.includes(word));
            });

            if (index >= 0) return index;
        }

        return -1;
    }

    function isPeopleSoftCourseCartTable(table) {
        if (!table) return false;

        const tableId = String(table.id || "");
        const text = cleanText(table.textContent || "");
        const classIndex = getColumnIndexByHeaderTextForTable(table, ["class"]);
        const instructorIndex = getColumnIndexByHeaderTextForTable(table, ["instructor"]);

        return classIndex >= 0 && instructorIndex >= 0 && (
            /SSR_REGFORM_VW/i.test(tableId) ||
            /Course Cart/i.test(text) ||
            /P_CLASS_NAME\$\d+/i.test(table.innerHTML || "") ||
            /SSR_INSTR_LONG\$\d+/i.test(table.innerHTML || "")
        );
    }

    function getPeopleSoftCourseCartTables() {
        const tables = Array.from(document.querySelectorAll("table"));
        return tables.filter(isPeopleSoftCourseCartTable);
    }

    function getCourseCodeFromPeopleSoftRow(row, classIndex) {
        const explicitTarget = getPeopleSoftClassTargetFromRow(row);
        if (explicitTarget) return getCourseCodeFromText(explicitTarget.textContent || "");

        const cells = getDirectRowCells(row);
        const classCell = cells[classIndex];
        return getCourseCodeFromText(classCell?.textContent || "");
    }

    function getPeopleSoftClassTargetFromRow(row) {
        if (!row) return null;
        return row.querySelector("a[id^='P_CLASS_NAME$'], a[id^='E_CLASS_NAME$']") ||
            row.querySelector("span[id^='P_CLASS_NAME$span$'], span[id^='E_CLASS_NAME$span$'], span[id^='P_CLASS_NAME$'], span[id^='E_CLASS_NAME$']");
    }

    function getPeopleSoftInstructorTargetFromRow(row) {
        if (!row) return null;
        return row.querySelector("span[id*='SSR_INSTR_LONG']") ||
            row.querySelector("[id*='SSR_INSTR_LONG']");
    }

    function processPeopleSoftInstructorTarget(target, courseCode) {
        if (!target) return false;

        if (!target.dataset.sfuRmpOriginalText) {
            target.dataset.sfuRmpOriginalText = getInstructorTextFromCell(target);
        }

        target.dataset.sfuRmpCourseCode = normalizeCourseCode(courseCode) || courseCode || "";

        if (target.dataset.sfuRmpProcessed === "true") return true;

        const instructors = splitInstructorCellText(target.dataset.sfuRmpOriginalText);
        if (!instructors.length) return false;

        target.dataset.sfuRmpProcessed = "true";
        target.classList.add("sfu-rmp-peoplesoft-instructor-cell");
        target.textContent = "";

        instructors.forEach((name, index) => {
            if (index > 0) target.appendChild(document.createTextNode(" "));
            target.appendChild(createProfessorElement(name, courseCode, { compact: true, peopleSoft: true, stackRating: true }));
        });

        return true;
    }

    function processPeopleSoftInstructorCell(cell, courseCode) {
        return processPeopleSoftInstructorTarget(cell, courseCode);
    }

    function processPeopleSoftClassTarget(target, courseCode) {
        if (!target) return false;
        const resolvedCourseCode = courseCode || getCourseCodeFromText(target.textContent || "");
        if (!resolvedCourseCode) return false;
        target.classList.add("sfu-rmp-peoplesoft-class-cell");
        return attachCourseDiggersPill(target, resolvedCourseCode, { compact: true });
    }

    function processPeopleSoftClassCell(cell) {
        if (!cell) return false;
        return processPeopleSoftClassTarget(cell, getCourseCodeFromText(cell.textContent || ""));
    }

    function getPeopleSoftExplicitRows() {
        return Array.from(document.querySelectorAll("tr[id^='trSSR_REGFORM_VW'], tr[id^='trSTDNT_ENRL_SSVW']"));
    }

    function processPeopleSoftRow(row, classIndex = -1, instructorIndex = -1, processedInstructorTargets = new Set()) {
        if (!row) return false;

        const cells = getDirectRowCells(row);
        const classTarget = getPeopleSoftClassTargetFromRow(row) || (classIndex >= 0 ? cells[classIndex] : null);
        const instructorTarget = getPeopleSoftInstructorTargetFromRow(row) || (instructorIndex >= 0 ? cells[instructorIndex] : null);
        const courseCode = getCourseCodeFromText(classTarget?.textContent || "") || getCourseCodeFromPeopleSoftRow(row, classIndex);

        if (!courseCode) return false;
        if (isTakenCourseHidden(courseCode)) {
            markTakenCourseHidden(row, courseCode, "peoplesoft-row");
            return false;
        }

        attachCourseHoverTarget(classTarget, courseCode, { compact: true });

        if (!instructorTarget) return false;
        if (!isRmpEnabledForSetting("rmpGoSfuEnabled")) return false;
        if (processedInstructorTargets.has(instructorTarget)) return false;
        processedInstructorTargets.add(instructorTarget);

        return processPeopleSoftInstructorTarget(instructorTarget, courseCode);
    }

    function processPeopleSoftCourseCart() {
        let scanned = 0;
        const processedInstructorTargets = new Set();

        getPeopleSoftExplicitRows().forEach((row) => {
            if (processPeopleSoftRow(row, -1, -1, processedInstructorTargets)) scanned += 1;
        });

        const tables = getPeopleSoftCourseCartTables();
        if (!tables.length) return scanned;

        tables.forEach((table) => {
            const classIndex = getColumnIndexByHeaderTextForTable(table, ["class"]);
            const instructorIndex = getColumnIndexByHeaderTextForTable(table, ["instructor"]);
            if (classIndex < 0 || instructorIndex < 0) return;

            getDirectTableRows(table).forEach((row) => {
                if (processPeopleSoftRow(row, classIndex, instructorIndex, processedInstructorTargets)) scanned += 1;
            });
        });

        return scanned;
    }


    function isMySchedulePage() {
        return location.hostname === "myschedule.erp.sfu.ca" || /\bmySchedule\b/i.test(document.title || "");
    }

    function isCourseOutlinePage() {
        return Boolean(document.querySelector("#course-outline-details")) || /\/outlines\.html/i.test(location.pathname || "");
    }

    function isCalendarPage() {
        return location.hostname === "www.sfu.ca" && /\/students\/calendar\//i.test(location.pathname || "");
    }

    function getCurrentRmpSiteInfo() {
        const site = SFUSiteContext.detect(document, location);
        if (site === "coursys") {
            return { key: "rmpCourSysEnabled", label: "CourSys", pageKind: "coursys" };
        }
        if (site === "myschedule") {
            return { key: "rmpMyScheduleEnabled", label: "mySchedule", pageKind: "myschedule" };
        }
        if (site === "gosfu") {
            const pageText = `${document.title || ""} ${location.href || ""}`;
            const isHistory = isCourseHistoryImportPage() || /my\s+course\s+history|course\s+history/i.test(pageText);
            const isCart = Boolean(getPeopleSoftExplicitRows().length || getPeopleSoftCourseCartTables().length) || /course\s+cart|ssr_ssenrl_cart|enrollment\s+course\s+cart/i.test(pageText);
            return {
                key: "rmpGoSfuEnabled",
                label: isHistory ? "goSFU · My Course History" : isCart ? "goSFU · Course Cart" : "goSFU",
                pageKind: isHistory ? "gosfu-history" : isCart ? "gosfu-cart" : "gosfu"
            };
        }
        if (site === "outlines") {
            return { key: "rmpOutlinesEnabled", label: "Course Outlines", pageKind: "outlines" };
        }
        if (site === "calendar") {
            return { key: "rmpCalendarEnabled", label: "SFU Calendar", pageKind: "calendar" };
        }
        return null;
    }

    function isRmpEnabledForSetting(settingKey) {
        if (!settingKey) return true;
        const settings = loadSettings();
        return normalizeBoolean(settings[settingKey], true);
    }

    function isRmpEnabledForCurrentPage() {
        const info = getCurrentRmpSiteInfo();
        return !info || isRmpEnabledForSetting(info.key);
    }

    function getCurrentPageRmpDisabledText() {
        const info = getCurrentRmpSiteInfo();
        if (!info || isRmpEnabledForSetting(info.key)) return "";
        return `SFU Helper is off for ${info.label}.`;
    }

    function getMyScheduleCourseBoxes() {
        if (!isMySchedulePage()) return [];
        return Array.from(document.querySelectorAll(".reg_flip_results .course_box, #flip_area .course_box, .course_box"));
    }

    function getCourseCodeFromMyScheduleBox(box) {
        if (!box) return null;
        const header = box.querySelector(".course_header .course_title, h4.course_title");
        return getCourseCodeFromText(header?.textContent || header?.getAttribute("aria-label") || box.textContent || "");
    }

    function getMyScheduleCourseHeaderTarget(box) {
        if (!box) return null;
        return box.querySelector(".course_header .course_title, h4.course_title");
    }

    function getMyScheduleInstructorTargets(box) {
        if (!box) return [];
        return Array.from(box.querySelectorAll("div[title^='Instructor'], span[title^='Instructor']"));
    }

    function processMyScheduleInstructorTarget(target, courseCode) {
        if (!target || !courseCode) return false;

        const normalizedCourse = normalizeCourseCode(courseCode) || courseCode;
        const hasRenderedInstructors = Boolean(target.querySelector(".sfu-rmp-prof-wrapper"));
        if (hasRenderedInstructors && target.dataset.sfuRmpCourseCode === normalizedCourse) return true;

        // mySchedule may replace the contents while keeping the instructor element.
        if (!hasRenderedInstructors && !target.querySelector(".sfu-instructor-prediction")) {
            target.dataset.sfuRmpOriginalText = getInstructorTextFromCell(target);
        }
        prepareInlineInstructorTarget(target);
        target.dataset.sfuRmpCourseCode = normalizedCourse;

        const instructors = splitInstructorCellText(target.dataset.sfuRmpOriginalText);
        if (!instructors.length) {
            target.dataset.sfuRmpProcessed = "false";
            target.classList.remove("sfu-rmp-myschedule-instructor-cell");
            return scheduleInlineInstructorForecast(target, courseCode);
        }

        target.dataset.sfuRmpProcessed = "true";
        target.classList.add("sfu-rmp-myschedule-instructor-cell");
        target.textContent = "";

        instructors.forEach((name, index) => {
            if (index > 0) target.appendChild(document.createTextNode(" "));
            target.appendChild(createProfessorElement(name, courseCode, {
                compact: true,
                mySchedule: true,
                stackRating: true
            }));
        });

        return true;
    }

    function processMyScheduleResults() {
        let scanned = 0;
        const settings = loadSettings();
        const processedInstructorTargets = new Set();

        getMyScheduleCourseBoxes().forEach((box) => {
            const courseCode = getCourseCodeFromMyScheduleBox(box);
            if (!courseCode) return;
            if (isTakenCourseHidden(courseCode, settings)) {
                markTakenCourseHidden(box, courseCode, "myschedule-card");
                return;
            }

            if (!isRmpEnabledForSetting("rmpMyScheduleEnabled")) return;

            getMyScheduleInstructorTargets(box).forEach((target) => {
                if (processedInstructorTargets.has(target)) return;
                processedInstructorTargets.add(target);
                if (processMyScheduleInstructorTarget(target, courseCode)) scanned += 1;
            });
        });

        return scanned;
    }

    function getProcessedPeopleSoftRowsCount() {
        return document.querySelectorAll(".sfu-rmp-peoplesoft-instructor-cell[data-sfu-rmp-processed='true']").length;
    }


    function getProcessedMyScheduleRowsCount() {
        return document.querySelectorAll(".sfu-rmp-myschedule-instructor-cell[data-sfu-rmp-processed='true']").length;
    }

    function getVisibleRowsCount() {
        const rows = Array.from(document.querySelectorAll("#courses tbody tr"));
        return rows.filter((row) => row.querySelectorAll("td").length > 1).length;
    }

    function getProcessedCalendarSectionsCount() {
        return document.querySelectorAll(".sfu-rmp-calendar-instructor-cell[data-sfu-rmp-processed='true']").length;
    }

    function getProcessedOutlineInstructorsCount() {
        return document.querySelectorAll(".sfu-rmp-outline-instructor[data-sfu-rmp-processed='true']").length;
    }

    function updateScanStatus() {
        const status = document.getElementById("sfu-rmp-scan-status");
        if (!status) return;

        const disabledText = getCurrentPageRmpDisabledText();
        if (disabledText) {
            status.textContent = disabledText;
            return;
        }

        if (document.querySelector("#courses")) {
            status.textContent = `CourSys visible rows scanned: ${getVisibleRowsCount()}.`;
            return;
        }

        const peopleSoftCount = getProcessedPeopleSoftRowsCount();
        if (peopleSoftCount) {
            status.textContent = `goSFU Course Cart row(s) scanned: ${peopleSoftCount}.`;
            return;
        }

        const myScheduleCount = getProcessedMyScheduleRowsCount();
        if (myScheduleCount) {
            status.textContent = `mySchedule instructor row(s) scanned: ${myScheduleCount}.`;
            return;
        }

        const outlineCount = getProcessedOutlineInstructorsCount();
        if (outlineCount) {
            status.textContent = `Course outline instructor block(s) scanned: ${outlineCount}.`;
            return;
        }

        const calendarCount = getProcessedCalendarSectionsCount();
        status.textContent = calendarCount
            ? `Calendar instructor section(s) scanned: ${calendarCount}.`
            : "No visible SFU instructor sections found on this page.";
    }

    function getCourSysTable() {
        return document.querySelector("#courses");
    }

    function getCourSysBodyRows() {
        const table = getCourSysTable();
        const body = table?.tBodies?.[0];
        if (!body) return [];
        return Array.from(body.children).filter((row) => /^TR$/i.test(row.tagName || ""));
    }

    function ensureCourSysOriginalRowOrder() {
        getCourSysBodyRows().forEach((row, index) => {
            if (!row.dataset.sfuRmpOriginalOrder) {
                row.dataset.sfuRmpOriginalOrder = String(index);
            }
        });
    }

    function getCourSysOriginalOrder(row) {
        const value = Number(row?.dataset?.sfuRmpOriginalOrder);
        return Number.isFinite(value) ? value : 0;
    }

    function getCourSysScoreSortScope() {
        const scope = loadSettings().ratingScope;
        return scope === "course" ? "course" : "overall";
    }

    function getCourSysRowInstructorScores(row, scope = getCourSysScoreSortScope()) {
        return Array.from(row?.querySelectorAll?.(".sfu-rmp-score-pill") || [])
            .map((pill) => {
                const cached = getScoreCacheForScope(pill, scope);
                if (cached.ready) return cached.score;
                const fallback = Number(pill.dataset.sfuRmpScore);
                return Number.isFinite(fallback) ? fallback : null;
            })
            .filter((value) => Number.isFinite(value));
    }

    function getCourSysRowInstructorCount(row) {
        return row?.querySelectorAll?.(".sfu-rmp-score-pill")?.length || 0;
    }

    function getCourSysRowInstructorSortText(row) {
        const instructorIndex = getInstructorColumnIndex();
        const cells = Array.from(row?.querySelectorAll?.("td") || []);
        const cell = instructorIndex >= 0 ? cells[instructorIndex] : null;
        return cleanText(cell?.dataset?.sfuRmpOriginalText || getInstructorTextFromCell(cell) || cell?.textContent || "");
    }

    function shouldPreferCourSysRowInstructorScores(rows) {
        const courseKeys = new Set();
        const instructorKeys = new Set();
        rows.forEach((row) => {
            const courseCode = normalizeCourseCode(getCourseCodeFromRow(row));
            if (courseCode) courseKeys.add(courseCode);
            const instructorText = getCourSysRowInstructorSortText(row);
            if (instructorText) instructorKeys.add(instructorText.toLowerCase());
        });

        // On a filtered course-history page (for example CMPT 105), every row has the
        // same course-level historical aggregate. Sorting by that aggregate gives every
        // row the same score, so the order cannot change. In that case professor sort
        // must prefer the concrete instructor(s) shown on each row and use the full
        // historical course score only as a fallback for missing RMP data.
        return courseKeys.size === 1 && instructorKeys.size > 1;
    }

    function setCourSysScoreSortPrimary(rows, preferRowInstructors) {
        rows.forEach((row) => {
            if (!row?.dataset) return;
            row.dataset.sfuRmpScoreSortPreferRow = preferRowInstructors ? "true" : "false";
        });
    }

    function getCourSysRowScoreSource(row) {
        const rowScores = getCourSysRowInstructorScores(row);
        const aggregate = Number(row?.dataset?.sfuRmpCourseSortScore);
        const preferRow = row?.dataset?.sfuRmpScoreSortPreferRow === "true";
        if (preferRow && rowScores.length) return "row-instructors";
        if (Number.isFinite(aggregate)) return "course-aggregate";
        if (rowScores.length) return "row-instructors";
        return "missing";
    }

    function getCourSysRowScore(row) {
        const scores = getCourSysRowInstructorScores(row);
        const aggregate = Number(row?.dataset?.sfuRmpCourseSortScore);
        const preferRow = row?.dataset?.sfuRmpScoreSortPreferRow === "true";

        if (preferRow && scores.length) return Math.max(...scores);
        if (Number.isFinite(aggregate)) return aggregate;
        if (scores.length) return Math.max(...scores);
        return null;
    }

    function getCourSysRowSortDebug(row) {
        const score = getCourSysRowScore(row);
        return [
            getDisplayCourseCode(getCourseCodeFromRow(row)),
            getCourSysRowInstructorSortText(row) || "no instructor",
            `score=${Number.isFinite(Number(score)) ? Math.round(Number(score)) : "?"}`,
            `source=${getCourSysRowScoreSource(row)}`,
            `rowProfiles=${getCourSysRowInstructorScores(row).length}/${getCourSysRowInstructorCount(row)}`,
            `historical=${row?.dataset?.sfuRmpCourseSortHistoricalInstructors || "0"}`
        ].join(" | ");
    }

    function hashCourSysSortPart(hash, value) {
        const text = String(value ?? "");
        let next = hash >>> 0;
        for (let index = 0; index < text.length; index += 1) {
            next ^= text.charCodeAt(index);
            next = Math.imul(next, 16777619) >>> 0;
        }
        return next;
    }

    function getCourSysScoreSortSignature(sortedRows) {
        let hash = 2166136261;
        hash = hashCourSysSortPart(hash, courSysScoreSortMode);
        hash = hashCourSysSortPart(hash, getCourSysScoreSortScope());
        sortedRows.forEach((row) => {
            hash = hashCourSysSortPart(hash, getCourSysOriginalOrder(row));
            const score = getCourSysRowScore(row);
            hash = hashCourSysSortPart(hash, Number.isFinite(Number(score)) ? Math.round(Number(score)) : "missing");
        });
        return `${courSysScoreSortMode}:${getCourSysScoreSortScope()}:${sortedRows.length}:${hash.toString(36)}`;
    }

    function setCourSysRowCourseSortScore(row, score, details = {}) {
        if (!row || !row.dataset) return;
        if (Number.isFinite(Number(score))) {
            row.dataset.sfuRmpCourseSortScore = String(Math.round(Number(score)));
            row.dataset.sfuRmpCourseSortSource = details.source || "course-ranking";
            row.dataset.sfuRmpCourseSortProfessors = String(details.professors || 0);
            row.dataset.sfuRmpCourseSortHistoricalInstructors = String(details.historicalInstructors || 0);
        } else {
            delete row.dataset.sfuRmpCourseSortScore;
            delete row.dataset.sfuRmpCourseSortSource;
            delete row.dataset.sfuRmpCourseSortProfessors;
            delete row.dataset.sfuRmpCourseSortHistoricalInstructors;
        }
    }

    async function hydrateCourSysCourseRankingScoresForSort(rows, scope) {
        const targetScope = scope === "course" ? "course" : "overall";
        const byCourse = new Map();
        rows.forEach((row) => {
            const courseCode = normalizeCourseCode(getCourseCodeFromRow(row));
            if (!courseCode) return;
            if (!byCourse.has(courseCode)) byCourse.set(courseCode, []);
            byCourse.get(courseCode).push(row);
        });

        if (!byCourse.size) return;

        await mapWithConcurrency(Array.from(byCourse.keys()), 4, async (courseCode) => {
            try {
                const ranking = await getCourseProfessorRankings(courseCode, {
                    highPriority: true,
                    rankingScope: targetScope
                });
                const professors = Array.isArray(ranking?.professors) ? ranking.professors : [];
                const score = Number.isFinite(Number(ranking?.sortScore))
                    ? Number(ranking.sortScore)
                    : calculateCourseRankingSortScore(professors);
                byCourse.get(courseCode).forEach((row) => setCourSysRowCourseSortScore(row, score, {
                    source: ranking?.source || "course-ranking",
                    professors: professors.length,
                    historicalInstructors: ranking?.professorCount || professors.length
                }));
                appendActionLog("coursys.scoreSort.courseScore", {
                    course: getDisplayCourseCode(courseCode),
                    scope: targetScope,
                    score: Number.isFinite(Number(score)) ? Math.round(Number(score)) : null,
                    historicalInstructors: ranking?.professorCount || 0,
                    resolvedProfiles: countResolvedRmpProfiles(professors),
                    source: ranking?.source || "unknown",
                    fullData: Boolean(ranking?.fullData)
                }, "info", "coursys");
            } catch (error) {
                byCourse.get(courseCode).forEach((row) => setCourSysRowCourseSortScore(row, null));
                appendActionLog("coursys.scoreSort.courseScore", {
                    course: getDisplayCourseCode(courseCode),
                    scope: targetScope,
                    score: null,
                    error: error && error.message ? error.message : "failed"
                }, "warn", "coursys");
            }
        });
    }

    function updateCourSysRowStriping(rows = getCourSysBodyRows()) {
        rows.forEach((row, index) => {
            row.classList.remove("odd", "even");
            row.classList.add(index % 2 === 0 ? "odd" : "even");
        });
    }

    function setCourSysRowsInOrder(sortedRows) {
        const table = getCourSysTable();
        const body = table?.tBodies?.[0];
        if (!body || !sortedRows.length) return;

        const currentRows = getCourSysBodyRows();
        const alreadyInOrder = sortedRows.every((row, index) => row === currentRows[index]);
        if (!alreadyInOrder) {
            const fragment = document.createDocumentFragment();
            sortedRows.forEach((row) => fragment.appendChild(row));
            body.appendChild(fragment);
        }

        updateCourSysRowStriping(sortedRows);
    }

    function ensureCourSysDataTablesBridgeInjected() {
        if (courSysDataTablesBridgePromise) return courSysDataTablesBridgePromise;

        courSysDataTablesBridgePromise = new Promise((resolve) => {
            if (location.hostname !== "coursys.sfu.ca") {
                resolve(false);
                return;
            }

            if (document.documentElement?.dataset?.sfuRmpDtBridgeInjected === "true") {
                resolve(true);
                return;
            }

            if (typeof chrome === "undefined" || !chrome.runtime || typeof chrome.runtime.getURL !== "function") {
                resolve(false);
                return;
            }

            const script = document.createElement("script");
            script.src = chrome.runtime.getURL("sites/coursys-datatables-bridge.js");
            script.async = false;
            script.onload = () => {
                document.documentElement.dataset.sfuRmpDtBridgeInjected = "true";
                script.remove();
                resolve(true);
            };
            script.onerror = () => resolve(false);
            (document.head || document.documentElement).appendChild(script);
            window.setTimeout(() => resolve(document.documentElement?.dataset?.sfuRmpDtBridgeInjected === "true"), 1200);
        });

        return courSysDataTablesBridgePromise;
    }

    function requestCourSysDataTablesBridge(action, payload = {}, timeoutMs = 20000) {
        return new Promise((resolve) => {
            const requestId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
            const responseEvent = "sfu-rmp-dt-response";
            const requestEvent = "sfu-rmp-dt-request";
            let settled = false;

            const cleanup = () => {
                document.removeEventListener(responseEvent, onResponse);
                window.clearTimeout(timer);
            };

            const finish = (value) => {
                if (settled) return;
                settled = true;
                cleanup();
                resolve(value);
            };

            const onResponse = (event) => {
                const detail = event.detail || {};
                if (detail.requestId !== requestId) return;
                finish(detail);
            };

            const timer = window.setTimeout(() => {
                finish({ ok: false, action, reason: "DataTables bridge timed out." });
            }, timeoutMs);

            document.addEventListener(responseEvent, onResponse);
            document.dispatchEvent(new CustomEvent(requestEvent, {
                detail: { requestId, action, payload }
            }));
        });
    }

    function getCourSysRowsByBridgeIds(rowIds) {
        if (!Array.isArray(rowIds) || !rowIds.length) return [];
        const byId = new Map();
        document.querySelectorAll("#courses tbody tr[data-sfu-rmp-row-id]").forEach((row) => {
            byId.set(row.dataset.sfuRmpRowId, row);
        });
        return rowIds.map((id) => byId.get(id)).filter(Boolean);
    }

    function getCourSysColumnCount() {
        const table = getCourSysTable();
        const headerCount = table?.tHead?.querySelectorAll?.("th")?.length || 0;
        if (headerCount) return headerCount;
        return getCourSysBodyRows()[0]?.querySelectorAll?.("td")?.length || 0;
    }

    function createCourSysRowFromData(rowData, index) {
        const row = document.createElement("tr");
        if (index !== undefined) {
            row.dataset.sfuRmpOriginalOrder = String(index);
            row.dataset.sfuRmpRowDataIndex = String(index);
            row.dataset.sfuRmpDetachedSortRow = "true";
        }

        const values = Array.isArray(rowData) ? rowData : [];
        const cellCount = Math.max(values.length, getCourSysColumnCount());
        for (let i = 0; i < cellCount; i += 1) {
            const cell = document.createElement("td");
            const value = values[i];
            cell.innerHTML = value === undefined || value === null ? "" : sanitizeHtmlFragment(value);
            row.appendChild(cell);
        }
        return row;
    }

    function createCourSysDetachedRowsFromData(rowData) {
        if (!Array.isArray(rowData)) return [];
        return rowData.map((data, index) => createCourSysRowFromData(data, index));
    }

    function getCourSysRowDataForDetachedRow(row, response) {
        const index = Number(row?.dataset?.sfuRmpRowDataIndex);
        if (!Number.isFinite(index) || !Array.isArray(response?.rowData)) return null;
        return response.rowData[index] || null;
    }

    async function getCourSysRowsForScoreSort() {
        const fallbackRows = getCourSysBodyRows();
        const injected = await ensureCourSysDataTablesBridgeInjected();
        if (!injected) return { rows: fallbackRows, bridge: false };

        const response = await requestCourSysDataTablesBridge("collectRows", {}, 30000);
        if (!response || !response.ok) {
            return { rows: fallbackRows, bridge: false, response };
        }

        if (Array.isArray(response.rowData)) {
            const settings = loadSettings();
            const rowData = filterTakenCourseRowData(response.rowData, settings);
            const filteredResponse = rowData === response.rowData ? response : { ...response, rowData };
            if (rowData.length) return { rows: [], rowData, bridge: true, response: filteredResponse, detached: true };
        }

        if (Array.isArray(response.rowIds)) {
            const bridgedRows = filterTakenCourseRows(getCourSysRowsByBridgeIds(response.rowIds), loadSettings());
            if (bridgedRows.length) return { rows: bridgedRows, bridge: true, response };
        }

        return { rows: fallbackRows, bridge: false, response };
    }

    let courSysSortTextTemplate = null;

    function getCourSysRowDataText(value, preserveBreaks = false) {
        const raw = String(value ?? "");
        if (!/[<&]/.test(raw)) return preserveBreaks ? raw.replace(/\u00a0/g, " ").trim() : cleanText(raw);

        if (!courSysSortTextTemplate) courSysSortTextTemplate = document.createElement("template");
        const withBreaks = preserveBreaks
            ? raw.replace(/<br\s*\/?\s*>/gi, "\n").replace(/<\/(?:div|p|li|tr)>/gi, "\n")
            : raw;
        courSysSortTextTemplate.innerHTML = withBreaks;
        const text = courSysSortTextTemplate.content.textContent || "";
        courSysSortTextTemplate.innerHTML = "";
        return preserveBreaks ? text.replace(/\u00a0/g, " ").trim() : cleanText(text);
    }

    function getCourSysCourseCodeFromRowData(rowData, courseIndex = getCourseColumnIndex()) {
        if (!Array.isArray(rowData)) return null;
        if (courseIndex >= 0) {
            const preferred = getCourseCodeFromText(getCourSysRowDataText(rowData[courseIndex]));
            if (preferred) return preferred;
        }
        for (const value of rowData) {
            const course = getCourseCodeFromText(getCourSysRowDataText(value));
            if (course) return course;
        }
        return null;
    }

    function getCourSysInstructorsFromRowData(rowData, instructorIndex = getInstructorColumnIndex()) {
        if (!Array.isArray(rowData)) return [];
        if (instructorIndex < 0 || instructorIndex >= rowData.length) return [];
        return splitInstructorCellText(getCourSysRowDataText(rowData[instructorIndex], true));
    }

    function createCourSysScoreSortRecords(rowData) {
        const courseIndex = getCourseColumnIndex();
        const instructorIndex = getInstructorColumnIndex();
        return (Array.isArray(rowData) ? rowData : []).map((data, originalOrder) => {
            const courseCode = getCourSysCourseCodeFromRowData(data, courseIndex);
            const instructors = getCourSysInstructorsFromRowData(data, instructorIndex);
            const identityParts = Array.isArray(data)
                ? [data[0], data[1], data[2], data[instructorIndex]].map((value) => String(value ?? ""))
                : [String(originalOrder)];
            return {
                rowData: data,
                originalOrder,
                identity: `${courseCode || ""}|${instructors.join(";")}|${identityParts.join("|")}`,
                courseCode,
                instructors,
                score: null
            };
        });
    }

    function getCourSysScoreSortRecordKey(name, courseCode, scope) {
        const nameKey = normalizeForTokens(canonicalizeInstructorName(name));
        const courseKey = scope === "course" ? (normalizeCourseCode(courseCode) || "") : "";
        return `${scope}|${nameKey}|${courseKey}`;
    }

    async function hydrateCourSysScoreSortRecords(records, scope, generation) {
        const requests = new Map();
        records.forEach((record) => {
            record.instructors.forEach((name) => {
                const key = getCourSysScoreSortRecordKey(name, record.courseCode, scope);
                const canonicalName = canonicalizeInstructorName(name);
                if (!normalizeForTokens(canonicalName) || requests.has(key)) return;
                requests.set(key, { key, name: canonicalName, courseCode: record.courseCode });
            });
        });

        const entries = Array.from(requests.values());
        const largeSort = entries.length > 120 || records.length > 1000;
        const scoreByKey = new Map();
        await mapWithConcurrency(entries, largeSort ? 18 : 12, async (entry) => {
            if (generation !== courSysScoreSortGeneration || courSysScoreSortMode === "off") return;
            try {
                const requestOptions = {
                    priority: 12,
                    skipCourseAliasResolution: true,
                    cacheVariant: scope === "course" ? `fast-sort-p${largeSort ? 1 : 2}` : "fast-sort"
                };
                if (scope === "course") {
                    requestOptions.courseMode = "course";
                    requestOptions.maxPages = largeSort ? 1 : 2;
                    requestOptions.minMatches = 1;
                    requestOptions.minPages = 1;
                }
                const data = await getProfessorDisplayData(entry.name, entry.courseCode, scope, requestOptions);
                scoreByKey.set(entry.key, scoreFromData(data));
            } catch {
                scoreByKey.set(entry.key, null);
            }
        });

        records.forEach((record) => {
            let best = null;
            record.instructors.forEach((name) => {
                const value = scoreByKey.get(getCourSysScoreSortRecordKey(name, record.courseCode, scope));
                if (numberOrNull(value) !== null && (best === null || Number(value) > best)) best = Number(value);
            });
            record.score = best;
        });

        return {
            uniqueProfessorRequests: entries.length,
            scoredProfessorRequests: Array.from(scoreByKey.values()).filter((value) => numberOrNull(value) !== null).length,
            largeSort
        };
    }

    function sortCourSysScoreSortRecords(records) {
        const direction = courSysScoreSortMode === "asc" ? 1 : -1;
        return [...records].sort((a, b) => {
            const scoreA = a.score != null && a.score !== "" && Number.isFinite(Number(a.score)) ? Number(a.score) : null;
            const scoreB = b.score != null && b.score !== "" && Number.isFinite(Number(b.score)) ? Number(b.score) : null;
            if (scoreA === null && scoreB !== null) return 1;
            if (scoreA !== null && scoreB === null) return -1;
            if (scoreA !== null && scoreB !== null && scoreA !== scoreB) return (scoreA - scoreB) * direction;
            return a.originalOrder - b.originalOrder;
        });
    }

    function getCourSysRecordSortSignature(records, scope) {
        let hash = 2166136261;
        hash = hashCourSysSortPart(hash, courSysScoreSortMode);
        hash = hashCourSysSortPart(hash, scope);
        records.forEach((record) => {
            hash = hashCourSysSortPart(hash, record.identity || record.originalOrder);
            hash = hashCourSysSortPart(hash, Number.isFinite(Number(record.score)) ? Math.round(Number(record.score)) : "missing");
        });
        return `${courSysScoreSortMode}:${scope}:${records.length}:${hash.toString(36)}`;
    }

    async function applyCourSysRowDataScoreSort(rowSet, generation) {
        const startedAt = performance.now();
        const scope = getCourSysScoreSortScope();
        const records = createCourSysScoreSortRecords(rowSet.rowData || rowSet.response?.rowData || []);
        if (!records.length) return false;

        const hydration = await hydrateCourSysScoreSortRecords(records, scope, generation);
        if (generation !== courSysScoreSortGeneration || courSysScoreSortMode === "off") return true;

        const sortedRecords = sortCourSysScoreSortRecords(records);
        const sortedRowData = sortedRecords.map((record) => record.rowData);
        const table = getCourSysTable();
        const signature = getCourSysRecordSortSignature(sortedRecords, scope);
        const previousSignature = table?.dataset?.sfuRmpScoreSortLastSignature || "";
        const unchanged = Boolean(table?.dataset?.sfuRmpScoreSortRendered === "true" && previousSignature === signature);
        const scoredRows = sortedRecords.reduce((count, record) => count + (Number.isFinite(Number(record.score)) ? 1 : 0), 0);

        appendActionLog("coursys.scoreSort.fastPipeline", {
            mode: courSysScoreSortMode,
            scope,
            rows: records.length,
            scoredRows,
            missingRows: records.length - scoredRows,
            uniqueProfessorRequests: hydration.uniqueProfessorRequests,
            scoredProfessorRequests: hydration.scoredProfessorRequests,
            largeSort: hydration.largeSort,
            fetchMode: rowSet.response?.fetchMode || "unknown",
            pageFetches: rowSet.response?.pageFetches || 0,
            elapsedMs: Math.round(performance.now() - startedAt),
            skippedRedraw: unchanged
        }, "info", "coursys");

        if (unchanged) {
            courSysScoreSortNeedsRefresh = false;
            triggerCourSysScoreSortCompletePulse();
            return true;
        }

        const response = await requestCourSysDataTablesBridge("applyScoreSort", {
            rowData: sortedRowData,
            mode: courSysScoreSortMode,
            info: {
                mode: courSysScoreSortMode,
                recordsDisplay: sortedRowData.length,
                recordsFiltered: Number.isFinite(Number(rowSet.response?.recordsDisplay)) ? Number(rowSet.response.recordsDisplay) : sortedRowData.length,
                recordsTotal: Number.isFinite(Number(rowSet.response?.recordsTotal)) ? Number(rowSet.response.recordsTotal) : Number(rowSet.response?.recordsDisplay || sortedRowData.length)
            }
        }, 20000);

        if (!response || !response.ok) return false;

        const liveTable = getCourSysTable();
        if (liveTable) {
            liveTable.dataset.sfuRmpScoreSortRendered = "true";
            liveTable.dataset.sfuRmpScoreSortLastSignature = signature;
            if (isTakenCourseHidingActive(loadSettings())) {
                liveTable.dataset.sfuTakenCourseFilterRendered = "true";
                appliedTakenCourseFilterKeys.set(liveTable, getTakenCourseFilterKey());
            }
        }
        const visibleRows = getCourSysBodyRows();
        updateCourSysRowStriping(visibleRows);
        processCourSysRowsForScoreSort(visibleRows);
        courSysScoreSortNeedsRefresh = false;
        triggerCourSysScoreSortCompletePulse();
        return true;
    }

    function processCourSysRowsForScoreSort(rows) {
        const instructorIndex = getInstructorColumnIndex();
        if (instructorIndex < 0) return;

        rows.forEach((row) => {
            const cells = Array.from(row.querySelectorAll("td"));
            processInstructorCell(cells[instructorIndex], row);
        });

    }

    function waitForCourSysScorePills(rows, timeoutMs = 30000) {
        const startedAt = Date.now();

        return new Promise((resolve) => {
            const check = () => {
                const loadingCount = rows.reduce((count, row) => {
                    return count + row.querySelectorAll('.sfu-rmp-score-pill[data-sfu-rmp-score-state="loading"]').length;
                }, 0);

                if (!loadingCount || Date.now() - startedAt >= timeoutMs) {
                    resolve();
                    return;
                }

                window.setTimeout(check, 150);
            };

            check();
        });
    }

    async function hydrateCourSysScoreSortScope(rows, scope) {
        const targetScope = scope === "course" ? "course" : "overall";
        const pills = rows.flatMap((row) => Array.from(row.querySelectorAll('.sfu-rmp-score-pill')));
        const pending = pills
            .filter((pill) => !getScoreCacheForScope(pill, targetScope).ready)
            .map((pill) => fetchAndCacheScoreForScope(pill, targetScope));
        if (!pending.length) return;
        await Promise.allSettled(pending);
    }

    function isCourSysDataTablesBridgeReady() {
        return document.documentElement?.dataset?.sfuRmpDtBridgeInjected === "true";
    }

    async function clearCourSysScoreSortBridge(draw = false, options = {}) {
        const payload = {
            draw,
            clearBackgroundCache: Boolean(options.clearBackgroundCache)
        };
        const action = options.fastInput ? "fastRestoreForFilterInput" : "clearScoreSort";

        // Fast path for CourSys filter inputs. On a text input event we must not run the full
        // clearScoreSort restore because it scans/invalidates every cached DataTables row before
        // the browser can paint the typed digit. The bridge action below restores only the native
        // server-side mode synchronously; CourSys' own debounced/Ajax redraw then replaces rows.
        if (isCourSysDataTablesBridgeReady()) {
            return requestCourSysDataTablesBridge(action, payload, options.fastInput ? 2500 : 8000);
        }

        const injected = await ensureCourSysDataTablesBridgeInjected();
        if (!injected) return null;
        return requestCourSysDataTablesBridge(action, payload, options.fastInput ? 2500 : 8000);
    }

    function sortCourSysRowsByScore(rows) {
        const direction = courSysScoreSortMode === "asc" ? 1 : -1;
        return [...rows].sort((a, b) => {
            const scoreA = getCourSysRowScore(a);
            const scoreB = getCourSysRowScore(b);
            const missingA = scoreA === null;
            const missingB = scoreB === null;

            if (missingA && !missingB) return 1;
            if (!missingA && missingB) return -1;
            if (!missingA && !missingB && scoreA !== scoreB) return (scoreA - scoreB) * direction;

            return getCourSysOriginalOrder(a) - getCourSysOriginalOrder(b);
        });
    }

    async function applyCourSysScoreSortInternal(generation) {
        let rows = getCourSysBodyRows();
        if (!rows.length) return;

        ensureCourSysOriginalRowOrder();
        const table = getCourSysTable();

        if (courSysScoreSortMode === "off") {
            const shouldRestoreBridge = Boolean(table?.dataset?.sfuRmpScoreSortRendered === "true" || courSysScoreSortNeedsRefresh);
            if (shouldRestoreBridge) {
                const clearResponse = await clearCourSysScoreSortBridge(true);
                if (!clearResponse || !clearResponse.ok) {
                    rows = getCourSysBodyRows();
                    if (rows.length) {
                        setCourSysRowsInOrder([...rows].sort((a, b) => getCourSysOriginalOrder(a) - getCourSysOriginalOrder(b)));
                    }
                }
                triggerCourSysScoreSortCompletePulse();
            }
            const liveSortTable = getCourSysTable();
            if (liveSortTable) {
                delete liveSortTable.dataset.sfuRmpScoreSortRendered;
                delete liveSortTable.dataset.sfuRmpScoreSortLastSignature;
            }
            courSysScoreSortNeedsRefresh = false;
            updateCourSysScoreSortControl();
            if (isTakenCourseHidingActive(loadSettings())) {
                const liveTable = getCourSysTable();
                if (liveTable) {
                    delete liveTable.dataset.sfuTakenCourseFilterRendered;
                    appliedTakenCourseFilterKeys.delete(liveTable);
                }
                applyTakenCourseVisibility();
            }
            return;
        }

        const rowSet = await getCourSysRowsForScoreSort();
        if (generation !== courSysScoreSortGeneration || courSysScoreSortMode === "off") return;

        if (rowSet.bridge && rowSet.detached && Array.isArray(rowSet.rowData || rowSet.response?.rowData)) {
            const applied = await applyCourSysRowDataScoreSort(rowSet, generation);
            if (applied || generation !== courSysScoreSortGeneration || courSysScoreSortMode === "off") return;
        }

        rows = rowSet.rows && rowSet.rows.length ? rowSet.rows : rows;
        rows = filterTakenCourseRows(rows, loadSettings());
        rows.forEach((row, index) => {
            if (!row.dataset.sfuRmpOriginalOrder) row.dataset.sfuRmpOriginalOrder = String(index);
        });

        courSysScoreSortHydrating = true;
        let preferRowInstructorScores = false;
        try {
            processCourSysRowsForScoreSort(rows);
            const sortScope = getCourSysScoreSortScope();
            preferRowInstructorScores = shouldPreferCourSysRowInstructorScores(rows);
            setCourSysScoreSortPrimary(rows, preferRowInstructorScores);
            appendActionLog("coursys.scoreSort.strategy", {
                scope: sortScope,
                rows: rows.length,
                strategy: preferRowInstructorScores ? "row-instructors-primary" : "course-aggregate-primary",
                courses: Array.from(new Set(rows.map((row) => normalizeCourseCode(getCourseCodeFromRow(row))).filter(Boolean))).slice(0, 8).join(", "),
                instructorVariants: Array.from(new Set(rows.map(getCourSysRowInstructorSortText).filter(Boolean))).slice(0, 8).join(" | ")
            }, "info", "coursys");

            if (preferRowInstructorScores) {
                // For a single-course history view, sort by the actual instructor on each row.
                // Trigger/await the row-level scores first; the historical course aggregate is
                // loaded afterwards only as a fallback for rows with missing RMP profiles.
                await hydrateCourSysScoreSortScope(rows, sortScope);
                await waitForCourSysScorePills(rows, 12000);
                await hydrateCourSysCourseRankingScoresForSort(rows, sortScope);
            } else {
                await hydrateCourSysCourseRankingScoresForSort(rows, sortScope);

                // Course-level aggregate scores are the primary sort key on broad subject
                // browse pages. Only wait for per-row instructor score pills when a course
                // aggregate could not be computed, so sorting is not blocked by unrelated rows.
                const fallbackRows = rows.filter((row) => !Number.isFinite(Number(row?.dataset?.sfuRmpCourseSortScore)));
                if (fallbackRows.length) {
                    await waitForCourSysScorePills(fallbackRows, 12000);
                    await hydrateCourSysScoreSortScope(fallbackRows, sortScope);
                }
            }
        } finally {
            courSysScoreSortHydrating = false;
        }
        if (generation !== courSysScoreSortGeneration || courSysScoreSortMode === "off") return;

        const scoredRows = rows.map((row) => ({
            course: getDisplayCourseCode(getCourseCodeFromRow(row)),
            score: getCourSysRowScore(row),
            source: getCourSysRowScoreSource(row),
            instructors: getCourSysRowInstructorCount(row),
            rowProfiles: getCourSysRowInstructorScores(row).length,
            instructorText: getCourSysRowInstructorSortText(row),
            historicalInstructors: row.dataset.sfuRmpCourseSortHistoricalInstructors || ""
        }));
        const sortedRows = sortCourSysRowsByScore(rows);
        const tableForSignature = getCourSysTable();
        const sortSignature = getCourSysScoreSortSignature(sortedRows);
        const previousSignature = tableForSignature?.dataset?.sfuRmpScoreSortLastSignature || "";
        const unchangedRenderedSort = Boolean(tableForSignature?.dataset?.sfuRmpScoreSortRendered === "true" && previousSignature && previousSignature === sortSignature);
        appendActionLog("coursys.scoreSort.sorted", {
            mode: courSysScoreSortMode,
            scope: getCourSysScoreSortScope(),
            rows: rows.length,
            strategy: preferRowInstructorScores ? "row-instructors-primary" : "course-aggregate-primary",
            scoredRows: scoredRows.filter(hasCourseProfessorScore).length,
            missingRows: scoredRows.filter(item => !hasCourseProfessorScore(item)).length,
            sample: sortedRows.slice(0, 12).map(getCourSysRowSortDebug),
            skippedRedraw: unchangedRenderedSort
        }, "info", "coursys");

        if (unchangedRenderedSort) {
            courSysScoreSortNeedsRefresh = false;
            triggerCourSysScoreSortCompletePulse();
            return;
        }

        if (rowSet.bridge && rowSet.detached && Array.isArray(rowSet.response?.rowData)) {
            const sortedRowData = sortedRows
                .map((row) => getCourSysRowDataForDetachedRow(row, rowSet.response))
                .filter((data) => Array.isArray(data));
            const response = await requestCourSysDataTablesBridge("applyScoreSort", {
                rowData: sortedRowData,
                mode: courSysScoreSortMode,
                info: {
                    mode: courSysScoreSortMode,
                    recordsDisplay: sortedRowData.length,
                    recordsFiltered: Number.isFinite(Number(rowSet.response.recordsDisplay)) ? Number(rowSet.response.recordsDisplay) : sortedRowData.length,
                    recordsTotal: Number.isFinite(Number(rowSet.response.recordsTotal)) ? Number(rowSet.response.recordsTotal) : Number(rowSet.response.recordsDisplay || sortedRowData.length)
                }
            }, 20000);

            if (!response || !response.ok) {
                setCourSysRowsInOrder(sortCourSysRowsByScore(getCourSysBodyRows()));
                const liveTable = getCourSysTable();
                if (liveTable) liveTable.dataset.sfuRmpScoreSortLastSignature = sortSignature;
            } else {
                const liveTable = getCourSysTable();
                if (liveTable) {
                    liveTable.dataset.sfuRmpScoreSortRendered = "true";
                    liveTable.dataset.sfuRmpScoreSortLastSignature = sortSignature;
                    if (isTakenCourseHidingActive(loadSettings())) {
                        liveTable.dataset.sfuTakenCourseFilterRendered = "true";
                        appliedTakenCourseFilterKeys.set(liveTable, getTakenCourseFilterKey());
                    }
                }
                updateCourSysRowStriping(getCourSysBodyRows());
                processCourSysRowsForScoreSort(getCourSysBodyRows());
            }
        } else if (rowSet.bridge) {
            const rowIds = sortedRows.map((row) => row.dataset.sfuRmpRowId).filter(Boolean);
            const response = await requestCourSysDataTablesBridge("applyScoreSort", { rowIds, mode: courSysScoreSortMode }, 20000);
            if (!response || !response.ok) {
                setCourSysRowsInOrder(sortedRows);
                const liveTable = getCourSysTable();
                if (liveTable) liveTable.dataset.sfuRmpScoreSortLastSignature = sortSignature;
            } else {
                const liveTable = getCourSysTable();
                if (liveTable) {
                    liveTable.dataset.sfuRmpScoreSortRendered = "true";
                    liveTable.dataset.sfuRmpScoreSortLastSignature = sortSignature;
                    if (isTakenCourseHidingActive(loadSettings())) {
                        liveTable.dataset.sfuTakenCourseFilterRendered = "true";
                        appliedTakenCourseFilterKeys.set(liveTable, getTakenCourseFilterKey());
                    }
                }
                updateCourSysRowStriping(getCourSysBodyRows());
            }
        } else {
            setCourSysRowsInOrder(sortedRows);
            const liveTable = getCourSysTable();
            if (liveTable) {
                liveTable.dataset.sfuRmpScoreSortRendered = "true";
                liveTable.dataset.sfuRmpScoreSortLastSignature = sortSignature;
            }
        }

        courSysScoreSortNeedsRefresh = false;
        triggerCourSysScoreSortCompletePulse();
    }

    function applyCourSysScoreSort() {
        clearCourSysTakenCoursePreview();
        const generation = ++courSysScoreSortGeneration;

        if (courSysScoreSortApplying) {
            courSysScoreSortPending = true;
            updateCourSysScoreSortControl();
            return;
        }

        clearCourSysScoreSortCompletePulse(false);
        courSysScoreSortApplying = true;
        updateCourSysScoreSortControl();
        applyCourSysScoreSortInternal(generation).catch(() => {
            // Keep the page usable if the DataTables bridge or a large CourSys draw fails.
        }).finally(() => {
            courSysScoreSortApplying = false;
            if (courSysScoreSortPending && courSysScoreSortMode !== "off" && courSysScoreSortNeedsRefresh) {
                courSysScoreSortPending = false;
                scheduleCourSysScoreSort(250);
            } else {
                courSysScoreSortPending = false;
            }
            updateCourSysScoreSortControl();
        });
    }

    function scheduleCourSysScoreSort(delay = 120) {
        if (courSysScoreSortMode === "off") return;
        if (!courSysScoreSortNeedsRefresh && !courSysScoreSortApplying) return;
        if (courSysScoreSortTimer) window.clearTimeout(courSysScoreSortTimer);
        courSysScoreSortTimer = window.setTimeout(() => {
            courSysScoreSortTimer = null;
            updateCourSysScoreSortControl();
            applyCourSysScoreSort();
        }, delay);
        updateCourSysScoreSortControl();
    }

    function notifyCourSysScoreUpdated(pill) {
        const table = pill?.closest?.("#courses");
        if (!table || courSysScoreSortMode === "off") return;
        if (courSysScoreSortApplying || courSysScoreSortHydrating) return;
        courSysScoreSortNeedsRefresh = true;
        scheduleCourSysScoreSort(table.dataset.sfuRmpScoreSortRendered === "true" ? 650 : 350);
    }

    function getCourSysScoreSortHeader() {
        const table = getCourSysTable();
        const headers = Array.from(table?.tHead?.querySelectorAll?.("th") || []);
        return headers.find((header) => {
            const label = `${header.getAttribute("aria-label") || ""} ${header.textContent || ""}`
                .replace(/\s+/g, " ")
                .trim()
                .toLowerCase();
            return label.includes("instructor");
        }) || null;
    }

    function ensureCourSysScoreSortScopeControl(header) {
        if (!header) return null;
        let wrap = header.querySelector('.sfu-rmp-score-sort-scope');
        if (wrap) return wrap;

        wrap = document.createElement('span');
        wrap.className = 'sfu-rmp-score-sort-scope';
        wrap.innerHTML = `
            <button type="button" data-sfu-rmp-score-sort-scope="overall" aria-label="Sort by overall professor score">Overall</button>
            <button type="button" data-sfu-rmp-score-sort-scope="course" aria-label="Sort by course-specific professor score">Course</button>
        `;

        const handleScopeEvent = (event) => {
            const button = event.target?.closest?.('button[data-sfu-rmp-score-sort-scope]');
            if (!button || !wrap.contains(button)) return;
            event.preventDefault();
            event.stopPropagation();
            if (typeof event.stopImmediatePropagation === "function") event.stopImmediatePropagation();
            activateCourSysScoreSortScope(button.dataset.sfuRmpScoreSortScope);
        };

        wrap.addEventListener('click', handleScopeEvent, true);
        wrap.addEventListener('mousedown', (event) => {
            event.stopPropagation();
            if (typeof event.stopImmediatePropagation === "function") event.stopImmediatePropagation();
        }, true);
        wrap.addEventListener('pointerdown', (event) => {
            event.stopPropagation();
            if (typeof event.stopImmediatePropagation === "function") event.stopImmediatePropagation();
        }, true);
        wrap.addEventListener('keydown', (event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            handleScopeEvent(event);
        }, true);

        header.appendChild(wrap);
        return wrap;
    }

    function updateCourSysScoreSortScopeControl(header) {
        const wrap = ensureCourSysScoreSortScopeControl(header);
        if (!wrap) return;
        const scope = getCourSysScoreSortScope();
        wrap.querySelectorAll('button[data-sfu-rmp-score-sort-scope]').forEach((button) => {
            const active = button.dataset.sfuRmpScoreSortScope === scope;
            button.classList.toggle('active', active);
            button.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
    }

    function activateCourSysScoreSortScope(scope) {
        if (!["overall", "course"].includes(scope)) return;
        const before = loadSettings();
        const changed = before.ratingScope !== scope || before.courSysScoreSortScope !== scope;
        const settings = normalizeSettings({ ...before, ratingScope: scope, courSysScoreSortScope: scope });

        saveSettings(settings);
        renderSettingsMenuControls(settings);
        updateCourSysScoreSortControl();
        if (changed) appendActionLog('coursys.scoreSort.scopeChanged', { scope, sortMode: courSysScoreSortMode });

        // Overall/Course changes only the rating source. It must NOT turn sorting on by itself.
        // If sorting is already active, keep the current arrow direction and re-sort.
        // If sorting is off, keep the native/unsorted CourSys order.
        if (changed) {
            refreshRatingSourceWithoutDroppingScoreSort({ startSortIfOff: false });
        } else {
            updateCourSysScoreSortControl();
        }
    }

    function clearCourSysScoreSortCompletePulse(update = true) {
        if (courSysScoreSortCompletePulseTimer) {
            window.clearTimeout(courSysScoreSortCompletePulseTimer);
            courSysScoreSortCompletePulseTimer = null;
        }
        courSysScoreSortCompletePulse = false;
        if (update) updateCourSysScoreSortControl();
    }

    function triggerCourSysScoreSortCompletePulse() {
        if (courSysScoreSortCompletePulseTimer) {
            window.clearTimeout(courSysScoreSortCompletePulseTimer);
        }

        courSysScoreSortCompletePulse = true;
        updateCourSysScoreSortControl();

        courSysScoreSortCompletePulseTimer = window.setTimeout(() => {
            courSysScoreSortCompletePulseTimer = null;
            courSysScoreSortCompletePulse = false;
            updateCourSysScoreSortControl();
        }, 1400);
    }

    function cancelCourSysScoreSortTimer() {
        if (courSysScoreSortTimer) {
            window.clearTimeout(courSysScoreSortTimer);
            courSysScoreSortTimer = null;
        }
        updateCourSysScoreSortControl();
    }

    function isCourSysScoreSortLoading() {
        return (
            courSysScoreSortApplying ||
            courSysScoreSortPending ||
            courSysScoreSortHydrating ||
            Boolean(courSysScoreSortTimer)
        );
    }

    function getCourSysScoreSortAriaLabel() {
        const scopeLabel = getCourSysScoreSortScope() === "course" ? "course" : "overall";
        if (courSysScoreSortMode === "desc") return `Instructor(s): sorted by ${scopeLabel} RMP score descending. Activate to sort ascending.`;
        if (courSysScoreSortMode === "asc") return `Instructor(s): sorted by ${scopeLabel} RMP score ascending. Activate to turn RMP score sorting off.`;
        return `Instructor(s): activate to sort by ${scopeLabel} RMP score descending.`;
    }

    function clearCourSysNativeSortedHeaders(table, activeHeader) {
        if (!table || courSysScoreSortMode === "off") return;
        Array.from(table.tHead?.querySelectorAll?.("th") || []).forEach((header) => {
            if (header === activeHeader) return;
            if (!header.classList.contains("sorting_asc") && !header.classList.contains("sorting_desc")) return;
            header.classList.remove("sorting_asc", "sorting_desc");
            header.classList.add("sorting");
            header.removeAttribute("aria-sort");
        });
    }

    function updateCourSysScoreSortControl() {
        const table = getCourSysTable();
        const header = getCourSysScoreSortHeader();
        if (!table || !header) return;

        table.classList.toggle("sfu-rmp-score-sort-active", courSysScoreSortMode !== "off");
        header.classList.add("sfu-rmp-score-sort-th");
        header.classList.remove(
            "sfu-rmp-score-sort-off",
            "sfu-rmp-score-sort-asc",
            "sfu-rmp-score-sort-desc",
            "sfu-rmp-score-sort-loading",
            "sfu-rmp-score-sort-complete",
            "sorting",
            "sorting_asc",
            "sorting_desc",
            "sorting_disabled"
        );

        const sortIsLoading = isCourSysScoreSortLoading();
        header.classList.add(`sfu-rmp-score-sort-${courSysScoreSortMode}`);
        header.classList.toggle("sfu-rmp-score-sort-loading", sortIsLoading);
        header.classList.toggle("sfu-rmp-score-sort-complete", courSysScoreSortCompletePulse && !sortIsLoading);
        if (courSysScoreSortMode === "asc") {
            header.classList.add("sorting_asc");
        } else if (courSysScoreSortMode === "desc") {
            header.classList.add("sorting_desc");
        } else {
            header.classList.add("sorting");
        }

        header.dataset.sfuRmpScoreSortMode = courSysScoreSortMode;
        header.setAttribute("tabindex", "0");
        header.removeAttribute("title");
        header.setAttribute("aria-label", getCourSysScoreSortAriaLabel());
        if (courSysScoreSortMode === "asc") {
            header.setAttribute("aria-sort", "ascending");
        } else if (courSysScoreSortMode === "desc") {
            header.setAttribute("aria-sort", "descending");
        } else {
            header.removeAttribute("aria-sort");
        }

        updateCourSysScoreSortScopeControl(header);
        clearCourSysNativeSortedHeaders(table, header);
    }

    function cycleCourSysScoreSortMode() {
        if (courSysScoreSortMode === "off") courSysScoreSortMode = "desc";
        else if (courSysScoreSortMode === "desc") courSysScoreSortMode = "asc";
        else courSysScoreSortMode = "off";
        courSysScoreSortNeedsRefresh = true;
        applyCourSysScoreSort();
    }

    function resetCourSysScoreSortForNativeSort() {
        if (courSysScoreSortMode === "off") return Promise.resolve(false);
        courSysScoreSortMode = "off";
        courSysScoreSortNeedsRefresh = false;
        cancelCourSysScoreSortTimer();
        clearCourSysScoreSortCompletePulse(false);
        const table = getCourSysTable();
        if (table) {
            delete table.dataset.sfuRmpScoreSortRendered;
            delete table.dataset.sfuRmpScoreSortLastSignature;
        }
        updateCourSysScoreSortControl();
        return clearCourSysScoreSortBridge(true).then(() => true).catch(() => true);
    }

    function isCourSysScoreSortActiveOrRendered() {
        const table = getCourSysTable();
        return courSysScoreSortMode !== "off"
            || table?.dataset?.sfuRmpScoreSortRendered === "true"
            || table?.dataset?.sfuTakenCourseFilterRendered === "true";
    }

    function scheduleCourSysParameterReloadFallback() {
        if (courSysScoreSortParameterDrawTimer) {
            window.clearTimeout(courSysScoreSortParameterDrawTimer);
        }

        courSysScoreSortParameterDrawTimer = window.setTimeout(() => {
            courSysScoreSortParameterDrawTimer = null;
            clearCourSysScoreSortBridge(true, { clearBackgroundCache: true }).catch(() => {});
        }, 350);
    }

    function resetCourSysScoreSortForParameterChange(options = {}) {
        if (!isCourSysScoreSortActiveOrRendered()) return false;

        courSysScoreSortMode = "off";
        courSysScoreSortNeedsRefresh = false;
        courSysScoreSortPending = false;
        courSysScoreSortHydrating = false;
        if (courSysScoreSortTimer) {
            window.clearTimeout(courSysScoreSortTimer);
            courSysScoreSortTimer = null;
        }
        clearCourSysScoreSortCompletePulse(false);

        const table = getCourSysTable();
        if (table) {
            delete table.dataset.sfuRmpScoreSortRendered;
            delete table.dataset.sfuRmpScoreSortLastSignature;
            delete table.dataset.sfuTakenCourseFilterRendered;
            appliedTakenCourseFilterKeys.delete(table);
        }
        courSysTakenCourseFilterGeneration += 1;

        updateCourSysScoreSortControl();

        // Important: for text input we use a lightweight bridge restore. The old full restore
        // removed helper sort keys from every row and blocked the input event, so typed digits
        // could appear about a second late on large CourSys tables.
        clearCourSysScoreSortBridge(false, {
            clearBackgroundCache: true,
            fastInput: Boolean(options.fastInput)
        }).catch(() => {});

        if (options.forceReloadFallback) {
            scheduleCourSysParameterReloadFallback();
        }

        return true;
    }

    function isCourSysFilterParameterTarget(target) {
        const element = target?.closest?.("input, select, textarea, button, a, label");
        if (!element) return false;
        if (element.closest("#sfu-rmp-menu, #sfu-coursys-hide-taken")) return false;
        if (element.closest(".sfu-rmp-prof-wrapper, .sfu-rmp-rating-badge, .sfu-rmp-score-pill, .sfu-cd-pill")) return false;
        if (element.closest("#courses")) return false;

        if (element.closest("#filterform")) return true;

        const name = (element.getAttribute("name") || "").toLowerCase();
        const id = (element.getAttribute("id") || "").toLowerCase();
        return /^(semester|subject|number|section|instructor|campus|mode|crstitle|wqb|space|xlist)$/.test(name)
            || /^id_(semester|subject|number|section|instructor|campus|mode|crstitle|wqb_|space_|xlist_)/.test(id);
    }

    function isCourSysTextFilterParameterTarget(target) {
        const element = target?.closest?.("input, textarea");
        if (!element || !isCourSysFilterParameterTarget(element)) return false;
        if (element.tagName === "TEXTAREA") return true;
        const type = (element.getAttribute("type") || "text").toLowerCase();
        return /^(text|search|number|tel|url|email|password)?$/.test(type);
    }

    function ensureCourSysParameterResetHandlers() {
        if (document.documentElement?.dataset?.sfuRmpParameterResetBound === "true") return;
        if (document.documentElement) document.documentElement.dataset.sfuRmpParameterResetBound = "true";

        const handleTextInputEvent = (event) => {
            if (!isCourSysScoreSortActiveOrRendered()) return;
            if (!isCourSysTextFilterParameterTarget(event.target)) return;
            resetCourSysScoreSortForParameterChange({ fastInput: true });
        };

        const handleUiEvent = (event) => {
            if (!isCourSysScoreSortActiveOrRendered()) return;
            if (!isCourSysFilterParameterTarget(event.target)) return;
            resetCourSysScoreSortForParameterChange();
        };

        document.addEventListener("beforeinput", handleTextInputEvent, true);
        document.addEventListener("input", handleTextInputEvent, true);
        document.addEventListener("change", handleUiEvent, true);
        document.addEventListener("submit", (event) => {
            if (!isCourSysScoreSortActiveOrRendered()) return;
            if (event.target?.closest?.("#filterform")) resetCourSysScoreSortForParameterChange();
        }, true);
        document.addEventListener("keydown", (event) => {
            if (event.key !== "Enter") return;
            if (!isCourSysScoreSortActiveOrRendered()) return;
            if (!isCourSysFilterParameterTarget(event.target)) return;
            resetCourSysScoreSortForParameterChange();
        }, true);

        window.addEventListener("hashchange", () => {
            resetCourSysScoreSortForParameterChange({ forceReloadFallback: true });
        }, true);
        window.addEventListener("popstate", () => {
            resetCourSysScoreSortForParameterChange({ forceReloadFallback: true });
        }, true);
    }

    function removeCourSysScoreSortControl() {
        cancelCourSysScoreSortTimer();
        clearCourSysScoreSortCompletePulse(false);
        const oldControl = document.getElementById("sfu-rmp-score-sort-control");
        if (oldControl) oldControl.remove();
        document.querySelectorAll('.sfu-rmp-score-sort-scope').forEach((node) => node.remove());
        const table = getCourSysTable();
        if (table) {
            table.classList.remove("sfu-rmp-score-sort-active");
            delete table.dataset.sfuRmpScoreSortRendered;
            delete table.dataset.sfuRmpScoreSortLastSignature;
        }
        const header = getCourSysScoreSortHeader();
        if (!header) return;
        header.classList.remove(
            "sfu-rmp-score-sort-th",
            "sfu-rmp-score-sort-off",
            "sfu-rmp-score-sort-asc",
            "sfu-rmp-score-sort-desc",
            "sfu-rmp-score-sort-loading",
            "sfu-rmp-score-sort-complete",
            "sorting_asc",
            "sorting_desc",
            "sorting_disabled"
        );
        header.classList.add("sorting");
        header.removeAttribute("title");
        header.removeAttribute("aria-sort");
        delete header.dataset.sfuRmpScoreSortMode;
    }

    function replayCourSysNativeSortClick(header) {
        if (!header) return;
        header.dataset.sfuRmpNativeSortReplay = "true";
        window.setTimeout(() => {
            try {
                header.dispatchEvent(new MouseEvent("click", {
                    bubbles: true,
                    cancelable: true,
                    view: window
                }));
            } finally {
                delete header.dataset.sfuRmpNativeSortReplay;
            }
        }, 0);
    }

    function ensureCourSysNativeSortResetHandlers(table) {
        if (!table || table.dataset.sfuRmpNativeSortResetBound === "true") return;
        table.dataset.sfuRmpNativeSortResetBound = "true";

        table.addEventListener("click", (event) => {
            const header = event.target?.closest?.("thead th");
            if (!header || header.classList.contains("sfu-rmp-score-sort-th")) return;
            if (header.dataset.sfuRmpNativeSortReplay === "true") return;
            if (courSysScoreSortMode === "off") return;
            event.preventDefault();
            event.stopImmediatePropagation();
            resetCourSysScoreSortForNativeSort().finally(() => replayCourSysNativeSortClick(header));
        }, true);

        table.addEventListener("keydown", (event) => {
            if (event.key !== "Enter" && event.key !== " ") return;
            const header = event.target?.closest?.("thead th");
            if (!header || header.classList.contains("sfu-rmp-score-sort-th")) return;
            if (header.dataset.sfuRmpNativeSortReplay === "true") return;
            if (courSysScoreSortMode === "off") return;
            event.preventDefault();
            event.stopImmediatePropagation();
            resetCourSysScoreSortForNativeSort().finally(() => replayCourSysNativeSortClick(header));
        }, true);
    }

    function ensureCourSysScoreSortControl() {
        const settings = loadSettings();
        const table = getCourSysTable();
        const header = getCourSysScoreSortHeader();

        if (!table || !header || !settings.scorePillsEnabled || !settings.courSysScoreSortEnabled) {
            const hadRenderedSort = courSysScoreSortMode !== "off" || table?.dataset.sfuRmpScoreSortRendered === "true";
            courSysScoreSortMode = "off";
            removeCourSysScoreSortControl();
            if (hadRenderedSort) clearCourSysScoreSortBridge(true).catch(() => {});
            return;
        }

        ensureCourSysNativeSortResetHandlers(table);
        ensureCourSysParameterResetHandlers();
        header.classList.add("sfu-rmp-score-sort-th");

        ensureCourSysScoreSortScopeControl(header);

        if (header.dataset.sfuRmpScoreSortBound !== "true") {
            header.dataset.sfuRmpScoreSortBound = "true";
            header.addEventListener("click", (event) => {
                const scopeButton = event.target?.closest?.('button[data-sfu-rmp-score-sort-scope]');
                if (scopeButton) {
                    event.preventDefault();
                    event.stopPropagation();
                    if (typeof event.stopImmediatePropagation === "function") event.stopImmediatePropagation();
                    activateCourSysScoreSortScope(scopeButton.dataset.sfuRmpScoreSortScope);
                    return;
                }
                if (event.target?.closest?.('.sfu-rmp-score-sort-scope')) {
                    event.preventDefault();
                    event.stopPropagation();
                    if (typeof event.stopImmediatePropagation === "function") event.stopImmediatePropagation();
                    return;
                }
                event.preventDefault();
                event.stopPropagation();
                cycleCourSysScoreSortMode();
            }, true);
            header.addEventListener("keydown", (event) => {
                const scopeButton = event.target?.closest?.('button[data-sfu-rmp-score-sort-scope]');
                if (scopeButton) {
                    if (event.key !== "Enter" && event.key !== " ") return;
                    event.preventDefault();
                    event.stopPropagation();
                    if (typeof event.stopImmediatePropagation === "function") event.stopImmediatePropagation();
                    activateCourSysScoreSortScope(scopeButton.dataset.sfuRmpScoreSortScope);
                    return;
                }
                if (event.target?.closest?.('.sfu-rmp-score-sort-scope')) return;
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                event.stopPropagation();
                cycleCourSysScoreSortMode();
            }, true);
        }

        updateCourSysScoreSortControl();
    }


    const COURSYS_SUBJECT_PRIORITY = Object.freeze({
        // Common SFU subjects that users usually expect before similar-looking codes.
        CMPT: 10000,
        BUS: 9800,
        MATH: 9600,
        MACM: 9400,
        STAT: 9300,
        ECON: 9200,
        PSYC: 9100,
        BISC: 9000,
        CHEM: 8900,
        PHYS: 8800,
        CRIM: 8700,
        HSCI: 8600,
        ENSC: 8500,
        IAT: 8400,
        CMNS: 8300,
        MSE: 8200,
        CA: 8100,
        GEOG: 8000,
        ENGL: 7900,
        HIST: 7800,
        POL: 7700,
        SA: 7600,
        EDUC: 7500,
        FPA: 7400,
        HUM: 7300,
        LING: 7200,
        PHIL: 7100,
        REM: 7000,
        PUB: 6900,
        WL: 6800
    });

    let courSysSubjectPopularityCache = null;
    let courSysPinnedSubjects = null;
    let courSysSubjectPinsLoading = null;
    let courSysSubjectPinsRevision = 0;

    function normalizeCourSysSubjectPins(value) {
        return Array.from(new Set((Array.isArray(value) ? value : []).map(code=>String(code).trim().toUpperCase()).filter(code=>/^[A-Z]{2,6}$/.test(code))));
    }

    function getCourSysPinnedSubjects() {
        if(courSysPinnedSubjects===null){
            try{courSysPinnedSubjects=normalizeCourSysSubjectPins(JSON.parse(localStorage.getItem(SUBJECT_PREFERENCES_KEY) || '{}').pinnedSubjects);}catch{courSysPinnedSubjects=[];}
        }
        return courSysPinnedSubjects;
    }

    function refreshCourSysSubjectPreferences() {
        document.querySelectorAll('.sfu-coursys-subject-search').forEach(wrapper=>wrapper._sfuRefreshSubjectSuggestions?.());
    }

    function loadCourSysSubjectPins() {
        getCourSysPinnedSubjects();
        if(courSysSubjectPinsLoading)return courSysSubjectPinsLoading;
        const revision=courSysSubjectPinsRevision;
        courSysSubjectPinsLoading=(async()=>{
            try{
                if(typeof chrome==='undefined'||!chrome.storage?.local)return;
                const stored=await chrome.storage.local.get(SUBJECT_PREFERENCES_KEY);
                if(revision!==courSysSubjectPinsRevision||!stored[SUBJECT_PREFERENCES_KEY])return;
                courSysPinnedSubjects=normalizeCourSysSubjectPins(stored[SUBJECT_PREFERENCES_KEY].pinnedSubjects);
                localStorage.setItem(SUBJECT_PREFERENCES_KEY,JSON.stringify({pinnedSubjects:courSysPinnedSubjects}));
                refreshCourSysSubjectPreferences();
            }catch{ /* Origin storage remains available if extension storage is temporarily unavailable. */ }
        })();
        return courSysSubjectPinsLoading;
    }

    function toggleCourSysSubjectPin(subject) {
        const code=normalizeCourSysSubjectPins([subject])[0];if(!code)return;
        const pins=getCourSysPinnedSubjects();
        courSysPinnedSubjects=pins.includes(code)?pins.filter(c=>c!==code):[...pins,code];
        courSysSubjectPinsRevision++;
        const value={pinnedSubjects:courSysPinnedSubjects};
        try{localStorage.setItem(SUBJECT_PREFERENCES_KEY,JSON.stringify(value));}catch{}
        try{if(typeof chrome!=='undefined')chrome.storage?.local?.set({[SUBJECT_PREFERENCES_KEY]:value}).catch(()=>{});}catch{}
        refreshCourSysSubjectPreferences();
    }

    function getCourSysCompletedSubjectCounts(settings) {
        const completed=new Set();
        for(const semester of settings.takenCourseSemesters || [])for(const record of semester.courseRecords || []){
            const course=normalizeCourseCodeForSettings(record.course),grade=cleanText(record.grade).toUpperCase(),status=cleanText(record.status).toLowerCase();
            if(!course||/X99$/.test(course)||/^(?:F|FD|N|NC|WD|WE|W|AU|DE|GN)$/.test(grade)||/progress|enrolled|current|planned|future/.test(status)||grade==='IP')continue;
            if(/transfer/.test(status)||/^(?:A[+-]?|B[+-]?|C[+-]?|D|P|CR|S|AEG)$/.test(grade))completed.add(course);
        }
        const counts={};for(const course of completed){const subject=course.match(/^[A-Z]+/)?.[0];if(subject)counts[subject]=(counts[subject] || 0)+1;}
        return counts;
    }

    function getCourSysDefaultSubjectOptions(options,settings,pins=getCourSysPinnedSubjects()) {
        const counts=getCourSysCompletedSubjectCounts(settings),byCode=new Map(options.filter(o=>o.value).map(o=>[o.value.toUpperCase(),o]));
        const pinned=pins.flatMap(code=>byCode.has(code)?[{...byCode.get(code),completedCount:counts[code] || 0,pinned:true,defaultGroup:'Pinned'}]:[]);
        const suggested=[...byCode.values()].filter(o=>counts[o.value.toUpperCase()]&&!pins.includes(o.value.toUpperCase())).sort((a,b)=>(counts[b.value.toUpperCase()]-counts[a.value.toUpperCase()])||a.value.localeCompare(b.value)).slice(0,Math.max(0,3-pinned.length)).map(o=>({...o,completedCount:counts[o.value.toUpperCase()],pinned:false,defaultGroup:'Most completed'}));
        const all=options.find(o=>!o.value);
        return [...pinned,...suggested,...(all?[{...all,defaultGroup:''}]:[])];
    }

    function getCourSysSubjectPopularityMap() {
        if (courSysSubjectPopularityCache) return courSysSubjectPopularityCache;
        const counts = Object.create(null);
        try {
            const map = window.SFU_COURSEDIGGERS_PREBUILT_MAP || {};
            Object.keys(map).forEach((courseCode) => {
                const match = String(courseCode || "").match(/^([A-Z]+)(?=\d)/);
                if (!match) return;
                counts[match[1]] = (counts[match[1]] || 0) + 1;
            });
        } catch (_) {
            // Keep autocomplete usable even if the optional prebuilt map is unavailable.
        }
        courSysSubjectPopularityCache = counts;
        return counts;
    }

    function getCourSysSubjectPriority(subject) {
        const code = String(subject || "").toUpperCase();
        const manual = COURSYS_SUBJECT_PRIORITY[code] || 0;
        const counts = getCourSysSubjectPopularityMap();
        const popularity = Math.min(Number(counts[code] || 0), 999);
        return manual + popularity;
    }

    function getCourSysSubjectOptions(select) {
        return Array.from(select?.options || []).map((option) => {
            const value = option.value || "";
            const label = cleanText(option.textContent || value || "all");
            return {
                value,
                label,
                normalized: stripAccents(cleanText(`${value || ""} ${option.textContent || ""}`)).toLowerCase(),
                aliases: (COURSYS_SUBJECT_ALIASES[value.toUpperCase()] || []).map(normalizeCourSysSubjectAlias),
                priority: value ? getCourSysSubjectPriority(value) : Number.MAX_SAFE_INTEGER
            };
        }).filter((option) => option.label);
    }

    function removeCourSysSubjectSearch() {
        document.querySelectorAll(".sfu-coursys-subject-search").forEach((node) => {
            try { node._sfuSubjectLayoutController?.abort?.(); } catch (_) {}
            node.remove();
        });
        document.querySelectorAll(".sfu-coursys-subject-suggestions[data-sfu-subject-floating='true']").forEach((node) => node.remove());
        const select = document.querySelector("#id_subject, select[name='subject']");
        if (!select) return;
        if (select.dataset.sfuSubjectSearchOriginalDisplay !== undefined) {
            select.style.display = select.dataset.sfuSubjectSearchOriginalDisplay;
        } else {
            select.style.removeProperty("display");
        }
        delete select.dataset.sfuSubjectSearchAttached;
        delete select.dataset.sfuSubjectSearchOriginalDisplay;
    }

    function syncCourSysSubjectSearchInput(wrapper, select, { force = false } = {}) {
        const input = wrapper.querySelector(".sfu-coursys-subject-search-input");
        if (!input) return;
        if (!force && input.dataset.sfuSubjectEditing === "true") return;
        const selected = select.options[select.selectedIndex];
        input.value = selected && selected.value ? selected.value : "";
        input.placeholder = selected && selected.value ? selected.textContent : "all";
    }

    function processCourSysHideTakenControl(settings) {
        if (location.hostname !== "coursys.sfu.ca") return;

        let filter = document.getElementById("sfu-coursys-hide-taken");
        if (!settings.helperEnabled) {
            filter?.remove();
            return;
        }

        if (!filter) {
            const crosslisted = document.querySelector("#filterform input[name='xlist']")?.closest("li");
            if (!crosslisted || !getCourSysTable()) return;

            filter = document.createElement("li");
            filter.id = "sfu-coursys-hide-taken";
            filter.innerHTML = `
                <div class="sfu-coursys-hide-taken-heading">
                    <label for="sfu-coursys-hide-taken-checkbox">Hide taken</label>
                    <button type="button" popovertarget="sfu-coursys-hide-taken-help" aria-label="About Hide taken"
                        title="Hides completed courses. Click for import instructions.">[?]</button>
                </div>
                <span class="field"><span class="field">
                    <label for="sfu-coursys-hide-taken-checkbox"><input type="checkbox" id="sfu-coursys-hide-taken-checkbox"></label>
                </span></span>
                <div id="sfu-coursys-hide-taken-help" popover>
                    This filter hides courses you've already completed. To use it, import your course history in SFU Helper.
                    <a class="sfu-coursys-hide-taken-import" target="_blank" rel="noopener">Import course history</a>
                    <span class="sfu-coursys-hide-taken-status" role="status"></span>
                </div>
            `;
            const checkbox = filter.querySelector("input");
            // This setting must not trigger CourSys's native filter events or form submission data.
            checkbox.addEventListener("input", (event) => event.stopPropagation());
            checkbox.addEventListener("change", (event) => {
                event.stopPropagation();
                setSegmentValue("takenCoursesHideEnabled", checkbox.checked ? "on" : "off");
            });
            const importLink = filter.querySelector(".sfu-coursys-hide-taken-import");
            const status = filter.querySelector(".sfu-coursys-hide-taken-status");
            importLink.href = chrome.runtime.getURL("taken-courses.html");
            importLink.addEventListener("click", (event) => {
                event.preventDefault();
                event.stopPropagation();
                status.textContent = "";
                openExtensionPage("taken-courses.html").catch(() => {
                    status.textContent = "Open Course Planner from the SFU Helper popup.";
                });
            });
            crosslisted.after(filter);
        }

        filter.querySelector("input").checked = settings.takenCoursesHideEnabled;
    }

    // Common CourSys subjects in English, French, Spanish, Mandarin/Cantonese,
    // Punjabi, Arabic, Hindi, Tagalog, and Italian. Match against native options.
    const COURSYS_SUBJECT_ALIASES = {
        CMPT: ["computer science", "informatique", "informática", "ciencias de la computación", "计算机科学", "計算機科學", "电脑科学", "電腦科學", "電腦", "ਕੰਪਿਊਟਰ ਵਿਗਿਆਨ", "علوم الحاسوب", "علوم الكمبيوتر", "कंप्यूटर विज्ञान", "agham pangkompyuter", "informatica", "информатика"],
        MATH: ["mathématiques", "matemáticas", "数学", "數學", "ਗਣਿਤ", "رياضيات", "गणित", "matematika", "matematica", "математика"],
        STAT: ["statistiques", "estadística", "统计学", "統計學", "ਅੰਕੜਾ ਵਿਗਿਆਨ", "إحصاء", "सांख्यिकी", "estadistika", "statistica", "статистика"],
        PHYS: ["physique", "física", "物理", "ਭੌਤਿਕ ਵਿਗਿਆਨ", "فيزياء", "भौतिकी", "pisika", "fisica", "физика"],
        CHEM: ["chimie", "química", "化学", "化學", "ਰਸਾਇਣ ਵਿਗਿਆਨ", "كيمياء", "रसायन विज्ञान", "kimika", "chimica", "химия"],
        BISC: ["biologie", "biología", "生物学", "生物學", "ਜੀਵ ਵਿਗਿਆਨ", "علم الأحياء", "जीव विज्ञान", "biyolohiya", "biologia", "биология"],
        ECON: ["économie", "economía", "经济学", "經濟學", "ਅਰਥ ਸ਼ਾਸਤਰ", "اقتصاد", "अर्थशास्त्र", "ekonomiks", "economia", "экономика"],
        PSYC: ["psychologie", "psicología", "心理学", "心理學", "ਮਨੋਵਿਗਿਆਨ", "علم النفس", "मनोविज्ञान", "sikolohiya", "psicologia", "психология"],
        HIST: ["histoire", "historia", "历史", "歷史", "ਇਤਿਹਾਸ", "تاريخ", "इतिहास", "kasaysayan", "storia", "история"],
        GEOG: ["géographie", "geografía", "地理", "ਭੂਗੋਲ", "جغرافيا", "भूगोल", "heograpiya", "geografia", "география"],
        BUS: ["administration des affaires", "administración de empresas", "工商管理", "ਵਪਾਰ ਪ੍ਰਬੰਧਨ", "إدارة الأعمال", "व्यवसाय प्रशासन", "pamamahala ng negosyo", "amministrazione aziendale", "бизнес"],
        ENGL: ["anglais", "inglés", "英语", "英語", "ਅੰਗਰੇਜ਼ੀ", "إنجليزي", "अंग्रेज़ी", "ingles", "inglese", "английский"],
        FREN: ["français", "francés", "法语", "法語", "ਫ਼ਰਾਂਸੀਸੀ", "فرنسي", "फ़्रेंच", "pranses", "francese", "французский"]
    };

    function normalizeCourSysSubjectAlias(value) {
        return stripAccents(value.normalize("NFKC").toLowerCase())
            .replace(/[ـ\u064B-\u065F\u0670]/g, "")
            .replace(/[أإآ]/g, "ا");
    }

    function courSysSubjectSearchQueries(query) {
        if (!/[а-яё]/.test(query)) return [normalizeCourSysSubjectAlias(query)].filter(Boolean);
        const cyrillicKeys = "йцукенгшщзхъфывапролджэячсмитьбюё";
        const latinKeys = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`";
        const transliteration = {
            а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "yo", ж: "zh", з: "z", и: "i", й: "y",
            к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u",
            ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh", щ: "shch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya"
        };
        const keys = [...query].map(letter => latinKeys[cyrillicKeys.indexOf(letter)] ?? letter).join("");
        const transliterate = c => [...query].map(letter =>
            letter === "с" ? c : (transliteration[letter] ?? letter)).join("");
        return [...new Set([query, keys, transliterate("c"), transliterate("s")].map(normalizeCourSysSubjectAlias))].filter(Boolean);
    }

    function processCourSysSubjectSearch(settings = loadSettings()) {
        const select = document.querySelector("#id_subject, select[name='subject']");
        if (!select) return false;

        const shouldEnable = Boolean(settings.helperEnabled && settings.rmpCourSysEnabled && settings.courSysSubjectSearchEnabled);
        if (!shouldEnable) {
            removeCourSysSubjectSearch();
            return false;
        }

        if (select.dataset.sfuSubjectSearchAttached === "true") {
            const wrapper = document.querySelector(`.sfu-coursys-subject-search[data-sfu-subject-for="${select.id || "id_subject"}"]`);
            if (wrapper) {syncCourSysSubjectSearchInput(wrapper, select);wrapper._sfuRefreshSubjectSuggestions?.();}
            return true;
        }

        let options = getCourSysSubjectOptions(select);
        if (!options.length) return false;

        select.dataset.sfuSubjectSearchAttached = "true";
        select.dataset.sfuSubjectSearchOriginalDisplay = select.style.display || "";
        select.style.display = "none";

        const wrapper = document.createElement("div");
        wrapper.className = "sfu-coursys-subject-search";
        wrapper.dataset.sfuSubjectFor = select.id || "id_subject";
        wrapper.innerHTML = `
            <div class="sfu-coursys-subject-field">
                <input type="text" class="sfu-coursys-subject-search-input" role="combobox" aria-autocomplete="list" autocomplete="off" spellcheck="false" aria-label="Search CourSys subject" placeholder="all">
                <button type="button" class="sfu-coursys-subject-browse" aria-label="Browse all subjects" aria-haspopup="listbox"><span aria-hidden="true">▾</span></button>
            </div>
            <div class="sfu-coursys-subject-shortcuts" role="group" aria-label="Subject shortcuts"></div>
        `;
        select.parentNode.insertBefore(wrapper, select);

        const input = wrapper.querySelector(".sfu-coursys-subject-search-input");
        const browse = wrapper.querySelector(".sfu-coursys-subject-browse");
        const shortcuts = wrapper.querySelector(".sfu-coursys-subject-shortcuts");
        const suggestions = document.createElement("div");
        const suggestionId = `sfu-coursys-subject-suggestions-${Math.random().toString(36).slice(2, 9)}`;
        suggestions.id = suggestionId;
        suggestions.className = "sfu-coursys-subject-suggestions";
        suggestions.dataset.sfuSubjectFloating = "true";
        suggestions.hidden = true;
        suggestions.setAttribute("role", "listbox");
        suggestions.setAttribute("aria-label", "CourSys subjects");
        document.body.appendChild(suggestions);
        input.setAttribute("aria-controls", suggestionId);
        input.setAttribute("aria-expanded", "false");
        browse.setAttribute("aria-controls", suggestionId);
        browse.setAttribute("aria-expanded", "false");

        const layoutController = typeof AbortController === "function" ? new AbortController() : null;
        wrapper._sfuSubjectLayoutController = layoutController;

        let subjectSuggestionLayoutFrame = 0;
        function positionSubjectSuggestions() {
            if (suggestions.hidden || !input.isConnected) return;
            const viewportWidth = Math.max(document.documentElement.clientWidth || 0, window.innerWidth || 0);
            const viewportHeight = Math.max(document.documentElement.clientHeight || 0, window.innerHeight || 0);
            const inputRect = input.getBoundingClientRect();
            const anchorBottom = Math.max(inputRect.bottom, shortcuts.hidden ? 0 : shortcuts.getBoundingClientRect().bottom);
            const edge = 8;
            const gap = 5;
            const menuWidth = Math.min(286, Math.max(230, viewportWidth - edge * 2));
            const left = Math.min(
                Math.max(edge, inputRect.left),
                Math.max(edge, viewportWidth - menuWidth - edge)
            );
            const below = Math.max(0, viewportHeight - anchorBottom - edge - gap);
            const above = Math.max(0, inputRect.top - edge - gap);
            const openUp = below < 190 && above > below;
            const available = openUp ? above : below;
            const maxHeight = Math.max(96, Math.min(304, available));

            suggestions.style.left = `${Math.round(left)}px`;
            suggestions.style.width = `${Math.round(menuWidth)}px`;
            suggestions.style.maxHeight = `${Math.round(maxHeight)}px`;
            suggestions.classList.toggle("open-up", openUp);
            if (openUp) {
                suggestions.style.top = "auto";
                suggestions.style.bottom = `${Math.max(edge, Math.round(viewportHeight - inputRect.top + gap))}px`;
            } else {
                suggestions.style.top = `${Math.min(viewportHeight - edge, Math.round(anchorBottom + gap))}px`;
                suggestions.style.bottom = "auto";
            }
        }

        function scheduleSubjectSuggestionLayout() {
            if (subjectSuggestionLayoutFrame || suggestions.hidden || !input.isConnected) return;
            subjectSuggestionLayoutFrame = window.requestAnimationFrame(() => {
                subjectSuggestionLayoutFrame = 0;
                positionSubjectSuggestions();
            });
        }

        const layoutOptions = layoutController ? { passive: true, capture: true, signal: layoutController.signal } : { passive: true, capture: true };
        window.addEventListener("resize", scheduleSubjectSuggestionLayout, layoutOptions);
        window.addEventListener("scroll", scheduleSubjectSuggestionLayout, layoutOptions);
        layoutController?.signal?.addEventListener?.("abort", () => {
            if (subjectSuggestionLayoutFrame) window.cancelAnimationFrame(subjectSuggestionLayoutFrame);
            subjectSuggestionLayoutFrame = 0;
        }, { once: true });

        let activeSubjectSuggestionIndex = -1;
        let currentSubjectSuggestionOptions = [];
        let browsingSubjects = false;
        let subjectSearchQuery = '';
        let subjectPreferenceSignature = '';
        wrapper._sfuRefreshSubjectSuggestions=()=>{
            const nextOptions=getCourSysSubjectOptions(select);
            const signature=JSON.stringify([getCourSysPinnedSubjects(),getCourSysCompletedSubjectCounts(loadSettings()),nextOptions.map(o=>[o.value,o.label])]);
            if(signature===subjectPreferenceSignature)return;
            subjectPreferenceSignature=signature;options=nextOptions;
            renderShortcuts();
            if(!suggestions.hidden)renderSuggestions();
            scheduleSubjectSuggestionLayout();
        };
        loadCourSysSubjectPins();

        function setSuggestionsOpen(open) {
            suggestions.hidden = !open;
            input.setAttribute("aria-expanded", String(open));
            browse.setAttribute("aria-expanded", String(open));
            if (!open) input.removeAttribute("aria-activedescendant");
        }

        function getSubjectSuggestionRows() {
            return Array.from(suggestions.querySelectorAll(".sfu-coursys-subject-suggestion:not(.empty)"));
        }

        function setActiveSubjectSuggestion(index) {
            const rows = getSubjectSuggestionRows();
            rows.forEach((row) => {
                row.classList.remove("active");
                row.setAttribute("aria-selected", "false");
            });
            if (!rows.length) {
                activeSubjectSuggestionIndex = -1;
                input.removeAttribute("aria-activedescendant");
                return;
            }
            const nextIndex = ((index % rows.length) + rows.length) % rows.length;
            activeSubjectSuggestionIndex = nextIndex;
            const activeRow = rows[nextIndex];
            activeRow.classList.add("active");
            activeRow.setAttribute("aria-selected", "true");
            input.setAttribute("aria-activedescendant", activeRow.id);
            activeRow.scrollIntoView({ block: "nearest" });
        }

        function getActiveSubjectSuggestionOption() {
            if (activeSubjectSuggestionIndex < 0) return null;
            return currentSubjectSuggestionOptions[activeSubjectSuggestionIndex] || null;
        }

        function dispatchNativeChange() {
            select.dispatchEvent(new Event("input", { bubbles: true }));
            select.dispatchEvent(new Event("change", { bubbles: true }));
        }

        function applyAllSubjects({ keepFocus = true } = {}) {
            if (select.value !== "") {
                select.value = "";
                appendActionLog("coursys.subjectSearch.select", { subject: "all" });
                dispatchNativeChange();
            }
            input.value = "";
            input.placeholder = "all";
            if (!keepFocus) input.blur();
        }

        function applyOption(option) {
            if (!option) return;
            select.value = option.value;
            input.value = option.value || "";
            input.placeholder = option.value ? option.label : "all";
            browsingSubjects = false;
            setSuggestionsOpen(false);
            suggestions.innerHTML = "";
            appendActionLog("coursys.subjectSearch.select", { subject: option.value || "all" });
            dispatchNativeChange();
            input.blur();
        }

        function scoreSubjectOption(option, query) {
            const code = String(option.value || "").toLowerCase();
            const label = stripAccents(String(option.label || "")).toLowerCase();
            const normalized = String(option.normalized || "");
            const priority = Number(option.priority || 0);

            let matchScore = -1;
            if (code === query) matchScore = 100000000;
            else if (label === query) matchScore = 99000000;
            else if (code.startsWith(query)) matchScore = 90000000;
            else if (label.startsWith(query)) matchScore = 85000000;
            else if (option.aliases.includes(query)) matchScore = 92000000;
            else if (option.aliases.some(alias => alias.startsWith(query))) matchScore = 82000000;
            else if (normalized.includes(query)) matchScore = 60000000;
            else if (option.aliases.some(alias => alias.includes(query))) matchScore = 59000000;
            if (matchScore < 0) return -1;

            // Shorter exact-prefix codes are usually more useful than obscure longer variants,
            // e.g. BUS before BUEC/BUES. Manual priority handles common equal-prefix cases,
            // e.g. CMPT before CMNS.
            const lengthBonus = code && code.startsWith(query) ? Math.max(0, 20 - code.length) * 1000 : 0;
            return matchScore + priority + lengthBonus;
        }

        function filteredOptions() {
            const queries = courSysSubjectSearchQueries(subjectSearchQuery);
            const settings=loadSettings(),pins=getCourSysPinnedSubjects(),counts=getCourSysCompletedSubjectCounts(settings);
            const matches = browsingSubjects && !subjectSearchQuery ? options : options
                .map((option, index) => ({
                    option, index, score: Math.max(...queries.map(query => scoreSubjectOption(option, query)))
                }))
                .filter((item) => item.score >= 0)
                .sort((a, b) => (b.score - a.score) || String(a.option.value).localeCompare(String(b.option.value)) || (a.index - b.index))
                .slice(0, 8)
                .map(item => item.option);
            return matches.map(option => ({
                ...option,
                pinned: pins.includes(option.value.toUpperCase()),
                completedCount: counts[option.value.toUpperCase()] || 0
            }));
        }

        function makeSubjectPin(option, container) {
            const pin=document.createElement('button');
            pin.type='button';pin.className='sfu-coursys-subject-pin';
            pin.textContent=option.pinned?'★':'☆';pin.dataset.subject=option.value;
            pin.setAttribute('aria-label',`${option.pinned?'Unpin':'Pin'} ${option.value}`);
            pin.setAttribute('aria-pressed',String(Boolean(option.pinned)));
            pin.addEventListener('mousedown',event=>{event.preventDefault();event.stopPropagation();});
            pin.addEventListener('click',event=>{
                event.preventDefault();event.stopPropagation();
                const focused=document.activeElement===pin;
                toggleCourSysSubjectPin(option.value);
                if(focused){
                    const next=Array.from(container.querySelectorAll('.sfu-coursys-subject-pin')).find(n=>n.dataset.subject===option.value);
                    (next || input).focus();
                }
            });
            return pin;
        }

        function renderShortcuts() {
            const items=getCourSysDefaultSubjectOptions(options,loadSettings(),getCourSysPinnedSubjects()).filter(option=>option.value);
            shortcuts.replaceChildren();
            shortcuts.hidden=!items.length;
            items.forEach(option=>{
                const line=document.createElement('div');line.className='sfu-coursys-subject-shortcut';
                const button=document.createElement('button');button.type='button';
                button.className='sfu-coursys-subject-shortcut-select';button.dataset.value=option.value;
                button.textContent=option.value;button.setAttribute('aria-pressed',String(select.value===option.value));
                // CourSys turns title attributes into persistent jQuery tooltips.
                // Keep descriptive text accessible without triggering those popups.
                button.setAttribute('aria-label',`${option.value}: ${option.label}${option.completedCount?` · ${option.completedCount} completed`:''}${option.pinned?' · Pinned':' · Most completed'}`);
                button.addEventListener('click',()=>applyOption(option));
                line.append(button,makeSubjectPin(option,shortcuts));shortcuts.append(line);
            });
        }

        function renderSuggestions() {
            if (!subjectSearchQuery && !browsingSubjects) {
                setSuggestionsOpen(false);
                suggestions.replaceChildren();
                currentSubjectSuggestionOptions = [];
                activeSubjectSuggestionIndex = -1;
                return;
            }
            const items = filteredOptions();
            currentSubjectSuggestionOptions = items;
            activeSubjectSuggestionIndex = -1;
            suggestions.innerHTML = "";
            if (!items.length) {
                const empty = document.createElement("div");
                empty.className = "sfu-coursys-subject-suggestion empty";
                empty.textContent = "No subject found";
                suggestions.appendChild(empty);
                setSuggestionsOpen(true);
                input.removeAttribute("aria-activedescendant");
                positionSubjectSuggestions();
                return;
            }
            items.forEach((option, index) => {
                const line=document.createElement('div');line.className='sfu-coursys-subject-option-row';
                const row = document.createElement("button");
                row.type = "button";
                row.className = "sfu-coursys-subject-suggestion";
                row.dataset.value = option.value;
                row.id = suggestionId + "-option-" + index;
                row.setAttribute("role", "option");
                row.setAttribute("aria-selected", "false");
                const subjectLabel = option.value
                    ? (option.label && option.label !== option.value ? option.label : "")
                    : "all subjects";
                // Do not set title here: browser native title tooltips were popping up over the menu.
                row.innerHTML = option.value
                    ? `<strong>${escapeHtml(option.value)}</strong><span>${subjectLabel ? escapeHtml(subjectLabel) : ''}${option.completedCount?`<small class="sfu-coursys-subject-completed">${option.completedCount} completed</small>`:''}</span>`
                    : `<strong>all</strong><span>all subjects</span>`;
                row.addEventListener("mousemove", () => setActiveSubjectSuggestion(index));
                row.addEventListener("mousedown", (event) => {
                    event.preventDefault();
                    applyOption(option);
                });
                row.addEventListener('click',event=>{if(event.detail===0)applyOption(option);});
                line.append(row);
                if(option.value)line.append(makeSubjectPin(option,suggestions));
                suggestions.appendChild(line);
            });
            setSuggestionsOpen(true);
            positionSubjectSuggestions();
            setActiveSubjectSuggestion(0);
        }

        input.addEventListener("focus", () => {
            input.dataset.sfuSubjectEditing = "true";
            browsingSubjects = false;
            subjectSearchQuery = '';
            input.select();
            renderSuggestions();
        });
        browse.addEventListener("click", () => {
            const wasOpen = browsingSubjects && !suggestions.hidden;
            input.focus();
            browsingSubjects = !wasOpen;
            subjectSearchQuery = "";
            syncCourSysSubjectSearchInput(wrapper, select, { force: true });
            input.select();
            renderSuggestions();
        });
        input.addEventListener("input", () => {
            browsingSubjects = false;
            input.dataset.sfuSubjectEditing = "true";
            subjectSearchQuery = cleanText(input.value).normalize("NFC").toLowerCase();
            if (!cleanText(input.value)) {
                applyAllSubjects({ keepFocus: true });
            }
            renderSuggestions();
        });
        input.addEventListener("keydown", (event) => {
            if (event.key === "Escape") {
                setSuggestionsOpen(false);
                return;
            }
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                if (!subjectSearchQuery && !browsingSubjects) {
                    if(event.key==='ArrowDown')shortcuts.querySelector('.sfu-coursys-subject-shortcut-select')?.focus();
                    return;
                }
                if (suggestions.hidden) renderSuggestions();
                const rows = getSubjectSuggestionRows();
                if (!rows.length) return;
                const delta = event.key === "ArrowDown" ? 1 : -1;
                const start = activeSubjectSuggestionIndex < 0 ? (delta > 0 ? -1 : rows.length) : activeSubjectSuggestionIndex;
                setActiveSubjectSuggestion(start + delta);
                return;
            }
            if (event.key === "Home" || event.key === "End") {
                if (suggestions.hidden) return;
                const rows = getSubjectSuggestionRows();
                if (!rows.length) return;
                event.preventDefault();
                setActiveSubjectSuggestion(event.key === "Home" ? 0 : rows.length - 1);
                return;
            }
            if (event.key !== "Enter") return;
            event.preventDefault();
            const query = subjectSearchQuery;
            if (!query && !browsingSubjects) {
                applyAllSubjects({ keepFocus: false });
                setSuggestionsOpen(false);
                return;
            }
            const activeOption = getActiveSubjectSuggestionOption();
            const exact = options.find((option) => option.value.toLowerCase() === query || option.label.toLowerCase() === query);
            applyOption(activeOption || exact || filteredOptions()[0]);
        });
        input.addEventListener("blur", () => {
            window.setTimeout(() => {
                if (suggestions.contains(document.activeElement) || document.activeElement === input || document.activeElement === browse) return;
                browsingSubjects = false;
                setSuggestionsOpen(false);
                if (!cleanText(input.value)) {
                    applyAllSubjects({ keepFocus: true });
                } else {
                    input.dataset.sfuSubjectEditing = "false";
                    syncCourSysSubjectSearchInput(wrapper, select);
                }
                input.dataset.sfuSubjectEditing = "false";
            }, 160);
        });
        select.addEventListener("change", () => {syncCourSysSubjectSearchInput(wrapper, select);renderShortcuts();});
        suggestions.addEventListener('focusout',()=>{window.setTimeout(()=>{if(document.activeElement!==input && document.activeElement!==browse && !suggestions.contains(document.activeElement)){setSuggestionsOpen(false);}},160);});
        suggestions.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();input.focus();setSuggestionsOpen(false);}});

        wrapper._sfuRefreshSubjectSuggestions();
        syncCourSysSubjectSearchInput(wrapper, select);
        return true;
    }

    function processCourSysTable() {
        const table = document.querySelector("#courses");
        if (!table) {
            removeCourSysScoreSortControl();
            return false;
        }
        if (!isRmpEnabledForSetting("rmpCourSysEnabled")) {
            removeCourSysScoreSortControl();
            return false;
        }

        ensureCourSysScoreSortControl();
        ensureCourSysOriginalRowOrder();

        const instructorIndex = getInstructorColumnIndex();
        if (instructorIndex < 0) return false;

        table.querySelectorAll("tbody tr").forEach((row) => {
            if (row.matches(".sfu-taken-course-hidden, [data-sfu-coursys-taken-early]")) return;
            const cell = row.children?.[instructorIndex];
            if (!cell) return;
            if (cell.dataset.sfuRmpProcessed === "true" && !inlineInstructorForecastStates.has(cell) && splitInstructorCellText(cell.dataset.sfuRmpOriginalText).length) return;
            processInstructorCell(cell, row);
        });

        if (courSysScoreSortMode !== "off" && courSysScoreSortNeedsRefresh) {
            scheduleCourSysScoreSort();
        }
        return true;
    }

    function processTableInternal() {
        addStyles();
        createSettingsMenu();
        const site = SFUSiteContext.detect(document, location);
        if (site === "gosfu") {
            maybeOpenRequestedCourseHistory();
            installCourseHistoryImportWidget();
        }

        const settings = loadSettings();
        if (site === "coursys") {
            processCourSysHideTakenControl(settings);
            processCourSysSubjectSearch(settings);
        }
        window.SFUCalendarPrerequisites?.refresh(settings, Boolean(settings.helperEnabled && settings.rmpCalendarEnabled));
        window.SFUOutlineHistory?.mount({ enabled: Boolean(settings.helperEnabled && settings.rmpCourSysEnabled), getJson: requestJsonNoMemoryCache, getHistory: course => fetchCoursysInstructorRows(course, { fullTimeoutMs: 12000, reliableScan: false }) });

        if (!settings.helperEnabled) {
            removeAllPageAdditions();
            restoreTakenCourseVisibility();
            const status = document.getElementById("sfu-rmp-scan-status");
            if (status) status.textContent = "All helper features are off.";
            return;
        }

        pageAdditionsRemovalState = "active";
        applyTakenCourseVisibility();

        if (!isRmpEnabledForCurrentPage()) {
            removeAllPageAdditions({ preserveTakenCourses: true });
            applyTakenCourseVisibility();
            updateScanStatus();
            return;
        }
        if (site === "coursys") processCourSysTable();
        if (site === "gosfu") processPeopleSoftCourseCart();
        if (site === "myschedule") processMyScheduleResults();
        if (site === "calendar" || (site === "outlines" && document.querySelector(".course-sections table"))) processCalendarSections();
        if (site === "outlines") processOutlineInstructors();

        removeCourseDiggersPills();
        processCourseHoverTargets();
        updateScanStatus();
        lockAllHelperPillPaint(document);
    }

    function processTable() {
        if (document.visibilityState === "hidden") {
            processTableDeferredWhileHidden = true;
            return;
        }
        processTableDeferredWhileHidden = false;
        if (processTableRunning) {
            processTablePending = true;
            return;
        }

        processTableRunning = true;
        try {
            processTableLastRunAt = Date.now();
            processTableInternal();
        } finally {
            processTableRunning = false;
            if (processTablePending) {
                processTablePending = false;
                scheduleProcessTable(120);
            }
        }
    }

    function scheduleProcessTable(delay = 120) {
        if (document.visibilityState === "hidden") {
            processTableDeferredWhileHidden = true;
            return;
        }
        const elapsed = Date.now() - processTableLastRunAt;
        const effectiveDelay = Math.max(Number(delay) || 0, elapsed < 120 ? 120 - elapsed : 0);

        if (processTableScheduleTimer) {
            if (effectiveDelay >= 120 || processTableScheduled) return;
            window.clearTimeout(processTableScheduleTimer);
        }

        processTableScheduled = true;
        processTableScheduleTimer = window.setTimeout(() => {
            processTableScheduleTimer = null;
            window.requestAnimationFrame(() => {
                processTableScheduled = false;
                processTable();
            });
        }, effectiveDelay);
    }

    function restoreOriginalInstructorCells() {
        const processedCells = Array.from(document.querySelectorAll("[data-sfu-rmp-original-text]"));

        for (const cell of processedCells) {
            inlineInstructorForecastStates.delete(cell);
            if (cell.dataset.sfuRmpOriginalHtml) {
                cell.innerHTML = cell.dataset.sfuRmpOriginalHtml;
            } else {
                const original = cell.dataset.sfuRmpOriginalText ?? getInstructorTextFromCell(cell);
                cell.textContent = original;
            }
            cell.dataset.sfuRmpProcessed = "false";
            cell.classList.remove("sfu-rmp-calendar-instructor-cell", "sfu-rmp-outline-instructor", "sfu-rmp-peoplesoft-instructor-cell", "sfu-rmp-myschedule-instructor-cell");
        }
    }

    function removeCourseDiggersPills() {
        document.querySelectorAll(".sfu-cd-pill").forEach((pill) => {
            const prev = pill.previousSibling;
            if (prev && prev.nodeType === Node.TEXT_NODE && /^\s*$/.test(prev.textContent || "")) {
                prev.remove();
            }
            pill.remove();
        });

        document.querySelectorAll(".sfu-cd-course-target").forEach((target) => {
            target.classList.remove("sfu-cd-course-target", "sfu-rmp-peoplesoft-class-cell", "sfu-rmp-myschedule-course-cell");
            if (target.dataset) target.dataset.sfuCdProcessed = "false";
        });
    }

    function hasRemovablePageAdditions(options = {}) {
        const includeTakenCourses = options.includeTakenCourses !== false;
        return Boolean(
            document.querySelector("[data-sfu-rmp-original-text]") ||
            document.querySelector(".sfu-cd-pill, .sfu-course-r-pill, #sfu-course-hover-card, .sfu-coursys-subject-search") ||
            document.querySelector(".sfu-rmp-prof-wrapper, .sfu-rmp-rating-badge, .sfu-rmp-score-pill") ||
            document.querySelector(".sfu-cd-course-target, .sfu-course-r-target, .sfu-course-hover-target") ||
            (includeTakenCourses && document.querySelector(".sfu-taken-course-hidden")) ||
            (includeTakenCourses && getCourSysTable()?.dataset?.sfuTakenCourseFilterRendered === "true") ||
            isCourSysScoreSortActiveOrRendered()
        );
    }

    function restoreCourSysScoreSortOnce(shouldDraw = true) {
        if (courSysScoreSortRestoreInFlight) return;
        if (!getCourSysTable()) return;
        courSysScoreSortRestoreInFlight = true;
        clearCourSysScoreSortBridge(Boolean(shouldDraw), { clearBackgroundCache: true })
            .catch(() => {})
            .finally(() => {
                courSysScoreSortRestoreInFlight = false;
            });
    }

    function removeAllPageAdditions(options = {}) {
        const preserveTakenCourses = Boolean(options.preserveTakenCourses);
        const scoreSortWasActive = isCourSysScoreSortActiveOrRendered();
        const hasAnythingToRemove = hasRemovablePageAdditions({ includeTakenCourses: !preserveTakenCourses });

        // When the helper/page toggle is off, processTable can be called repeatedly by both
        // MutationObserver and the interval. Cleanup must be idempotent; otherwise CourSys reloads
        // the native DataTable forever.
        if (pageAdditionsRemovalState === "removed" && !hasAnythingToRemove && !scoreSortWasActive) {
            return;
        }

        restoreOriginalInstructorCells();
        if (!preserveTakenCourses) {
            restoreTakenCourseVisibility();
            clearCourSysTakenCourseFilter({ draw: false }).catch(() => {});
        }
        removeCourseDiggersPills();
        removeCourseHoverTargets();
        removeCourSysSubjectSearch();
        courSysScoreSortMode = "off";
        courSysScoreSortNeedsRefresh = false;
        courSysScoreSortPending = false;
        courSysScoreSortHydrating = false;
        if (courSysScoreSortTimer) {
            window.clearTimeout(courSysScoreSortTimer);
            courSysScoreSortTimer = null;
        }
        removeCourSysScoreSortControl();
        pageAdditionsRemovalState = "removed";

        // Restore DataTables only once, and only if score sorting actually modified it.
        if (scoreSortWasActive) restoreCourSysScoreSortOnce(true);
    }

    function refreshRatingSourceWithoutDroppingScoreSort(options = {}) {
        const previousMode = courSysScoreSortMode;
        const shouldKeepSort = previousMode !== "off" || Boolean(options.startSortIfOff);

        // Rating source changes only need instructor cells rebuilt. Do not call
        // removeAllPageAdditions() here, because it intentionally turns the CourSys
        // professor sort off and clears the arrow state.
        restoreOriginalInstructorCells();
        processTable();
        ensureCourSysScoreSortControl();

        if (shouldKeepSort) {
            courSysScoreSortMode = previousMode !== "off" ? previousMode : "desc";
            courSysScoreSortNeedsRefresh = true;
            updateCourSysScoreSortControl();
            applyCourSysScoreSort();
        } else {
            updateCourSysScoreSortControl();
        }
    }

    function resetRenderedCells() {
        removeAllPageAdditions();
        processTable();
    }

    function clearRmpCache() {
        const keysToDelete = [];

        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key && key.startsWith(STORAGE_PREFIX) && !['settings','appearance-v1','action-log','subject-preferences','academic-requirements','program-progress-preferences','wqb-course-data','course-details'].some(name=>key===STORAGE_PREFIX+name)) {
                keysToDelete.push(key);
            }
        }

        keysToDelete.forEach((key) => localStorage.removeItem(key));
        memoryCache.clear();
        derivedCacheClearedAt = Date.now();
        derivedCache.clear();
        prerequisiteRequests.clear();
        appendActionLog("cache.clearContent", { removed: keysToDelete.length });
        resetRenderedCells();

        const status = document.getElementById("sfu-rmp-cache-status");
        if (status) status.textContent = "Cache cleared.";
    }

    function getEffectiveTheme(settings = loadSettings()) {
        if (settings.theme === "light" || settings.theme === "dark") return settings.theme;
        return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }

    function applyTheme() {
        watchSystemThemeChanges();
        const settings = loadSettings();
        const effectiveTheme = getEffectiveTheme(settings);

        if (inCoursePanel) document.documentElement.dataset.theme = effectiveTheme;
        const themedSurfaces = [
            document.getElementById("sfu-rmp-menu"),
            document.getElementById("sfu-course-history-import-widget"),
            document.getElementById("sfu-course-hover-card")
        ];

        document.getElementById("sfu-semester-difficulty")?.setAttribute("data-theme", effectiveTheme);

        themedSurfaces.forEach((surface) => {
            if (!surface) return;
            surface.dataset.themeSetting = settings.theme || "auto";
            surface.dataset.theme = effectiveTheme;
        });
    }

    function watchSystemThemeChanges() {
        if (watchSystemThemeChanges.started) return;
        watchSystemThemeChanges.started = true;

        if (!window.matchMedia) return;
        const media = window.matchMedia("(prefers-color-scheme: dark)");

        const update = () => {
            const settings = loadSettings();
            if (settings.theme === "auto") applyTheme();
        };

        if (typeof media.addEventListener === "function") {
            media.addEventListener("change", update);
        } else if (typeof media.addListener === "function") {
            media.addListener(update);
        }
    }

    function setSegmentValue(controlName, value) {
        const settings = loadSettings();

        if (controlName === "helperEnabled") settings.helperEnabled = value === "on";
        if (controlName === "displayMode") settings.displayMode = value;
        if (controlName === "ratingScope") {
            settings.ratingScope = value;
            settings.courSysScoreSortScope = value;
        }
        if (controlName === "scorePillsEnabled") settings.scorePillsEnabled = value === "on";
        if (controlName === "courSysScoreSortEnabled") settings.courSysScoreSortEnabled = value === "on";
        if (controlName === "courSysScoreSortScope") {
            settings.ratingScope = value;
            settings.courSysScoreSortScope = value;
        }
        if (controlName === "courseHoverEnabled") settings.courseHoverEnabled = value === "on";
        if (controlName === "courseRankScope") settings.courseRankScope = value;
        if (controlName === "courseProfessorHighlightEnabled") settings.courseProfessorHighlightEnabled = value === "on";
        if (controlName === "courseWarningEnabled") settings.courseWarningEnabled = value === "on";
        if (controlName === "takenCoursesHideEnabled") settings.takenCoursesHideEnabled = value === "on";
        if (controlName === "theme") settings.theme = value;
        if (controlName === "sfuDarkModeEnabled") settings.sfuDarkModeEnabled = value === "on";

        saveSettings(settings);
        renderSettingsMenuControls(settings);

        if (controlName === "theme") {
            applyTheme();
            return;
        }

        if (controlName === "takenCoursesHideEnabled") {
            applyTakenCourseVisibility();
            updateScanStatus();
            return;
        }

        if (["courseRankScope", "courseProfessorHighlightEnabled"].includes(controlName)) {
            refreshOpenCourseRankingCard();
            refreshCourseProfessorHighlightsOnPage();
            return;
        }

        if (controlName === "ratingScope" || controlName === "courSysScoreSortScope") {
            refreshRatingSourceWithoutDroppingScoreSort({ startSortIfOff: false });
            return;
        }

        resetRenderedCells();
    }

    function escapeHtmlAttribute(value) {
        return String(value || "")
            .replace(/&/g, "&amp;")
            .replace(/"/g, "&quot;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;");
    }

    function createSegmentedControl(controlName, options, currentValue) {
        return `
            <div class="sfu-rmp-segment" data-sfu-rmp-control="${controlName}">
                ${options.map((option) => {
                    const tip = option.tip ? ` data-tip="${escapeHtmlAttribute(option.tip)}"` : "";
                    const tipClass = option.tip ? " sfu-rmp-has-tip sfu-rmp-control-tip" : "";
                    return `
                        <button type="button" class="${option.value === currentValue ? "active" : ""}${tipClass}" data-value="${option.value}"${tip}>
                            ${option.label}
                        </button>
                    `;
                }).join("")}
            </div>
        `;
    }

    function createSettingsMenu() {
        if (document.getElementById("sfu-rmp-menu")) return;

        const settings = loadSettings();
        const menu = document.createElement("div");
        menu.id = "sfu-rmp-menu";
        menu.innerHTML = `
            <button id="sfu-rmp-menu-toggle" type="button">RMP</button>

            <div id="sfu-rmp-menu-panel" hidden>
                <div class="sfu-rmp-menu-title">SFU Helper</div>

                <div class="sfu-rmp-menu-group-title">Main</div>

                <div class="sfu-rmp-menu-section">
                    <div class="sfu-rmp-menu-label sfu-rmp-has-tip" data-tip="Master switch. Off removes professor ratings, score pills, and Course R buttons from the page while keeping this menu available.">Helper</div>
                    ${createSegmentedControl("helperEnabled", [
                        { value: "on", label: "On", tip: "Enable all helper features on supported SFU pages." },
                        { value: "off", label: "Off", tip: "Hide all page additions from this helper." }
                    ], settings.helperEnabled ? "on" : "off")}
                </div>


                <a class="sfu-rmp-menu-group-title sfu-rmp-official-link sfu-rmp-has-tip" href="https://www.ratemyprofessors.com/" target="_blank" rel="noopener noreferrer" data-tip="Open the official Rate My Professors website in a new tab.">Rate My Professors ↗</a>

                <div class="sfu-rmp-menu-section">
                    <div class="sfu-rmp-menu-label sfu-rmp-has-tip" data-tip="Display controls the small RMP item beside each instructor name. Rating shows ★ and D: ★ is the professor's average Rate My Professors rating out of 5, where higher is better. D is average difficulty out of 5, where lower usually means easier. Button shows only a clickable RMP shortcut. Off hides the RMP badge/button but does not hide the separate 0–100 score pill.">Display</div>
                    ${createSegmentedControl("displayMode", [
                        { value: "rating", label: "Rating", tip: "Show the RMP badge beside instructor names. ★ = average professor rating out of 5. D = average difficulty out of 5. N/rating count may appear in tooltips when available." },
                        { value: "button", label: "Button", tip: "Show only a compact RMP button. It does not show ★ or D, but it still opens the professor/search page on Rate My Professors." },
                        { value: "off", label: "Off", tip: "Hide only the RMP badge/button. Professor score pills and Course R can remain available." }
                    ], settings.displayMode)}
                    <div class="sfu-rmp-help-note"><strong>Display:</strong> <strong>★</strong> is the RMP rating out of 5, higher is better. <strong>D</strong> is difficulty out of 5, lower usually means easier. <strong>Button</strong> shows only an RMP shortcut.</div>
                </div>

                <div class="sfu-rmp-menu-section">
                    <div class="sfu-rmp-menu-label sfu-rmp-has-tip" data-tip="Choose which RMP data source is used for ratings and score pills. Overall uses the professor's total RMP stats. This course uses reviews tagged with the visible course code and falls back to overall stats when no exact course reviews exist.">Rating source</div>
                    ${createSegmentedControl("ratingScope", [
                        { value: "overall", label: "Overall", tip: "Use the professor's overall Rate My Professors rating." },
                        { value: "course", label: "This course", tip: "Use RMP reviews tagged with the visible course code; if none exist, show overall RMP stats instead of a blank result." }
                    ], settings.ratingScope)}
                </div>

                <div class="sfu-rmp-menu-section">
                    <div class="sfu-rmp-menu-label sfu-rmp-has-tip" data-tip="Turn the colored 0–100 professor score on or off. Formula: score = rating part + difficulty part + confidence part. Rating contributes up to 75 points, difficulty up to 20 points, and rating count confidence up to 5 points. This is separate from Display.">Score pills</div>
                    ${createSegmentedControl("scorePillsEnabled", [
                        { value: "on", label: "On", tip: "Show the clickable 0–100 professor score pill beside instructor names. Green is stronger, red is weaker." },
                        { value: "off", label: "Off", tip: "Hide score pills. This does not hide the regular RMP rating/button if Display is enabled." }
                    ], settings.scorePillsEnabled ? "on" : "off")}
                    <div class="sfu-rmp-help-note"><strong>Professor score:</strong> <code>(rating / 5) × 75</code> + <code>((5 - difficulty) / 4) × 20</code> + <code>min(N, 20) / 20 × 5</code>. Rating matters most; lower difficulty adds points; more ratings add confidence.</div>
                </div>

                <div class="sfu-rmp-menu-section">
                    <div class="sfu-rmp-menu-label sfu-rmp-has-tip" data-tip="When a course code is known, softly highlight only the single best professor in green and the single weakest professor in red directly behind their names. Uses the same ranking source as Course R.">Course highlights</div>
                    ${createSegmentedControl("courseProfessorHighlightEnabled", [
                        { value: "on", label: "On", tip: "Highlight only the best and weakest professor for the visible course." },
                        { value: "off", label: "Off", tip: "Do not add green/red professor-name glow." }
                    ], settings.courseProfessorHighlightEnabled ? "on" : "off")}
                </div>

                <div class="sfu-rmp-menu-group-title">Appearance</div>

                <div class="sfu-rmp-menu-section">
                    <div class="sfu-rmp-menu-label sfu-rmp-has-tip" data-tip="Choose the menu theme. Auto follows your system light/dark mode. Light and Dark force the menu theme manually.">Theme</div>
                    ${createSegmentedControl("theme", [
                        { value: "auto", label: "Auto", tip: "Follow the browser/system light or dark appearance." },
                        { value: "light", label: "Light", tip: "Use the light helper menu theme." },
                        { value: "dark", label: "Dark", tip: "Use the dark helper menu theme." }
                    ], settings.theme || "auto")}
                </div>

                <button id="sfu-rmp-clear-cache" class="sfu-rmp-has-tip" type="button" data-tip="Clear locally cached Rate My Professors and CourseDiggers lookup data.">Clear cache</button>

                <div id="sfu-rmp-scan-status"></div>
                <div id="sfu-rmp-cache-status"></div>

            </div>
        `;

        document.body.appendChild(menu);
        renderSettingsMenuControls(settings);
        applyTheme();

        const toggle = document.getElementById("sfu-rmp-menu-toggle");
        const panel = document.getElementById("sfu-rmp-menu-panel");
        const clearButton = document.getElementById("sfu-rmp-clear-cache");
        toggle.addEventListener("click", () => {
            panel.hidden = !panel.hidden;
        });

        document.querySelectorAll(".sfu-rmp-segment button").forEach((button) => {
            button.addEventListener("click", () => {
                const control = button.closest(".sfu-rmp-segment").dataset.sfuRmpControl;
                setSegmentValue(control, button.dataset.value);
            });
        });

        clearButton.addEventListener("click", clearRmpCache);
        updateScanStatus();
    }

    function addStyles() {
        if (document.getElementById("sfu-rmp-style")) return;

        const style = document.createElement("style");
        style.id = "sfu-rmp-style";
        style.textContent = `
            :is(#sfu-course-hover-card, #sfu-rmp-menu, #sfu-course-history-import-widget)[data-theme="light"] {
                color-scheme: light;
            }
            :is(#sfu-rmp-menu, #sfu-course-history-import-widget)[data-theme="dark"] {
                color-scheme: dark;
            }

            .sfu-taken-course-hidden {
                display: none !important;
            }

            #courses thead th.sfu-rmp-score-sort-th {
                cursor: pointer;
                position: relative;
                padding-right: 156px !important;
            }

            #courses thead th.sfu-rmp-score-sort-th .sfu-rmp-score-sort-scope {
                position: absolute;
                top: 50%;
                right: 58px;
                transform: translateY(-50%);
                display: inline-flex;
                align-items: center;
                gap: 2px;
                padding: 2px;
                border: 1px solid rgba(120, 130, 155, 0.35);
                border-radius: 999px;
                background: rgba(255, 255, 255, 0.88);
                z-index: 20;
                pointer-events: auto !important;
                isolation: isolate;
            }

            #courses thead th.sfu-rmp-score-sort-th .sfu-rmp-score-sort-scope button {
                border: 0;
                border-radius: 999px;
                background: transparent;
                color: #5c6575;
                font: 700 10px/1 Arial, Helvetica, sans-serif;
                padding: 4px 7px;
                cursor: pointer;
                user-select: none;
                pointer-events: auto !important;
                position: relative;
                z-index: 21;
            }

            #courses thead th.sfu-rmp-score-sort-th .sfu-rmp-score-sort-scope button.active {
                background: #1b2230;
                color: #fff;
            }

            #courses thead th.sfu-rmp-score-sort-th.sfu-rmp-score-sort-loading::before {
                content: "";
                position: absolute;
                top: 50%;
                right: 28px;
                width: 9px;
                height: 9px;
                margin-top: -6px;
                border: 2px solid rgba(0, 0, 0, 0.18);
                border-top-color: rgba(78, 96, 210, 0.95);
                border-radius: 50%;
                pointer-events: none;
                animation: sfu-rmp-score-sort-spin 0.75s linear infinite;
            }

            #courses thead th.sfu-rmp-score-sort-th.sfu-rmp-score-sort-complete:not(.sfu-rmp-score-sort-loading)::before {
                content: "✓";
                position: absolute;
                top: 50%;
                right: 28px;
                width: 13px;
                height: 13px;
                margin-top: -7px;
                color: #17823b;
                font: bold 13px/13px Arial, Helvetica, sans-serif;
                text-align: center;
                pointer-events: none;
                animation: sfu-rmp-score-sort-done 1.4s ease-out forwards;
            }

            @keyframes sfu-rmp-score-sort-spin {
                to { transform: rotate(360deg); }
            }

            @keyframes sfu-rmp-score-sort-done {
                0% { opacity: 0; transform: scale(0.75); }
                15% { opacity: 1; transform: scale(1); }
                75% { opacity: 1; transform: scale(1); }
                100% { opacity: 0; transform: scale(0.9); }
            }

            .sfu-rmp-prof-wrapper {
                display: inline-flex;
                align-items: center;
                gap: 4px;
                flex-wrap: wrap;
                margin: 1px 0;
            }

            .sfu-rmp-peoplesoft-class-cell,
            .sfu-rmp-peoplesoft-instructor-cell {
                line-height: 1.15 !important;
                vertical-align: middle;
            }

            .sfu-rmp-myschedule-instructor-cell {
                line-height: 1.08 !important;
                display: inline-block;
                max-width: 100%;
                text-align: right;
                vertical-align: baseline;
            }

            .sfu-rmp-myschedule-instructor-cell .sfu-rmp-prof-wrapper.myschedule {
                display: inline-flex;
                align-items: baseline;
                justify-content: flex-end;
                flex-wrap: nowrap;
                gap: 3px;
                line-height: 1.08 !important;
                max-width: 100%;
                white-space: nowrap;
                vertical-align: baseline;
            }

            .sfu-rmp-myschedule-instructor-cell .sfu-rmp-prof-wrapper.myschedule .sfu-rmp-name {
                order: 1;
                flex: 0 0 auto;
            }

            .sfu-rmp-myschedule-instructor-cell .sfu-rmp-prof-wrapper.myschedule.stack-rating {
                display: inline-flex;
                flex-direction: row;
                align-items: baseline;
                justify-content: flex-end;
                gap: 3px !important;
                line-height: 1 !important;
                white-space: nowrap;
                vertical-align: baseline;
            }

            .sfu-rmp-myschedule-instructor-cell .sfu-rmp-prof-wrapper.myschedule.stack-rating .sfu-rmp-name {
                display: inline;
                white-space: nowrap;
                line-height: 1.03 !important;
                margin: 0 !important;
                padding: 0 !important;
            }

            .sfu-rmp-myschedule-instructor-cell .sfu-rmp-prof-wrapper.myschedule.stack-rating .sfu-rmp-metrics-line {
                display: inline-flex;
                align-items: center;
                justify-content: flex-end;
                gap: 2px;
                line-height: 1 !important;
                margin: 0 !important;
                padding: 0 !important;
                white-space: nowrap;
                width: auto;
                max-width: 100%;
                flex: 0 0 auto;
            }

            .sfu-rmp-myschedule-instructor-cell .sfu-rmp-rating-badge.compact {
                max-width: 172px;
                overflow: hidden;
                text-overflow: ellipsis;
            }

            .sfu-rmp-myschedule-instructor-cell .sfu-rmp-score-pill.compact,
            .sfu-rmp-myschedule-instructor-cell .sfu-rmp-rating-badge.compact,
            .sfu-rmp-myschedule-instructor-cell .sfu-rmp-button-small.compact {
                transform: none;
            }

            .sfu-rmp-peoplesoft-class-cell .sfu-cd-pill.compact,
            .sfu-rmp-peoplesoft-instructor-cell .sfu-rmp-rating-badge.compact,
            .sfu-rmp-peoplesoft-instructor-cell .sfu-rmp-score-pill.compact,
            .sfu-rmp-peoplesoft-instructor-cell .sfu-rmp-button-small.compact {
                transform: none;
            }

            .sfu-rmp-prof-wrapper.compact,
            .sfu-rmp-peoplesoft-instructor-cell .sfu-rmp-prof-wrapper {
                display: inline-flex;
                align-items: baseline;
                gap: 2px;
                flex-wrap: wrap;
                max-width: 100%;
                margin: 0;
                line-height: 1.15;
                vertical-align: baseline;
            }

            .sfu-rmp-prof-wrapper.compact .sfu-rmp-name {
                line-height: 1.15;
            }

            .sfu-rmp-name {
                position: relative;
                z-index: 0;
                font-weight: inherit;
                border-radius: 5px;
                transition: color 0.18s ease;
            }

            .sfu-rmp-name-highlight-best,
            .sfu-rmp-name-highlight-worst {
                display: inline-block;
                padding: 0 0.04em;
                margin: 0 -0.04em;
                background: transparent !important;
                box-shadow: none !important;
                outline: 0 !important;
                border: 0 !important;
                color: inherit;
                line-height: inherit;
            }

            .sfu-rmp-name-highlight-best::before,
            .sfu-rmp-name-highlight-worst::before {
                content: "";
                position: absolute;
                z-index: -1;
                left: -0.18em;
                right: -0.18em;
                top: -0.10em;
                bottom: -0.10em;
                border: 0;
                outline: 0;
                border-radius: 999px;
                pointer-events: none;
                opacity: 0.92;
                filter: blur(3px);
                transform: translateZ(0);
                transition: opacity 0.18s ease, filter 0.18s ease;
                -webkit-mask-image: linear-gradient(90deg, transparent 0%, #000 14%, #000 86%, transparent 100%);
                mask-image: linear-gradient(90deg, transparent 0%, #000 14%, #000 86%, transparent 100%);
            }

            .sfu-rmp-name-highlight-best::before {
                background:
                    radial-gradient(ellipse at 18% 50%, rgba(34, 197, 94, 0.17), transparent 58%),
                    radial-gradient(ellipse at 82% 50%, rgba(34, 197, 94, 0.13), transparent 62%),
                    linear-gradient(90deg, transparent 0%, rgba(34, 197, 94, 0.07) 18%, rgba(34, 197, 94, 0.12) 50%, rgba(34, 197, 94, 0.07) 82%, transparent 100%);
            }

            .sfu-rmp-name-highlight-worst::before {
                background:
                    radial-gradient(ellipse at 18% 50%, rgba(239, 68, 68, 0.16), transparent 58%),
                    radial-gradient(ellipse at 82% 50%, rgba(239, 68, 68, 0.12), transparent 62%),
                    linear-gradient(90deg, transparent 0%, rgba(239, 68, 68, 0.06) 18%, rgba(239, 68, 68, 0.11) 50%, rgba(239, 68, 68, 0.06) 82%, transparent 100%);
            }

            .sfu-rmp-prof-wrapper.compact .sfu-rmp-name-highlight-best,
            .sfu-rmp-prof-wrapper.compact .sfu-rmp-name-highlight-worst {
                padding: 0 0.04em;
                margin: 0 -0.04em;
            }

            .sfu-rmp-prof-highlight-pending .sfu-rmp-name {
                transition: color 0.18s ease;
            }

            .sfu-rmp-button-small {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                height: 15px;
                min-width: 24px;
                padding: 0 5px;
                border-radius: 999px;
                background: #111;
                color: white !important;
                font-family: Arial, sans-serif;
                font-size: 9px;
                font-weight: 700;
                line-height: 15px;
                text-decoration: none !important;
                cursor: pointer;
                opacity: 0.86;
                vertical-align: middle;
            }

            .sfu-rmp-button-small:hover {
                opacity: 1;
            }

            .sfu-rmp-rating-badge {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                min-height: 17px;
                padding: 1px 6px;
                border-radius: 999px;
                background: #111;
                color: white !important;
                font-family: Arial, sans-serif;
                font-size: 10px;
                font-weight: 700;
                line-height: 15px;
                text-decoration: none !important;
                white-space: nowrap;
                cursor: pointer;
                opacity: 0.9;
            }

            .sfu-rmp-rating-badge:hover {
                opacity: 1;
            }

            .sfu-rmp-rating-badge.loading {
                background: #777;
            }

            .sfu-rmp-rating-badge.missing {
                background: #eeeeee;
                color: #333 !important;
                border: 1px solid #cccccc;
            }

            .sfu-cd-pill {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                min-height: 17px;
                min-width: 23px;
                padding: 1px 6px;
                border-radius: 999px;
                background: #3b6ea8;
                color: white !important;
                font-family: Arial, sans-serif;
                font-size: 10px;
                font-weight: 800;
                line-height: 15px;
                text-decoration: none !important;
                white-space: nowrap;
                cursor: pointer;
                opacity: 0.9;
                vertical-align: middle;
            }

            .sfu-cd-pill:hover {
                opacity: 1;
            }

            .sfu-cd-pill.loading {
                background: #777777;
                cursor: wait;
            }

            .sfu-cd-pill.missing {
                background: #eeeeee;
                color: #444444 !important;
                border: 1px solid #cccccc;
                cursor: default;
                opacity: 0.78;
            }

            .sfu-cd-course-target {
                white-space: normal;
            }

            .sfu-rmp-score-pill {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                min-height: 17px;
                min-width: 24px;
                padding: 1px 6px;
                border-radius: 999px;
                color: white !important;
                font-family: Arial, sans-serif;
                font-size: 10px;
                font-weight: 800;
                line-height: 15px;
                opacity: 0.88;
                white-space: nowrap;
                text-decoration: none !important;
                cursor: pointer;
            }

            .sfu-rmp-score-pill:hover {
                opacity: 1;
            }

            .sfu-rmp-score-pill.green {
                background: #2f9e44;
            }

            .sfu-rmp-score-pill.yellow {
                background: #c9a227;
            }

            .sfu-rmp-score-pill.orange {
                background: #dd7f24;
            }

            .sfu-rmp-score-pill.soft-red {
                background: #cf5f5f;
            }

            .sfu-rmp-score-pill.red {
                background: #b4232a;
            }

            .sfu-rmp-score-pill.unknown {
                background: #8a8a8a;
            }

            .sfu-rmp-course-warning-pill {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                min-height: 17px;
                height: 17px;
                min-width: 17px;
                width: 17px;
                padding: 0;
                border-radius: 999px;
                background: #f59e0b;
                color: #ffffff !important;
                border: 1px solid #b45309;
                font-family: Arial, sans-serif;
                font-size: 10px;
                font-weight: 950;
                line-height: 17px;
                text-decoration: none !important;
                white-space: nowrap;
                cursor: pointer;
                opacity: 0.98;
                box-shadow: 0 1px 2px rgba(180, 83, 9, 0.18);
                box-sizing: border-box;
                vertical-align: middle;
            }

            .sfu-rmp-course-warning-pill:hover {
                background: #d97706;
                color: #ffffff !important;
                opacity: 1;
            }

            .sfu-course-r-target {
                white-space: normal;
            }

            .sfu-course-r-pill {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                min-height: 17px;
                min-width: 23px;
                padding: 1px 6px;
                border: 0;
                border-radius: 999px;
                background: #b5121b !important;
                color: white !important;
                font-family: Arial, sans-serif;
                font-size: 10px;
                font-weight: 900;
                line-height: 15px;
                text-decoration: none !important;
                white-space: nowrap;
                cursor: pointer;
                opacity: 0.92;
                vertical-align: middle;
            }

            .sfu-course-r-pill:hover,
            .sfu-course-r-pill:focus {
                opacity: 1;
                box-shadow: 0 0 0 2px rgba(181, 18, 27, 0.22);
                outline: none;
            }

            html[data-sfu-helper-dark-reader="on"] .sfu-rmp-button-small,
            html[data-sfu-helper-dark-reader="on"] .sfu-rmp-rating-badge:not(.missing) {
                background: #111111 !important;
                color: #ffffff !important;
                border-color: transparent !important;
            }

            html[data-sfu-helper-dark-reader="on"] .sfu-rmp-rating-badge.loading,
            html[data-sfu-helper-dark-reader="on"] .sfu-cd-pill.loading {
                background: #777777 !important;
                color: #ffffff !important;
            }

            html[data-sfu-helper-dark-reader="on"] .sfu-rmp-rating-badge.missing,
            html[data-sfu-helper-dark-reader="on"] .sfu-cd-pill.missing {
                background: #eeeeee !important;
                color: #333333 !important;
                border-color: #cccccc !important;
            }

            html[data-sfu-helper-dark-reader="on"] .sfu-cd-pill:not(.missing):not(.loading) {
                background: #3b6ea8 !important;
                color: #ffffff !important;
                border-color: transparent !important;
            }

            html[data-sfu-helper-dark-reader="on"] .sfu-course-r-pill {
                background: #b5121b !important;
                color: #ffffff !important;
                border-color: transparent !important;
            }

            html[data-sfu-helper-dark-reader="on"] .sfu-rmp-score-pill.green,
            html[data-sfu-helper-dark-reader="on"] .sfu-course-hover-score.green { background: #2f9e44 !important; color: #ffffff !important; }
            html[data-sfu-helper-dark-reader="on"] .sfu-rmp-score-pill.yellow,
            html[data-sfu-helper-dark-reader="on"] .sfu-course-hover-score.yellow { background: #c9a227 !important; color: #ffffff !important; }
            html[data-sfu-helper-dark-reader="on"] .sfu-rmp-score-pill.orange,
            html[data-sfu-helper-dark-reader="on"] .sfu-course-hover-score.orange { background: #dd7f24 !important; color: #ffffff !important; }
            html[data-sfu-helper-dark-reader="on"] .sfu-rmp-score-pill.soft-red,
            html[data-sfu-helper-dark-reader="on"] .sfu-course-hover-score.soft-red { background: #cf5f5f !important; color: #ffffff !important; }
            html[data-sfu-helper-dark-reader="on"] .sfu-rmp-score-pill.red,
            html[data-sfu-helper-dark-reader="on"] .sfu-course-hover-score.red { background: #b4232a !important; color: #ffffff !important; }
            html[data-sfu-helper-dark-reader="on"] .sfu-rmp-score-pill.unknown,
            html[data-sfu-helper-dark-reader="on"] .sfu-course-hover-score.unknown { background: #8a8a8a !important; color: #ffffff !important; }

            html[data-sfu-helper-dark-reader="on"] .sfu-rmp-course-warning-pill {
                background: #f59e0b !important;
                color: #ffffff !important;
                border-color: #b45309 !important;
            }

            html[data-sfu-helper-dark-reader="on"] .sfu-rmp-course-warning-pill:hover {
                background: #d97706 !important;
                color: #ffffff !important;
            }

            .sfu-course-hover-card {
                position: absolute;
                z-index: 1000000;
                width: min(720px, calc(100vw - 20px));
                max-height: calc(100vh - 20px);
                overflow: visible;
                padding: 10px;
                border: 1px solid rgba(15, 23, 42, 0.14);
                border-radius: 18px;
                background: #ffffff;
                color: #111827;
                box-shadow: 0 18px 48px rgba(15, 23, 42, 0.24);
                font-family: Arial, sans-serif;
                font-size: 11.5px;
                line-height: 1.25;
            }

            .sfu-course-hover-card[hidden] {
                display: none !important;
            }

            .sfu-course-hover-header {
                display: flex;
                align-items: flex-start;
                justify-content: space-between;
                gap: 10px;
                margin-bottom: 8px;
            }

            .sfu-course-hover-title {
                color: #111827;
                font-size: 15px;
                font-weight: 900;
                letter-spacing: -0.02em;
            }

            .sfu-course-hover-subtitle {
                margin-top: 2px;
                color: #667085;
                font-size: 11px;
                line-height: 1.25;
            }

            .sfu-course-hover-count {
                position: relative;
                min-width: 28px;
                padding: 3px 7px;
                border-radius: 999px;
                background: #eef2ff;
                color: #3440a0;
                font-size: 11px;
                font-weight: 900;
                text-align: center;
                cursor: help;
                outline: none;
            }


            .sfu-coursys-subject-search {
                position: relative;
                display: inline-block;
                width: 94px;
                max-width: 100%;
                font-family: inherit;
                vertical-align: top;
            }

            #filterform .field > .sfu-coursys-subject-search {
                margin-top: .5em;
            }

            .sfu-coursys-subject-field {
                display: grid;
                grid-template-columns: minmax(0, 1fr) 1.65em;
                box-sizing: border-box;
                height: 2.25em;
                border: 1px solid #ddd;
                border-radius: 4px;
                box-shadow: 0 0 5px -2px #777;
                background: #fff;
                color: #111;
            }

            .sfu-coursys-subject-field:focus-within {
                outline: 1px auto -webkit-focus-ring-color;
            }

            .sfu-coursys-subject-field .sfu-coursys-subject-browse,
            .sfu-coursys-subject-field .sfu-coursys-subject-search-input {
                box-sizing: border-box;
                min-width: 0;
                height: 100%;
                margin: 0;
                border: 0;
                background: transparent;
                color: inherit;
                font: inherit;
                box-shadow: none;
            }

            .sfu-coursys-subject-field .sfu-coursys-subject-search-input {
                width: 100%;
                padding: 0 0 0 .4em;
                outline: none;
            }

            .sfu-coursys-subject-field .sfu-coursys-subject-browse {
                padding: 0;
                border-radius: 0 3px 3px 0;
                cursor: pointer;
            }

            .sfu-coursys-subject-field .sfu-coursys-subject-browse:is(:hover, [aria-expanded="true"]) {
                background: rgba(127, 127, 127, .12);
            }

            .sfu-coursys-subject-suggestions {
                position: fixed;
                left: 0;
                top: 0;
                z-index: 2147483646;
                width: 286px;
                min-width: 0;
                box-sizing: border-box;
                max-width: calc(100vw - 16px);
                max-height: min(304px, calc(100vh - 16px));
                overflow-y: auto;
                overflow-x: hidden;
                overscroll-behavior: contain;
                scrollbar-gutter: stable;
                padding: 4px;
                border: 1px solid rgba(15, 23, 42, 0.16);
                border-radius: 7px;
                background: #ffffff;
                box-shadow: 0 10px 28px rgba(0, 0, 0, 0.22);
            }

            .sfu-coursys-subject-suggestions.open-up {
                transform-origin: bottom left;
            }

            .sfu-coursys-subject-suggestion {
                display: flex;
                align-items: flex-start;
                justify-content: flex-start;
                gap: 6px;
                width: 100%;
                min-width: 0;
                padding: 4px 6px;
                border: 0;
                border-radius: 4px;
                background: transparent;
                color: #111827;
                font: 12px Arial, sans-serif;
                line-height: 1.25;
                text-align: left;
                cursor: pointer;
            }

            .sfu-coursys-subject-suggestion:hover,
            .sfu-coursys-subject-suggestion:focus,
            .sfu-coursys-subject-suggestion.active {
                background: #eeeeee;
                outline: none;
            }

            .sfu-coursys-subject-suggestion strong {
                flex: 0 0 auto;
                min-width: 42px;
                font-weight: 900;
                color: #111111;
            }

            .sfu-coursys-subject-suggestion span {
                flex: 1 1 auto;
                min-width: 0;
                color: #667085;
                font-size: 11px;
                font-weight: 700;
                line-height: 1.25;
                overflow: visible;
                text-overflow: clip;
                white-space: normal;
                overflow-wrap: anywhere;
            }

            .sfu-coursys-subject-suggestion.empty {
                cursor: default;
                color: #667085;
                font-weight: 700;
            }

            .sfu-coursys-subject-option-row { display:flex; align-items:center; gap:2px; }
            .sfu-coursys-subject-option-row .sfu-coursys-subject-suggestion { flex:1; min-width:0; }
            .sfu-coursys-subject-group-label { padding:6px 7px 3px; color:#667085; font:600 10px/1.3 Arial,sans-serif; }
            .sfu-coursys-subject-completed { display:block; margin-top:2px; color:#667085; font:400 10px/1.25 Arial,sans-serif; }
            .sfu-coursys-subject-shortcuts { position:absolute; top:calc(100% + 5px); left:0; display:flex; flex-flow:row nowrap; gap:4px; width:max-content; max-width:calc(100vw - 16px); overflow-x:auto; overscroll-behavior-x:contain; }
            .sfu-coursys-subject-shortcuts[hidden] { display:none; }
            .sfu-coursys-subject-shortcut { display:flex; flex:0 0 auto; align-items:center; min-width:0; border:1px solid #e5e7eb; border-radius:4px; background:#fafafa; }
            .sfu-coursys-subject-shortcut-select { flex:1; min-width:0; padding:3px 0 3px 4px; border:0; border-radius:3px; background:transparent; color:#475467; font:11px/1.3 Arial,sans-serif; white-space:nowrap; text-align:left; cursor:pointer; }
            .sfu-coursys-subject-shortcut-select[aria-pressed="true"] { background:#eee; color:#a6192e; font-weight:600; }
            .sfu-coursys-subject-shortcut-select:hover { background:#eee; }
            .sfu-coursys-subject-shortcut-select:focus-visible { outline:1px solid #9ca3af; }
            .sfu-coursys-subject-pin { flex:0 0 22px; width:22px; height:22px; padding:0; border:0; border-radius:4px; color:#667085; background:transparent; font:13px/1 Arial,sans-serif; cursor:pointer; }
            .sfu-coursys-subject-shortcut .sfu-coursys-subject-pin { flex-basis:18px; width:18px; height:20px; font-size:12px; }
            .sfu-coursys-subject-pin[aria-pressed="true"] { color:#a6192e; }
            .sfu-coursys-subject-pin:hover,.sfu-coursys-subject-pin:focus-visible { background:#eeeeee; outline:1px solid #9ca3af; }

            .sfu-course-hover-toolbar {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                margin: -2px 0 8px;
            }

            .sfu-course-hover-rank-switch {
                display: inline-flex;
                align-items: center;
                gap: 4px;
                padding: 3px;
                border: 1px solid #e5e7eb;
                border-radius: 999px;
                background: #f9fafb;
            }

            .sfu-course-hover-rank-switch span {
                padding: 0 5px 0 6px;
                color: #667085;
                font-size: 9px;
                font-weight: 900;
                text-transform: uppercase;
                letter-spacing: 0.04em;
            }

            .sfu-course-hover-rank-switch button {
                border: 0;
                border-radius: 999px;
                padding: 4px 8px;
                background: transparent;
                color: #475467;
                font: inherit;
                font-size: 10px;
                font-weight: 900;
                cursor: pointer;
            }

            .sfu-course-hover-rank-switch button.active {
                background: #111827;
                color: #ffffff;
            }



            .sfu-course-hover-sections {
                display: grid;
                grid-template-columns: repeat(2, minmax(0, 1fr));
                gap: 9px;
            }

            .sfu-course-hover-sections > :only-child {
                grid-column: 1 / -1;
            }

            @media (max-width: 560px) {
                .sfu-course-hover-sections {
                    grid-template-columns: 1fr;
                }
                .sfu-course-hover-toolbar {
                    align-items: stretch;
                    flex-direction: column;
                }
                .sfu-course-hover-rank-switch {
                    width: 100%;
                }
                .sfu-course-hover-rank-switch {
                    justify-content: center;
                }
            }

            .sfu-course-hover-section-title {
                margin: 0 0 5px;
                color: #1f7a3b;
                font-size: 11px;
                font-weight: 900;
                text-transform: uppercase;
                letter-spacing: 0.05em;
            }

            .sfu-course-hover-section-title.worst {
                color: #ad3030;
            }

            .sfu-course-hover-prof-row {
                display: grid;
                grid-template-columns: 34px 1fr;
                gap: 8px;
                align-items: center;
                padding: 5px 7px;
                border: 1px solid #e5e7eb;
                border-radius: 12px;
                background: #f9fafb;
                color: inherit !important;
                text-decoration: none !important;
            }

            .sfu-course-hover-prof-row + .sfu-course-hover-prof-row {
                margin-top: 4px;
            }

            .sfu-course-hover-prof-row:hover {
                background: #f3f4f6;
                border-color: #d1d5db;
            }

            .sfu-course-hover-score {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                width: 27px;
                height: 22px;
                border-radius: 999px;
                color: #ffffff;
                font-size: 11px;
                font-weight: 900;
            }

            .sfu-course-hover-score.green { background: #2f9e44; }
            .sfu-course-hover-score.yellow { background: #c9a227; }
            .sfu-course-hover-score.orange { background: #dd7f24; }
            .sfu-course-hover-score.soft-red { background: #cf5f5f; }
            .sfu-course-hover-score.red { background: #b4232a; }
            .sfu-course-hover-score.unknown { background: #8a8a8a; }

            .sfu-course-hover-prof-info {
                min-width: 0;
                display: flex;
                flex-direction: column;
                gap: 1px;
            }

            .sfu-course-hover-prof-name {
                overflow: hidden;
                color: #111827;
                font-size: 11px;
                font-weight: 900;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .sfu-course-hover-prof-meta {
                overflow: hidden;
                color: #667085;
                font-size: 10px;
                font-weight: 700;
                line-height: 1.25;
            }

            .sfu-course-hover-empty {
                margin-top: 8px;
                color: #667085;
                font-size: 10px;
                line-height: 1.35;
            }

            .sfu-course-hover-empty {
                padding: 9px;
                border-radius: 12px;
                background: #f9fafb;
                font-weight: 700;
            }

            :is(#sfu-course-hover-card, #sfu-semester-difficulty) {
                --sfu-course-card-bg: rgba(255, 255, 255, 0.94);
                --sfu-course-card-strong: #ffffff;
                --sfu-course-card-soft: rgba(248, 250, 252, 0.90);
                --sfu-course-card-soft-2: rgba(241, 245, 249, 0.92);
                --sfu-course-card-text: #101827;
                --sfu-course-card-muted: #667085;
                --sfu-course-card-soft-text: #8a93a3;
                --sfu-course-card-border: #d8dee8;
                --sfu-course-card-line: #e9edf3;
                --sfu-course-card-accent: #b5121b;
                --sfu-course-card-accent-soft: rgba(181, 18, 27, 0.10);
                --sfu-course-card-active-bg: #0f172a;
                --sfu-course-card-active-text: #ffffff;
                --sfu-course-card-success: #1f7a3f;
                --sfu-course-card-danger: #b4232a;
                --sfu-course-card-focus: rgba(181, 18, 27, 0.32);
                --sfu-course-card-shadow: 0 18px 54px rgba(15, 23, 42, 0.20);
            }

            #sfu-course-hover-card {
                width: min(660px, calc(100vw - 24px));
                max-width: calc(100vw - 24px);
                overflow: auto;
                overscroll-behavior: contain;
                padding: 12px;
                border: 1px solid var(--sfu-course-card-border);
                border-radius: 24px;
                background:
                    radial-gradient(circle at 14% 0%, var(--sfu-course-card-accent-soft), transparent 34%),
                    var(--sfu-course-card-bg);
                color: var(--sfu-course-card-text);
                box-shadow: var(--sfu-course-card-shadow);
                backdrop-filter: blur(14px);
                -webkit-backdrop-filter: blur(14px);
                font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif;
                font-size: 12px;
                line-height: 1.35;
                box-sizing: border-box;
                scrollbar-width: thin;
                scrollbar-color: var(--sfu-course-card-soft-text) transparent;
            }

            #sfu-course-hover-card[data-theme="dark"],
            #sfu-semester-difficulty[data-theme="dark"] {
                --sfu-course-card-bg: rgba(23, 27, 36, 0.96);
                --sfu-course-card-strong: #1b202b;
                --sfu-course-card-soft: rgba(31, 37, 49, 0.78);
                --sfu-course-card-soft-2: rgba(37, 44, 56, 0.86);
                --sfu-course-card-text: #f4f7fb;
                --sfu-course-card-muted: #b8c0cc;
                --sfu-course-card-soft-text: #909bad;
                --sfu-course-card-border: #303746;
                --sfu-course-card-line: #252b37;
                --sfu-course-card-accent: #ff6069;
                --sfu-course-card-accent-soft: rgba(255, 96, 105, 0.13);
                --sfu-course-card-active-bg: #f4f7fb;
                --sfu-course-card-active-text: #111827;
                --sfu-course-card-success: #7bd88f;
                --sfu-course-card-danger: #ff7b82;
                --sfu-course-card-focus: rgba(255, 96, 105, 0.34);
                --sfu-course-card-shadow: 0 18px 54px rgba(0, 0, 0, 0.42);
                color-scheme: dark;
            }

            #sfu-course-hover-card:focus {
                outline: none;
            }

            #sfu-course-hover-card :focus-visible {
                outline: 3px solid var(--sfu-course-card-focus);
                outline-offset: 2px;
            }

            #sfu-course-hover-card .sfu-course-hover-header {
                align-items: flex-start;
                gap: 12px;
                margin-bottom: 10px;
                padding: 2px 2px 0;
            }

            #sfu-course-hover-card .sfu-course-hover-heading {
                min-width: 0;
            }

            #sfu-course-hover-card .sfu-course-hover-kicker {
                margin-bottom: 4px;
                color: var(--sfu-course-card-accent);
                font-size: 9.5px;
                font-weight: 950;
                letter-spacing: 0.08em;
                line-height: 1;
                text-transform: uppercase;
            }

            #sfu-course-hover-card .sfu-course-hover-title {
                display: flex;
                flex-wrap: wrap;
                align-items: baseline;
                gap: 3px 8px;
                color: var(--sfu-course-card-text);
                font-size: 18px;
                font-weight: 950;
                letter-spacing: -0.04em;
                line-height: 1.05;
            }

            #sfu-course-hover-card .sfu-course-hover-term {
                color: var(--sfu-course-card-muted);
                font-size: 0.75em;
                font-weight: 650;
                letter-spacing: normal;
                white-space: nowrap;
            }

            #sfu-course-hover-card .sfu-course-hover-subtitle {
                max-width: 520px;
                margin-top: 5px;
                color: var(--sfu-course-card-muted);
                font-size: 11.5px;
                font-weight: 650;
                line-height: 1.35;
            }

            #sfu-course-hover-card .sfu-course-hover-actions {
                display: inline-flex;
                align-items: center;
                flex: 0 0 auto;
                gap: 7px;
            }

            #sfu-course-hover-card .sfu-course-hover-count,
            #sfu-course-hover-card .sfu-course-hover-close {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                border: 1px solid var(--sfu-course-card-border);
                box-shadow: 0 8px 18px rgba(15, 23, 42, 0.05);
            }

            #sfu-course-hover-card .sfu-course-hover-count {
                min-width: 30px;
                min-height: 28px;
                padding: 4px 9px;
                background: var(--sfu-course-card-soft-2);
                color: var(--sfu-course-card-text);
                font-size: 11px;
                font-weight: 950;
            }

            #sfu-course-hover-card .sfu-course-hover-close {
                width: 28px;
                height: 28px;
                padding: 0;
                border-radius: 999px;
                background: var(--sfu-course-card-soft);
                color: var(--sfu-course-card-muted);
                font: inherit;
                font-size: 17px;
                font-weight: 850;
                line-height: 1;
                cursor: pointer;
            }

            #sfu-course-hover-card .sfu-course-hover-close:hover {
                background: var(--sfu-course-card-accent-soft);
                border-color: color-mix(in srgb, var(--sfu-course-card-accent) 42%, var(--sfu-course-card-border));
                color: var(--sfu-course-card-accent);
            }

            #sfu-course-hover-card .sfu-course-hover-toolbar {
                margin: 0 0 10px;
                padding: 8px;
                border: 1px solid var(--sfu-course-card-border);
                border-radius: 18px;
                background: var(--sfu-course-card-soft);
            }

            #sfu-course-hover-card .sfu-course-hover-rank-switch {
                gap: 5px;
                padding: 4px;
                border-color: var(--sfu-course-card-border);
                background: var(--sfu-course-card-strong);
                box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.18);
            }

            #sfu-course-hover-card .sfu-course-hover-rank-switch span {
                color: var(--sfu-course-card-muted);
                font-size: 9.5px;
            }

            #sfu-course-hover-card .sfu-course-hover-rank-switch button {
                min-height: 24px;
                padding: 5px 10px;
                color: var(--sfu-course-card-muted);
                transition: background 120ms ease, color 120ms ease, transform 120ms ease;
            }

            #sfu-course-hover-card .sfu-course-hover-rank-switch button:hover {
                background: var(--sfu-course-card-soft-2);
                color: var(--sfu-course-card-text);
            }

            #sfu-course-hover-card .sfu-course-hover-rank-switch button.active {
                background: var(--sfu-course-card-active-bg);
                color: var(--sfu-course-card-active-text);
                box-shadow: 0 6px 14px rgba(15, 23, 42, 0.12);
            }



            #sfu-course-hover-card .sfu-course-hover-empty {
                border: 1px solid var(--sfu-course-card-border);
                background: var(--sfu-course-card-soft);
            }

            #sfu-course-hover-card .sfu-course-hover-chance-item {
                display: grid;
                grid-template-columns: minmax(0, 1fr) auto;
                align-items: center;
                gap: 2px 6px;
                margin-bottom: 6px;
                padding: 6px 8px;
                border: 1px solid var(--sfu-course-card-border);
                border-radius: 12px;
                background: var(--sfu-course-card-strong);
                color: var(--sfu-course-card-muted);
                font-size: 10px;
                font-weight: 750;
                cursor: help;
            }

            #sfu-course-hover-card .sfu-course-hover-chance-item strong {
                font-size: 16px;
                line-height: 1;
            }

            #sfu-course-hover-card .sfu-course-hover-chance-item.good strong { color: var(--sfu-course-card-success); }
            #sfu-course-hover-card .sfu-course-hover-chance-item.bad strong { color: var(--sfu-course-card-danger); }

            #sfu-course-hover-card .sfu-course-hover-chance-item small {
                grid-column: 1 / -1;
                font-size: 9.5px;
            }

            #sfu-course-hover-card .sfu-course-hover-sections {
                gap: 10px;
            }

            #sfu-course-hover-card .sfu-course-hover-section {
                min-width: 0;
                padding: 9px;
                border: 1px solid var(--sfu-course-card-border);
                border-radius: 20px;
                background: var(--sfu-course-card-soft);
            }

            #sfu-course-hover-card .sfu-course-hover-section-title {
                display: flex;
                align-items: center;
                gap: 6px;
                margin: 0 0 7px;
                color: var(--sfu-course-card-success);
                font-size: 10.5px;
            }

            #sfu-course-hover-card .sfu-course-hover-section-title::before {
                content: "";
                width: 7px;
                height: 7px;
                border-radius: 999px;
                background: currentColor;
                box-shadow: 0 0 14px currentColor;
            }

            #sfu-course-hover-card .sfu-course-hover-section-title.worst {
                color: var(--sfu-course-card-danger);
            }

            #sfu-course-hover-card .sfu-course-hover-prof-row {
                grid-template-columns: 42px minmax(0, 1fr);
                gap: 10px;
                padding: 9px;
                border-color: var(--sfu-course-card-border);
                border-radius: 16px;
                background: var(--sfu-course-card-strong);
                transition: background 120ms ease, border-color 120ms ease, transform 120ms ease, box-shadow 120ms ease;
            }

            #sfu-course-hover-card .sfu-course-hover-prof-row + .sfu-course-hover-prof-row {
                margin-top: 7px;
            }

            #sfu-course-hover-card .sfu-course-hover-prof-row.current-instructor {
                border-color: color-mix(in srgb, var(--sfu-course-card-accent) 48%, var(--sfu-course-card-border));
                background: color-mix(in srgb, var(--sfu-course-card-accent) 9%, var(--sfu-course-card-bg));
                box-shadow: inset 3px 0 0 var(--sfu-course-card-accent), 0 8px 20px rgba(15, 23, 42, 0.06);
            }

            #sfu-course-hover-card .sfu-course-hover-section.current-section {
                margin-bottom: 8px;
            }

            #sfu-course-hover-card .sfu-course-hover-section-title.current {
                color: var(--sfu-course-card-text);
            }

            #sfu-course-hover-card .sfu-course-hover-current-unranked {
                padding: 8px 9px;
                border-radius: 12px;
                background: var(--sfu-course-card-soft);
                color: var(--sfu-course-card-muted);
                font-size: 10.5px;
                font-weight: 700;
                line-height: 1.35;
            }

            #sfu-course-hover-card .sfu-course-hover-prof-row:hover {
                background: var(--sfu-course-card-soft-2);
                border-color: color-mix(in srgb, var(--sfu-course-card-accent) 32%, var(--sfu-course-card-border));
                box-shadow: 0 10px 24px rgba(15, 23, 42, 0.08);
                transform: translateY(-1px);
            }

            #sfu-course-hover-card .sfu-course-hover-score {
                width: 36px;
                height: 30px;
                border-radius: 12px;
                font-size: 12px;
                font-weight: 950;
                box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.18), 0 8px 16px rgba(15, 23, 42, 0.12);
            }

            #sfu-course-hover-card .sfu-course-hover-prof-info {
                gap: 4px;
            }

            #sfu-course-hover-card .sfu-course-hover-prof-title-line {
                display: flex;
                align-items: center;
                min-width: 0;
                gap: 7px;
                flex-wrap: wrap;
            }

            #sfu-course-hover-card .sfu-course-hover-prof-name {
                min-width: 0;
                flex: 1 1 100%;
                overflow: visible;
                white-space: normal;
                overflow-wrap: anywhere;
                color: var(--sfu-course-card-text);
                font-size: 12px;
                font-weight: 900;
                letter-spacing: -0.01em;
            }

            #sfu-course-hover-card .sfu-course-hover-rank-badge,
            #sfu-course-hover-card .sfu-course-hover-source-badge {
                display: inline-flex;
                align-items: center;
                width: fit-content;
                max-width: 100%;
                border-radius: 999px;
                white-space: nowrap;
            }

            #sfu-course-hover-card .sfu-course-hover-rank-badge {
                flex: 0 0 auto;
                padding: 2px 6px;
                font-size: 9px;
                font-weight: 950;
                letter-spacing: 0.02em;
            }

            #sfu-course-hover-card .sfu-course-hover-rank-badge.best {
                background: color-mix(in srgb, var(--sfu-course-card-success) 14%, transparent);
                color: var(--sfu-course-card-success);
            }

            #sfu-course-hover-card .sfu-course-hover-rank-badge.worst {
                background: color-mix(in srgb, var(--sfu-course-card-danger) 14%, transparent);
                color: var(--sfu-course-card-danger);
            }

            #sfu-course-hover-card .sfu-course-hover-rank-badge.neutral {
                background: color-mix(in srgb, var(--sfu-course-card-accent) 12%, transparent);
                color: var(--sfu-course-card-accent);
            }

            #sfu-course-hover-card .sfu-course-hover-section-title.all {
                color: var(--sfu-course-card-accent);
            }

            #sfu-course-hover-card .sfu-course-hover-all-section {
                margin-top: 10px;
            }

            #sfu-course-hover-card .sfu-course-hover-prof-meta {
                color: var(--sfu-course-card-muted);
                font-size: 11px;
                font-weight: 720;
                line-height: 1.3;
                white-space: normal;
            }

            #sfu-course-hover-card .sfu-course-hover-source-badge {
                padding: 2px 7px;
                border: 1px solid var(--sfu-course-card-border);
                background: var(--sfu-course-card-soft);
                color: var(--sfu-course-card-soft-text);
                font-size: 9.5px;
                font-weight: 850;
                line-height: 1.25;
                text-transform: lowercase;
            }

            #sfu-course-hover-card .sfu-course-hover-empty {
                margin-top: 10px;
                color: var(--sfu-course-card-muted);
                font-size: 10.5px;
                font-weight: 650;
            }

            #sfu-course-hover-card .sfu-course-hover-empty {
                padding: 12px;
                border-radius: 16px;
            }

            @media (max-width: 560px) {
                #sfu-course-hover-card {
                    width: calc(100vw - 24px);
                    padding: 10px;
                    border-radius: 20px;
                }
                #sfu-course-hover-card .sfu-course-hover-header {
                    gap: 8px;
                }
                #sfu-course-hover-card .sfu-course-hover-title {
                    font-size: 16px;
                }
                #sfu-course-hover-card .sfu-course-hover-rank-switch {
                    width: 100%;
                }
            }


            /* Compact Course R menu: keep the full historical list, but hide it behind
               a Course-Manager-style card until the user explicitly opens it. */
            #sfu-course-hover-card {
                width: min(540px, calc(100vw - 24px));
                padding: 10px;
                border-radius: 22px;
            }

            #sfu-course-hover-card .sfu-course-hover-header {
                margin-bottom: 8px;
            }

            #sfu-course-hover-card .sfu-course-hover-title {
                font-size: 16px;
            }

            #sfu-course-hover-card .sfu-course-hover-subtitle {
                max-width: 390px;
                margin-top: 4px;
                font-size: 10.5px;
            }

            #sfu-course-hover-card .sfu-course-hover-toolbar {
                margin-bottom: 8px;
                padding: 6px;
                border-radius: 16px;
            }

            #sfu-course-hover-card .sfu-course-hover-rank-switch button {
                min-height: 22px;
                padding: 4px 8px;
                font-size: 10px;
            }

            #sfu-course-hover-card .sfu-course-hover-sections {
                gap: 8px;
            }

            #sfu-course-hover-card .sfu-course-hover-section {
                padding: 7px;
                border-radius: 17px;
            }

            #sfu-course-hover-card .sfu-course-hover-section-title {
                margin-bottom: 6px;
                font-size: 10px;
            }

            #sfu-course-hover-card .sfu-course-hover-prof-row {
                grid-template-columns: 36px minmax(0, 1fr);
                gap: 8px;
                padding: 7px;
                border-radius: 14px;
            }

            #sfu-course-hover-card .sfu-course-hover-prof-row + .sfu-course-hover-prof-row {
                margin-top: 6px;
            }

            #sfu-course-hover-card .sfu-course-hover-score {
                width: 31px;
                height: 26px;
                border-radius: 10px;
                font-size: 11px;
            }

            #sfu-course-hover-card .sfu-course-hover-prof-name {
                font-size: 11.5px;
            }

            #sfu-course-hover-card .sfu-course-hover-prof-meta {
                font-size: 10px;
                line-height: 1.25;
            }

            #sfu-course-hover-card .sfu-course-hover-source-badge {
                padding: 1px 6px;
                font-size: 9px;
            }

            #sfu-course-hover-card .sfu-course-hover-history-card {
                margin-top: 8px;
                padding: 8px;
                border: 1px solid var(--sfu-course-card-border);
                border-radius: 17px;
                background:
                    radial-gradient(circle at 12% 24%, color-mix(in srgb, var(--sfu-course-card-accent) 11%, transparent), transparent 34%),
                    linear-gradient(135deg, var(--sfu-course-card-accent-soft), transparent 74%),
                    var(--sfu-course-card-strong);
                box-shadow: 0 10px 22px rgba(15, 23, 42, 0.06);
            }

            #sfu-course-hover-card .sfu-course-hover-history-summary {
                display: grid;
                grid-template-columns: minmax(0, 1fr) auto;
                align-items: center;
                gap: 8px;
            }

            #sfu-course-hover-card .sfu-course-hover-history-title-row {
                display: flex;
                align-items: center;
                gap: 7px;
                min-width: 0;
            }

            #sfu-course-hover-card .sfu-course-hover-history-badge {
                display: inline-flex;
                align-items: center;
                min-height: 18px;
                padding: 2px 6px;
                border-radius: 999px;
                background: var(--sfu-course-card-soft);
                color: var(--sfu-course-card-accent);
                font-size: 9px;
                font-weight: 950;
                line-height: 1;
                white-space: nowrap;
            }

            #sfu-course-hover-card .sfu-course-hover-history-title {
                color: var(--sfu-course-card-text);
                font-size: 12.5px;
                font-weight: 950;
                letter-spacing: -0.02em;
                line-height: 1.1;
            }

            #sfu-course-hover-card .sfu-course-hover-history-toggle {
                justify-self: end;
                min-height: 28px;
                min-width: 76px;
                padding: 6px 10px;
                border: 0;
                border-radius: 999px;
                background: var(--sfu-course-card-accent);
                color: #ffffff;
                box-shadow: 0 10px 20px color-mix(in srgb, var(--sfu-course-card-accent) 16%, transparent);
                font: inherit;
                font-size: 10px;
                font-weight: 950;
                line-height: 1;
                white-space: nowrap;
                cursor: pointer;
                transition: background 120ms ease, transform 120ms ease, box-shadow 120ms ease;
            }

            #sfu-course-hover-card .sfu-course-hover-history-toggle:hover {
                background: color-mix(in srgb, var(--sfu-course-card-accent) 86%, #111827);
                transform: translateY(-1px);
            }

            #sfu-course-hover-card .sfu-course-hover-history-panel {
                margin-top: 8px;
            }

            #sfu-course-hover-card .sfu-course-hover-history-panel[hidden] {
                display: none !important;
            }

            #sfu-course-hover-card .sfu-course-hover-history-panel-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                margin-bottom: 7px;
            }

            #sfu-course-hover-card .sfu-course-hover-history-panel-header .sfu-course-hover-section-title {
                margin: 0;
            }

            #sfu-course-hover-card .sfu-course-hover-history-sort {
                display: inline-flex;
                align-items: center;
                gap: 4px;
                padding: 3px;
                border: 1px solid var(--sfu-course-card-border);
                border-radius: 999px;
                background: var(--sfu-course-card-bg);
            }

            #sfu-course-hover-card .sfu-course-hover-history-sort button {
                min-height: 22px;
                padding: 4px 7px;
                border: 0;
                border-radius: 999px;
                background: transparent;
                color: var(--sfu-course-card-muted);
                font: inherit;
                font-size: 9.5px;
                font-weight: 900;
                line-height: 1;
                cursor: pointer;
                transition: background 120ms ease, color 120ms ease, transform 120ms ease;
            }

            #sfu-course-hover-card .sfu-course-hover-history-sort button:hover {
                color: var(--sfu-course-card-text);
                background: var(--sfu-course-card-soft);
            }

            #sfu-course-hover-card .sfu-course-hover-history-sort button.active {
                background: var(--sfu-course-card-accent);
                color: #ffffff;
                box-shadow: 0 6px 14px color-mix(in srgb, var(--sfu-course-card-accent) 14%, transparent);
            }

            #sfu-course-hover-card .sfu-course-hover-history-list {
                position: relative;
                overflow-y: auto;
                scrollbar-gutter: stable;
                overscroll-behavior: contain;
            }

            @media (max-width: 560px) {
                #sfu-course-hover-card .sfu-course-hover-history-summary {
                    grid-template-columns: 1fr;
                }
                #sfu-course-hover-card .sfu-course-hover-history-toggle {
                    justify-self: stretch;
                    width: 100%;
                }
            }


            .sfu-rmp-button-small.compact,
            .sfu-rmp-rating-badge.compact,
            .sfu-rmp-score-pill.compact,
            .sfu-rmp-course-warning-pill.compact,
            .sfu-cd-pill.compact {
                min-height: 12px !important;
                height: 12px !important;
                min-width: 0 !important;
                padding: 0 3px !important;
                border-radius: 7px !important;
                font-size: 8px !important;
                line-height: 12px !important;
                letter-spacing: 0 !important;
                vertical-align: baseline !important;
                box-sizing: border-box;
            }

            .sfu-rmp-score-pill.compact {
                min-width: 16px !important;
                padding: 0 3px !important;
            }

            .sfu-rmp-button-small.compact,
            .sfu-cd-pill.compact {
                font-size: 8px !important;
                font-weight: 800;
            }

            .sfu-rmp-rating-badge.compact.missing {
                padding: 0 3px !important;
            }

            .sfu-course-r-pill.compact,
            .sfu-cd-pill.compact {
                min-width: 18px !important;
                width: 18px !important;
                height: 14px !important;
                min-height: 14px !important;
                padding: 0 !important;
                line-height: 14px !important;
                font-size: 8px !important;
                font-weight: 900 !important;
                text-align: center;
            }

            .sfu-rmp-course-warning-pill.compact {
                min-width: 12px !important;
                width: 12px !important;
                height: 12px !important;
                min-height: 12px !important;
                padding: 0 !important;
                line-height: 12px !important;
                font-size: 8px !important;
                font-weight: 950 !important;
                flex: 0 0 auto;
                box-sizing: border-box;
            }

            .sfu-rmp-prof-wrapper.peoplesoft.stack-rating {
                display: inline-flex;
                flex-direction: column;
                align-items: flex-start;
                justify-content: flex-start;
                gap: 1px !important;
                line-height: 1.08 !important;
                white-space: normal;
                vertical-align: top;
            }

            .sfu-rmp-prof-wrapper.peoplesoft.stack-rating .sfu-rmp-name {
                display: block;
                white-space: nowrap;
                line-height: 1.08 !important;
            }

            .sfu-rmp-prof-wrapper.peoplesoft.stack-rating .sfu-rmp-metrics-line {
                display: inline-flex;
                align-items: center;
                justify-content: flex-start;
                gap: 2px;
                line-height: 1 !important;
                margin: 1px 0 0 0 !important;
                padding: 0 !important;
                white-space: nowrap;
                width: auto;
                max-width: 100%;
            }


            .sfu-rmp-myschedule-instructor-cell .sfu-rmp-rating-badge.compact,
            .sfu-rmp-myschedule-instructor-cell .sfu-rmp-button-small.compact {
                min-height: 14px !important;
                height: 14px !important;
                padding: 0 5px !important;
                border-radius: 999px !important;
                font-size: 9px !important;
                line-height: 14px !important;
            }

            .sfu-rmp-myschedule-instructor-cell .sfu-rmp-score-pill.compact {
                min-height: 15px !important;
                height: 15px !important;
                min-width: 17px !important;
                padding: 0 4px !important;
                border-radius: 999px !important;
                font-size: 9px !important;
                line-height: 15px !important;
            }

            .sfu-rmp-myschedule-instructor-cell .sfu-rmp-course-warning-pill.compact {
                min-height: 15px !important;
                height: 15px !important;
                min-width: 15px !important;
                width: 15px !important;
                padding: 0 !important;
                border-radius: 999px !important;
                font-size: 9px !important;
                line-height: 15px !important;
            }


            .sfu-rmp-myschedule-instructor-cell .sfu-rmp-prof-wrapper.myschedule.stack-rating .sfu-rmp-rating-badge.compact,
            .sfu-rmp-myschedule-instructor-cell .sfu-rmp-prof-wrapper.myschedule.stack-rating .sfu-rmp-score-pill.compact,
            .sfu-rmp-myschedule-instructor-cell .sfu-rmp-prof-wrapper.myschedule.stack-rating .sfu-rmp-course-warning-pill.compact {
                vertical-align: top !important;
                margin: 0 !important;
                flex: 0 0 auto;
            }

            .sfu-rmp-myschedule-instructor-cell + .credits_block.rightnclear {
                margin-top: -2px !important;
            }

            .sfu-cd-pill.compact[hidden] {
                display: none !important;
            }

            #sfu-rmp-menu {
                position: fixed;
                top: 10px;
                right: 10px;
                z-index: 999999;
                font-family: Arial, sans-serif;
                font-size: 12px;
                width: 248px;
                height: 0;
                pointer-events: none;
                --rmp-panel-bg: #ffffff;
                --rmp-panel-text: #111111;
                --rmp-muted-text: #555555;
                --rmp-soft-text: #666666;
                --rmp-border: #dddddd;
                --rmp-segment-bg: #eeeeee;
                --rmp-segment-button-text: #444444;
                --rmp-clear-bg: #f5f5f5;
                --rmp-clear-hover-bg: #eeeeee;
                --rmp-cache-text: #2f6f2f;
                --rmp-shadow: 0 8px 24px rgba(0, 0, 0, 0.22);
            }

            #sfu-rmp-menu[data-theme="dark"] {
                --rmp-panel-bg: #17191d;
                --rmp-panel-text: #f2f4f8;
                --rmp-muted-text: #b7bfca;
                --rmp-soft-text: #9aa4b2;
                --rmp-border: #353a43;
                --rmp-segment-bg: #262a31;
                --rmp-segment-button-text: #d1d7e0;
                --rmp-clear-bg: #242832;
                --rmp-clear-hover-bg: #303642;
                --rmp-cache-text: #7bd88f;
                --rmp-shadow: 0 8px 26px rgba(0, 0, 0, 0.45);
            }

            #sfu-rmp-menu-toggle {
                position: absolute;
                top: 0;
                right: 0;
                border: none;
                border-radius: 999px;
                background: #111;
                color: white;
                font-size: 11px;
                font-weight: 700;
                padding: 5px 9px;
                cursor: pointer;
                box-shadow: 0 2px 8px rgba(0, 0, 0, 0.22);
                pointer-events: auto;
            }

            #sfu-rmp-menu-panel {
                position: absolute;
                top: 31px;
                right: 0;
                width: 260px;
                padding: 6px;
                border-radius: 12px;
                background: var(--rmp-panel-bg);
                color: var(--rmp-panel-text);
                border: 1px solid var(--rmp-border);
                box-shadow: var(--rmp-shadow);
                pointer-events: auto;
            }

            .sfu-rmp-menu-title {
                font-weight: 800;
                margin-bottom: 3px;
                font-size: 12px;
                line-height: 1.1;
            }

            .sfu-rmp-disclaimer {
                color: var(--rmp-muted-text);
                font-size: 10px;
                line-height: 1.35;
                margin-bottom: 6px;
            }

            .sfu-rmp-menu-group-title {
                color: var(--rmp-soft-text);
                font-size: 9.5px;
                font-weight: 800;
                letter-spacing: 0.04em;
                margin: 5px 0 3px;
                text-transform: uppercase;
            }

            a.sfu-rmp-menu-group-title,
            a.sfu-rmp-official-link {
                display: inline-flex;
                width: fit-content;
                text-decoration: none !important;
                cursor: pointer;
            }

            a.sfu-rmp-menu-group-title:hover,
            a.sfu-rmp-official-link:hover {
                color: var(--rmp-panel-text);
            }

            .sfu-rmp-menu-section {
                display: grid;
                grid-template-columns: 70px 1fr;
                align-items: center;
                gap: 4px;
                margin-bottom: 4px;
            }

            .sfu-rmp-menu-label {
                font-size: 10px;
                color: var(--rmp-muted-text);
                margin-bottom: 0;
                line-height: 1.15;
            }

            .sfu-rmp-help-note {
                display: none;
                margin-top: 4px;
                padding: 6px 7px;
                border: 1px solid var(--rmp-border);
                border-radius: 10px;
                background: var(--rmp-soft-bg);
                color: var(--rmp-muted-text);
                font-size: 10px;
                line-height: 1.25;
            }

            .sfu-rmp-help-note strong {
                color: var(--rmp-panel-text);
            }

            .sfu-rmp-help-note code {
                font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
                font-size: 10px;
            }

            .sfu-rmp-has-tip {
                position: relative;
                display: inline-flex;
                align-items: center;
                cursor: help;
            }

            .sfu-rmp-has-tip::before {
                content: attr(data-tip);
                position: absolute;
                top: calc(100% + 5px);
                left: 0;
                z-index: 1000000;
                width: 238px;
                padding: 6px 7px;
                border-radius: 10px;
                background: var(--rmp-panel-bg);
                color: var(--rmp-panel-text);
                border: 1px solid var(--rmp-border);
                box-shadow: var(--rmp-shadow);
                font-size: 10.5px;
                font-weight: 500;
                letter-spacing: 0;
                line-height: 1.35;
                text-transform: none;
                white-space: normal;
                pointer-events: none;
                opacity: 0;
                visibility: hidden;
                transform: translateY(-2px);
                transition:
                    opacity 0.12s ease,
                    visibility 0s linear 0.12s,
                    transform 0.12s ease;
            }

            .sfu-rmp-control-tip::before {
                left: 50%;
                transform: translate(-50%, -2px);
            }

            .sfu-rmp-has-tip:hover::before {
                opacity: 1;
                visibility: visible;
                transform: translateY(0);
                transition-delay: 0.65s, 0.65s, 0.65s;
            }

            .sfu-rmp-control-tip:hover::before {
                transform: translate(-50%, 0);
            }

            .sfu-rmp-segment {
                display: grid;
                grid-auto-flow: column;
                grid-auto-columns: 1fr;
                gap: 2px;
                padding: 2px;
                border-radius: 999px;
                background: var(--rmp-segment-bg);
                border: 1px solid var(--rmp-border);
            }

            .sfu-rmp-segment button {
                border: none;
                border-radius: 999px;
                background: transparent;
                color: var(--rmp-segment-button-text);
                font-size: 9.5px;
                font-weight: 700;
                padding: 3px 5px;
                cursor: pointer;
                transition: background 0.15s ease, color 0.15s ease;
            }

            .sfu-rmp-segment button.active {
                background: #111;
                color: white;
                box-shadow: 0 1px 5px rgba(0, 0, 0, 0.22);
            }

            #sfu-rmp-clear-cache {
                width: 100%;
                border: 1px solid #ccc;
                border-radius: 9px;
                background: var(--rmp-clear-bg);
                color: var(--rmp-panel-text);
                font-size: 10px;
                padding: 4px 6px;
                cursor: pointer;
                margin-top: 2px;
            }

            #sfu-rmp-clear-cache:hover {
                background: var(--rmp-clear-hover-bg);
            }

            #sfu-rmp-scan-status,
            #sfu-rmp-cache-status {
                margin-top: 3px;
                font-size: 8.5px;
                line-height: 1.15;
                max-height: 18px;
                overflow: hidden;
                color: var(--rmp-muted-text);
            }

            #sfu-rmp-cache-status {
                color: var(--rmp-cache-text);
            }

            .sfu-rmp-menu-note {
                display: none;
                margin-top: 4px;
                color: var(--rmp-soft-text);
                font-size: 10px;
                line-height: 1.3;
            }

            .sfu-rmp-menu-actions {
                display: none;
                grid-template-columns: 1fr 1fr;
                gap: 4px;
                margin-top: 4px;
            }

            .sfu-rmp-small-btn {
                border: 1px solid var(--rmp-border);
                border-radius: 8px;
                background: var(--rmp-clear-bg);
                color: var(--rmp-panel-text);
                font-size: 10px;
                font-weight: 700;
                padding: 5px 5px;
                cursor: pointer;
            }

            .sfu-rmp-small-btn:hover {
                background: var(--rmp-clear-hover-bg);
            }
        `;

        const styleTarget = document.head || document.documentElement || document.body;
        if (styleTarget) styleTarget.appendChild(style);
    }

    function isOwnHelperMutationNode(node) {
        if (!node || node.nodeType !== Node.ELEMENT_NODE) return false;
        return Boolean(node.closest?.("#sfu-course-hover-card, #sfu-rmp-settings-menu, #sfu-course-history-import-widget, .sfu-rmp-prof-wrapper, .sfu-rmp-rating-badge, .sfu-rmp-score-pill, .sfu-course-r-pill, .sfu-cd-pill, .sfu-rmp-course-warning-pill, .sfu-coursys-subject-search, .sfu-instructor-prediction, .sfu-native-course-eligibility"));
    }

    function mutationTouchesOnlyHelperUi(mutation) {
        const nodes = [...Array.from(mutation.addedNodes || []), ...Array.from(mutation.removedNodes || [])];
        return nodes.length > 0 && nodes.every(isOwnHelperMutationNode);
    }

    function observeTableChanges() {
        const target = document.querySelector("#browser_container") || document.querySelector("#page-content") || document.body;
        if (!target) return;

        const observer = new MutationObserver((mutations) => {
            const hasStructuralChange = mutations.some((mutation) => {
                if (mutation.type !== "childList") return false;
                if (isOwnHelperMutationNode(mutation.target) || mutationTouchesOnlyHelperUi(mutation)) return false;
                return (mutation.addedNodes && mutation.addedNodes.length) || (mutation.removedNodes && mutation.removedNodes.length);
            });
            if (hasStructuralChange) scheduleProcessTable(160);
        });

        const options = { childList: true, subtree: true };
        observer.observe(target, options);
        window.addEventListener("pagehide", () => observer.disconnect());
        window.addEventListener("pageshow", event => {
            if (!event.persisted) return;
            observer.observe(target, options);
            scheduleProcessTable(0);
        });
    }

    // Chrome extension static CourseDiggers mode: no calendar loader/map builder is shown or needed.
    function getPrebuiltCourseDiggersMapCount() {
        if (typeof window !== "undefined" && Number.isFinite(Number(window.SFU_COURSEDIGGERS_PREBUILT_MAP_COUNT))) {
            return Number(window.SFU_COURSEDIGGERS_PREBUILT_MAP_COUNT);
        }
        return Object.keys(KNOWN_COURSEDIGGERS_IDS || {}).length;
    }

    function getPrebuiltCourseDiggersStatusText() {
        return "";
    }

    function getPrebuiltCourseDiggersProgressInfo() {
        return {
            phase: "Bundled map",
            active: false,
            complete: true,
            paused: false,
            pauseRequested: false,
            percent: 100,
            scanned: COURSEDIGGERS_FULL_INDEX.maxId,
            maxId: COURSEDIGGERS_FULL_INDEX.maxId,
            count: getPrebuiltCourseDiggersMapCount(),
            calendarCourses: 0,
            calendarSubjects: 0,
            currentSubject: "",
            prebuilt: true
        };
    }

    getCourseDiggersIndexStatusText = getPrebuiltCourseDiggersStatusText;
    getCourseDiggersProgressInfo = getPrebuiltCourseDiggersProgressInfo;
    buildSfuCalendarCourseList = async function () {
        return { courses: {}, subjects: {}, count: 0, subjectCount: 0, prebuilt: true };
    };
    buildCourseDiggersFullIndex = async function () {
        return { map: { ...KNOWN_COURSEDIGGERS_IDS }, complete: true, count: getPrebuiltCourseDiggersMapCount(), prebuilt: true };
    };
    buildSfuCalendarCourseDiggersMap = buildCourseDiggersFullIndex;
    ensureCourseDiggersFullIndexStarted = function () {
        // No-op: the map is bundled with the extension.
    };
    resetCourseDiggersFullIndex = function () {
        // No-op: the bundled map should not be cleared by users.
    };
    resetSfuCalendarCourseIndex = function () {
        // No-op: no calendar-built map is used.
    };
    refreshVisibleCourseDiggersPillsFromIndex = function () {
        // Legacy CD pills were removed in v3.4.8. CourseDiggers is rendered lazily inside Course R.
        removeCourseDiggersPills();
    };
    applyExactCourseDiggersState = function (pill, pretty, url) {
        pill.classList.remove("loading", "missing");
        lockHelperPillPaint(pill);
        pill.dataset.sfuCdStatus = "exact";
        pill.textContent = "CD";
        pill.href = url;
        pill.target = "_blank";
        pill.rel = "noopener noreferrer";
        pill.title = `Open CourseDiggers statistics for ${pretty}`;
        pill.setAttribute("aria-label", `Open CourseDiggers statistics for ${pretty}`);
    };
    applyMissingCourseDiggersState = function (pill) {
        if (pill && typeof pill.remove === "function") pill.remove();
    };
    createCourseDiggersPill = function (courseCode, options = {}) {
        const pretty = prettyCourseCodeForDisplay(courseCode);
        const knownUrl = getKnownCourseDiggersUrl(pretty);
        if (!knownUrl) return null;
        const pill = document.createElement("a");
        pill.className = `sfu-cd-pill${options.compact ? " compact" : ""}`;
        pill.rel = "noopener noreferrer";
        pill.dataset.sfuCdCourse = pretty;
        applyExactCourseDiggersState(pill, pretty, knownUrl);
        return pill;
    };
    attachCourseDiggersPill = function (target, courseCode, options = {}) {
        if (!isRmpEnabledForCurrentPage()) return false;
        if (!target || !courseCode) return false;
        const pretty = prettyCourseCodeForDisplay(courseCode);
        const knownUrl = getKnownCourseDiggersUrl(pretty);
        const isAnchor = target.matches?.("a");
        const alreadyHasPill = Boolean(findAdjacentCourseActionPill(target, "sfu-cd-pill"));

        if (alreadyHasPill) return true;
        if (!pretty || target.dataset.sfuCdProcessed === "true") return true;
        if (!knownUrl) return false;

        target.dataset.sfuCdProcessed = "true";
        target.classList.add("sfu-cd-course-target");
        const pill = createCourseDiggersPill(pretty, options);
        if (!pill) return false;

        const rPill = findAdjacentCourseActionPill(target, "sfu-course-r-pill");
        if (isAnchor) {
            if (rPill && rPill.parentNode === target.parentNode) {
                rPill.after(document.createTextNode(" "), pill);
            } else {
                target.after(document.createTextNode(" "), pill);
            }
        } else {
            if (rPill && rPill.parentNode === target) {
                rPill.after(document.createTextNode(" "), pill);
            } else {
                target.appendChild(document.createTextNode(" "));
                target.appendChild(pill);
            }
        }
        return true;
    };

    // Chrome extension mode: settings UI is handled by popup.html, not by an in-page floating menu.
    createSettingsMenu = function () {};

    function getPopupStatusText() {
        const settings = loadSettings();
        if (!settings.helperEnabled) return "All helper features are off.";

        const pieces = [];
        const disabledText = getCurrentPageRmpDisabledText();
        if (disabledText) {
            return disabledText;
        }
        if (document.querySelector("#courses")) {
            pieces.push(`CourSys visible rows scanned: ${getVisibleRowsCount()}.`);
        } else {
            const peopleSoftCount = getProcessedPeopleSoftRowsCount();
            const myScheduleCount = getProcessedMyScheduleRowsCount();
            const outlineCount = getProcessedOutlineInstructorsCount();
            const calendarCount = getProcessedCalendarSectionsCount();
            if (peopleSoftCount) pieces.push(`goSFU Course Cart row(s) scanned: ${peopleSoftCount}.`);
            else if (myScheduleCount) pieces.push(`mySchedule instructor row(s) scanned: ${myScheduleCount}.`);
            else if (outlineCount) pieces.push(`Course outline instructor block(s) scanned: ${outlineCount}.`);
            else if (calendarCount) pieces.push(`Calendar instructor section(s) scanned: ${calendarCount}.`);
            else pieces.push("No visible SFU instructor sections found on this page.");
        }

        try {
            const cdStatusText = getCourseDiggersIndexStatusText();
            if (cdStatusText) pieces.push(cdStatusText);
        } catch {
            // Ignore status errors.
        }

        return pieces.join(" ");
    }

    function getPopupResponsePayload(extra = {}) {
        return {
            ok: true,
            settings: loadSettings(),
            status: getPopupStatusText(),
            cdStatus: getCourseDiggersProgressInfo(),
            siteInfo: getCurrentRmpSiteInfo(),
            pageType: typeof getCurrentPageType === "function" ? getCurrentPageType() : "unknown",
            ...extra
        };
    }

    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.onChanged) {
        chrome.storage.onChanged.addListener((changes, areaName) => {
            if (areaName !== "local") return;
            if (changes[STORAGE_PREFIX + "cache-revision"]) clearRmpCache();
            if (changes[COURSE_HISTORY_OPEN_REQUEST_KEY]) maybeOpenRequestedCourseHistory();
            if(changes[SUBJECT_PREFERENCES_KEY]){
                courSysPinnedSubjects=normalizeCourSysSubjectPins(changes[SUBJECT_PREFERENCES_KEY].newValue?.pinnedSubjects);
                courSysSubjectPinsRevision++;
                try{localStorage.setItem(SUBJECT_PREFERENCES_KEY,JSON.stringify({pinnedSubjects:courSysPinnedSubjects}));}catch{}
                refreshCourSysSubjectPreferences();
            }

        });
    }
    SFUSettingsStorage.watch(settings => {
        applySettingsUpdate(settings);
        if (["go.sfu.ca", "sims.erp.sfu.ca"].includes(location.hostname)) {
            lastCourseHistoryOpenRequestCheckAt = 0;
            void maybeOpenRequestedCourseHistory();
        }
    });

    if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage) {
        chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
            const extensionOrigin = chrome.runtime.getURL("");
            if (sender.id !== chrome.runtime.id || !["popup.html", "settings.html"].some(page => sender.url?.split(/[?#]/, 1)[0] === extensionOrigin + page)) return false;
            if (!message || typeof message !== "object") return false;

            if (message.type === "SFU_RMP_GET_STATUS" || message.type === "SFU_RMP_GET_SETTINGS") {
                sendResponse(getPopupResponsePayload());
                return false;
            }

            if (message.type === "SFU_RMP_GET_DEBUG_CONTEXT") {
                sendResponse({ ok: true, context: getDebugContext() });
                return false;
            }

            if (message.type === "SFU_RMP_SETTINGS_UPDATED") {
                SFUSettingsStorage.read().then(settings => {
                    applySettingsUpdate(settings);
                    sendResponse(getPopupResponsePayload());
                }).catch(() => sendResponse({ ok: false }));
                return true;
            }

            if (message.type === "SFU_RMP_CLEAR_CONTENT_MEMORY_CACHE") {
                clearRmpCache();
                sendResponse(getPopupResponsePayload({ settings: loadSettings() }));
                return false;
            }

            if (message.type === "SFU_RMP_BUILD_CD_MAP") {
                const forceCalendar = Boolean(message.forceCalendar);
                const forceCourseDiggers = Boolean(message.forceCourseDiggers);
                buildSfuCalendarCourseDiggersMap({ forceCalendar, forceCourseDiggers }).then(() => {
                    refreshVisibleCourseDiggersPillsFromIndex();
                    processTable();
                }).catch(() => {
                    // The popup can be closed while the page continues; keep failures silent on-page.
                });
                sendResponse(getPopupResponsePayload({ settings: loadSettings() }));
                return false;
            }

            if (message.type === "SFU_RMP_PAUSE_CD_MAP") {
                courseDiggersIndexRuntime.pauseRequested = true;
                notifyCourseDiggersIndexListeners({
                    ...getCourseDiggersProgressInfo(),
                    paused: true,
                    updatedAt: Date.now()
                });
                sendResponse(getPopupResponsePayload({ settings: loadSettings() }));
                return false;
            }

            if (message.type === "SFU_RMP_RESET_CD_MAP") {
                resetCourseDiggersFullIndex();
                resetSfuCalendarCourseIndex();
                memoryCache.clear();
                resetRenderedCells();
                sendResponse(getPopupResponsePayload({ settings: loadSettings() }));
                return false;
            }

            return false;
        });
    }


    function updatePanelSelection(selection, force = false) {
        if (!selection || (!force && JSON.stringify(selection) === JSON.stringify(panelSelection))) return;
        panelSelection = selection;
        const hint = document.getElementById("panel-hint");
        const settings = loadSettings();
        if (!settings.helperEnabled || !settings.courseHoverEnabled || !isRmpEnabledForSetting(selection.siteKey)) {
            hideCourseHoverCard();
            hint.textContent = "Course cards are off. Enable them in SFU Helper settings.";
            hint.hidden = false;
            return;
        }
        hint.hidden = true;
        showCourseHoverCard(document.body, selection.course);
    }

    if (inCoursePanel) {
        addStyles();
        applyTheme();
        installRuntimeErrorLogging();
        chrome.windows.getCurrent().then(async ({ id }) => {
            const key = `course-panel:${id}`;
            chrome.storage.session.onChanged.addListener(changes => {
                if (changes[key]) updatePanelSelection(changes[key].newValue);
            });
            const stored = await chrome.storage.session.get(key);
            if (!panelSelection) updatePanelSelection(stored[key]);
        });
        return;
    }

    document.addEventListener('click',handleCourseHoverOutsideClick,true);

    window.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && !courseHoverState.card?.querySelector(".sfu-capacity-filters:popover-open")) hideCourseHoverCard();
    });

    installRuntimeErrorLogging();
    try {
        appendActionLog("content.loaded", {
            pageType: getCurrentPageType(),
            status: typeof getPopupStatusText === "function" ? getPopupStatusText() : "",
            settings: loadSettings()
        }, "info");
    } catch {
        // Startup logging must never break page features.
    }

    processTable();
    observeTableChanges();
    // PeopleSoft and mySchedule can update existing cells without inserting nodes.
    if (["go.sfu.ca", "sims.erp.sfu.ca", "myschedule.erp.sfu.ca"].includes(location.hostname)) {
        processTableWatchdogTimer = window.setInterval(() => {
            if (document.visibilityState !== "hidden") scheduleProcessTable(250);
        }, 30000);
    }
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState !== "hidden" && processTableDeferredWhileHidden) scheduleProcessTable(40);
    });
    window.addEventListener("pagehide", () => {
        if (processTableWatchdogTimer) window.clearInterval(processTableWatchdogTimer);
        if (processTableScheduleTimer) window.clearTimeout(processTableScheduleTimer);
        if (courseHistoryWidgetPlacementFrame) window.cancelAnimationFrame(courseHistoryWidgetPlacementFrame);
    }, { once: true });
})();

})();
