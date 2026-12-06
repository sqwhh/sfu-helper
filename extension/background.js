"use strict";

if (typeof importScripts === "function") importScripts("crowdmark/crowdmark-background.js", "crowdmark/crowdmark-course-background.js");

const memoryCache = new Map();
const inFlightRequests = new Map();
const shortResponseCache = new Map();
const BACKGROUND_MEMORY_CACHE_LIMIT = 300;
const RMP_GRAPHQL_RESPONSE_CACHE_MS = 30 * 1000;
const BACKGROUND_MAX_REQUEST_BODY_BYTES = 256 * 1024;
const BACKGROUND_MAX_TIMEOUT_MS = 30000;
const ALLOWED_XHR_HOSTS = new Set([
  "www.ratemyprofessors.com",
  "ratemyprofessors.com",
  "coursys.sfu.ca",
  "www.coursediggers.com",
  "coursediggers.com",
  "www.sfu.ca",
  "sfu.ca"
]);
const ALLOWED_XHR_METHODS = new Set(["GET", "POST"]);
const ALLOWED_EXTENSION_PAGES = new Set(["taken-courses.html", "settings.html"]);
const STORAGE_PREFIX = "course-rmp-helper-v2:";
const LOG_KEY = STORAGE_PREFIX + "action-log";
const LOG_SCHEMA_VERSION = "sfu-helper-log/v2";
const LOG_MAX_ENTRIES = 1200;
const LOG_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const LOG_FLUSH_DELAY_MS = 750;
const LOG_FLUSH_MAX_BATCH = 80;
let logWriteQueue = Promise.resolve();
let logFlushTimer = null;
let pendingLogEntries = [];
let logSequence = 0;
const LOG_SESSION_ID = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

function setMemoryCacheEntry(key, value) {
  if (memoryCache.has(key)) memoryCache.delete(key);
  memoryCache.set(key, value);
  while (memoryCache.size > BACKGROUND_MEMORY_CACHE_LIMIT) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey === undefined) break;
    memoryCache.delete(oldestKey);
  }
  return value;
}

function isAllowedSender(sender = {}) {
  const ownOrigin = chrome.runtime.getURL("");
  const candidates = [sender.url, sender.origin, sender.documentUrl]
    .map((value) => String(value || "").trim())
    .filter(Boolean);
  if (!candidates.length) return true;

  return candidates.some((rawUrl) => {
    if (rawUrl.startsWith(ownOrigin)) return true;
    try {
      const url = new URL(rawUrl);
      const host = url.hostname.toLowerCase();
      return host === "sfu.ca" || host.endsWith(".sfu.ca");
    } catch {
      return false;
    }
  });
}

function safeString(value, limit = 500) {
  return String(value ?? "").replace(/[\r\n\t]+/g, " ").slice(0, limit);
}

function redactUrl(value) {
  try {
    const url = new URL(String(value || ""));
    const sensitive = /token|key|pass|password|auth|session|sid|jwt|secret|code/i;
    for (const key of Array.from(url.searchParams.keys())) {
      if (sensitive.test(key)) url.searchParams.set(key, "[redacted]");
    }
    return url.href.slice(0, 600);
  } catch {
    return safeString(value, 600);
  }
}

function tryParseJson(value) {
  try { return JSON.parse(String(value || "")); } catch { return null; }
}

function graphqlOperationNameFromBody(data) {
  const parsed = tryParseJson(data);
  const query = parsed && parsed.query ? String(parsed.query) : "";
  const match = query.match(/\b(?:query|mutation)\s+([A-Za-z0-9_]+)/);
  return match ? match[1] : "";
}

function summarizeGraphqlRequestBody(data) {
  const parsed = tryParseJson(data);
  if (!parsed) return {};
  const vars = parsed.variables || {};
  const queryVar = vars.query && typeof vars.query === "object" ? vars.query : null;
  return {
    operation: graphqlOperationNameFromBody(data),
    variables: {
      text: safeString(vars.text ?? queryVar?.text ?? "", 120),
      schoolID: safeString(vars.schoolID ?? queryVar?.schoolID ?? "", 80),
      first: typeof vars.first === "number" ? vars.first : "",
      after: vars.after ? "[cursor]" : "",
      id: vars.id ? safeString(vars.id, 80) : ""
    }
  };
}

function summarizeGraphqlResponseText(responseText) {
  const parsed = tryParseJson(responseText);
  if (!parsed) {
    return {
      parseable: false,
      preview: safeString(responseText, 500)
    };
  }
  const data = parsed.data || {};
  const teachers = data?.newSearch?.teachers?.edges;
  const batchTeacherKeys = data?.newSearch && typeof data.newSearch === "object"
    ? Object.keys(data.newSearch).filter((key) => /^teacher\d+$/i.test(key))
    : [];
  const batchRatingKeys = data && typeof data === "object"
    ? Object.keys(data).filter((key) => /^teacher\d+$/i.test(key))
    : [];
  const autocompleteTeachers = data?.autocomplete?.teachers?.edges;
  const ratingEdges = data?.node?.ratings?.edges;
  const node = data?.node || null;
  return {
    parseable: true,
    dataKeys: data && typeof data === "object" ? Object.keys(data).slice(0, 12) : [],
    errors: Array.isArray(parsed.errors) ? parsed.errors.slice(0, 5).map((error) => ({
      message: safeString(error?.message || error, 260),
      path: Array.isArray(error?.path) ? error.path.join(".") : ""
    })) : [],
    teacherEdges: Array.isArray(teachers) ? teachers.length : (teachers === null ? "null" : "missing"),
    batchTeacherAliases: batchTeacherKeys.length,
    batchRatingAliases: batchRatingKeys.length,
    autocompleteTeacherEdges: Array.isArray(autocompleteTeachers) ? autocompleteTeachers.length : (autocompleteTeachers === null ? "null" : "missing"),
    ratingEdges: Array.isArray(ratingEdges) ? ratingEdges.length : (ratingEdges === null ? "null" : "missing"),
    nodeType: node && typeof node === "object" ? safeString(node.__typename || node.id || "node", 80) : ""
  };
}

function summarizeHtmlResponseText(responseText) {
  const text = String(responseText || "");
  return {
    responseBytes: text.length,
    hasProfessorLinks: /\/professor\/\d+/.test(text),
    hasNextData: /__NEXT_DATA__/.test(text),
    hasCloudflare: /cloudflare|cf-chl|Just a moment/i.test(text),
    title: safeString((text.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "", 160),
    preview: safeString(text.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " "), 500)
  };
}

function sanitizeLogValue(value, depth = 0) {
  if (value === undefined || value === null) return undefined;
  if (depth > 5) return safeString(value, 300);
  if (["number", "boolean"].includes(typeof value)) return value;
  if (typeof value === "string") return /https?:\/\//i.test(value) ? redactUrl(value) : safeString(value, 700);
  if (Array.isArray(value)) return value.slice(0, 30).map((item) => sanitizeLogValue(item, depth + 1)).filter((item) => item !== undefined);
  if (typeof value === "object") {
    const output = {};
    for (const [key, child] of Object.entries(value).slice(0, 60)) {
      if (/password|token|secret|authorization|cookie|jwt/i.test(key)) {
        output[key] = "[redacted]";
        continue;
      }
      const sanitized = sanitizeLogValue(child, depth + 1);
      if (sanitized !== undefined) output[safeString(key, 80)] = sanitized;
    }
    return output;
  }
  return safeString(value, 300);
}

function normalizeLogEntry(entry = {}) {
  const at = Number(entry.at) || Date.now();
  const action = safeString(entry.action || entry.event || "event", 140);
  const level = ["debug", "info", "warn", "error"].includes(String(entry.level || "").toLowerCase())
    ? String(entry.level).toLowerCase()
    : (/error|fail|quota|exception|timeout/i.test(action) ? "warn" : "info");

  return {
    schemaVersion: LOG_SCHEMA_VERSION,
    id: `${LOG_SESSION_ID}-${++logSequence}`,
    sessionId: LOG_SESSION_ID,
    seq: logSequence,
    at,
    timestamp: new Date(at).toISOString(),
    level,
    source: safeString(entry.source || "background", 40),
    component: safeString(entry.component || entry.source || "background", 60),
    event: action,
    action,
    page: safeString(entry.page || "background", 160),
    path: safeString(entry.path || "", 240),
    url: entry.url ? redactUrl(entry.url) : undefined,
    details: sanitizeLogValue(entry.details || {}) || {}
  };
}

async function writeLogEntries(entries = []) {
  if (!entries.length) return;
  const now = Date.now();
  const stored = await chrome.storage.local.get(LOG_KEY);
  const existing = Array.isArray(stored[LOG_KEY]) ? stored[LOG_KEY] : [];
  const next = existing
    .filter((item) => item && Number(item.at) >= now - LOG_MAX_AGE_MS)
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

function appendLogEntry(entry = {}) {
  pendingLogEntries.push(normalizeLogEntry(entry));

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

function logFetchResult(message, response, elapsedMs) {
  try {
    const parsed = new URL(message.url || "");
    const isRmp = /ratemyprofessors\.com$/i.test(parsed.hostname);
    const isGraphql = isRmp && parsed.pathname === "/graphql";
    const details = {
      method: message.method || "GET",
      host: parsed.hostname,
      status: response && response.status ? response.status : 0,
      ok: Boolean(response && response.ok),
      timedOut: Boolean(response && response.timedOut),
      error: response && response.error ? response.error : "",
      durationMs: Math.round(elapsedMs),
      query: parsed.hostname === "coursys.sfu.ca" || isRmp ? parsed.search.slice(0, 500) : "",
      responseBytes: response?.responseText ? String(response.responseText).length : 0,
      finalUrl: response?.finalUrl && response.finalUrl !== message.url ? redactUrl(response.finalUrl) : ""
    };

    if (isGraphql) {
      details.graphqlRequest = summarizeGraphqlRequestBody(message.data || "");
      details.graphqlResponse = summarizeGraphqlResponseText(response?.responseText || "");
    } else if (isRmp) {
      details.rmpHtml = summarizeHtmlResponseText(response?.responseText || "");
    }

    appendLogEntry({
      source: "background",
      page: parsed.hostname,
      path: parsed.pathname,
      action: "network.fetch",
      level: response && (response.error || response.timedOut || response.status >= 400 || (details.graphqlResponse?.errors || []).length || details.rmpHtml?.hasCloudflare) ? "warn" : "debug",
      details
    });
  } catch {
    // Ignore log formatting errors.
  }
}

function normalizeHeaders(headers) {
  const result = {};
  if (!headers || typeof headers !== "object") return result;
  const blocked = /^(cookie|set-cookie|host|origin|referer|content-length|connection|proxy-|sec-)/i;
  for (const [key, value] of Object.entries(headers)) {
    const name = safeString(key, 80);
    if (!name || blocked.test(name)) continue;
    if (typeof value !== "undefined" && value !== null) result[name] = String(value);
  }
  return result;
}

function headersToString(headers) {
  try {
    return Array.from(headers.entries()).map(([key, value]) => `${key}: ${value}`).join("\r\n");
  } catch {
    return "";
  }
}

async function extensionFetch({ method = "GET", url, headers = {}, data = null, timeout = 0, bypassCache = false }) {
  const normalizedMethod = String(method || "GET").toUpperCase();
  if (!ALLOWED_XHR_METHODS.has(normalizedMethod)) {
    return { error: "Method not allowed", status: 0, responseText: "", finalUrl: url || "" };
  }

  if (!url || !/^https?:\/\//i.test(url)) {
    return { error: "Invalid URL", status: 0, responseText: "", finalUrl: url || "" };
  }

  if (data !== null && data !== undefined && String(data).length > BACKGROUND_MAX_REQUEST_BODY_BYTES) {
    return { error: "Request body too large", status: 0, responseText: "", finalUrl: url || "" };
  }

  let parsedUrl = null;
  try {
    parsedUrl = new URL(url);
  } catch {
    return { error: "Invalid URL", status: 0, responseText: "", finalUrl: url || "" };
  }

  if (!ALLOWED_XHR_HOSTS.has(parsedUrl.hostname)) {
    return { error: "Host not allowed", status: 0, responseText: "", finalUrl: url };
  }

  const cacheKey = `${normalizedMethod}:${url}:${data || ""}`;
  const isRmpGraphqlPost = normalizedMethod === "POST"
    && /(^|\.)ratemyprofessors\.com$/i.test(parsedUrl.hostname)
    && parsedUrl.pathname === "/graphql";
  if (normalizedMethod === "GET" && !bypassCache && memoryCache.has(cacheKey)) return memoryCache.get(cacheKey);
  if (isRmpGraphqlPost) {
    const cached = shortResponseCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return Promise.resolve({ ...cached.response, sfuHelperBackgroundCache: true });
    if (cached) shortResponseCache.delete(cacheKey);
    if (inFlightRequests.has(cacheKey)) return inFlightRequests.get(cacheKey);
  }

  const controller = new AbortController();
  let timer = null;
  const timeoutMs = Math.min(Math.max(Number(timeout) || 0, 0), BACKGROUND_MAX_TIMEOUT_MS);
  if (timeoutMs > 0) {
    timer = setTimeout(() => controller.abort(), timeoutMs);
  }

  const promise = fetch(url, {
    method: normalizedMethod,
    headers: normalizeHeaders(headers),
    body: normalizedMethod === "GET" ? undefined : data,
    credentials: parsedUrl.hostname === "coursys.sfu.ca" ? "include" : "omit",
    cache: normalizedMethod === "GET" ? "no-store" : "default",
    signal: controller.signal
  }).then(async (response) => {
    const responseText = await response.text();
    return {
      ok: response.ok,
      status: response.status,
      responseText,
      finalUrl: response.url || url,
      responseHeaders: headersToString(response.headers)
    };
  }).catch((error) => {
    if (error && error.name === "AbortError") {
      return { timedOut: true, status: 0, responseText: "", finalUrl: url };
    }
    return { error: String(error && error.message ? error.message : error), status: 0, responseText: "", finalUrl: url };
  }).finally(() => {
    if (timer) clearTimeout(timer);
  });

  if (normalizedMethod === "GET" && !bypassCache) {
    setMemoryCacheEntry(cacheKey, promise);
    promise.then((response) => {
      if (!response || response.timedOut || response.error || response.status < 200 || response.status >= 300) {
        memoryCache.delete(cacheKey);
      }
    }).catch(() => memoryCache.delete(cacheKey));
  } else if (isRmpGraphqlPost) {
    inFlightRequests.set(cacheKey, promise);
    promise.then((response) => {
      inFlightRequests.delete(cacheKey);
      if (response && !response.timedOut && !response.error && response.status >= 200 && response.status < 300) {
        shortResponseCache.set(cacheKey, {
          expiresAt: Date.now() + RMP_GRAPHQL_RESPONSE_CACHE_MS,
          response
        });
        if (shortResponseCache.size > 120) {
          const oldestKey = shortResponseCache.keys().next().value;
          if (oldestKey !== undefined) shortResponseCache.delete(oldestKey);
        }
      }
    }).catch(() => inFlightRequests.delete(cacheKey));
  }
  return promise;
}

try {
  self.addEventListener("error", (event) => {
    appendLogEntry({
      source: "background",
      level: "error",
      action: "runtime.error",
      details: { message: event.message || "error", filename: event.filename || "", line: event.lineno || 0, column: event.colno || 0 }
    });
  });
  self.addEventListener("unhandledrejection", (event) => {
    appendLogEntry({
      source: "background",
      level: "error",
      action: "runtime.unhandledRejection",
      details: { reason: event.reason && event.reason.stack ? event.reason.stack : String(event.reason || "") }
    });
  });
} catch {
  // Some extension contexts do not expose these listeners.
}

appendLogEntry({
  source: "background",
  level: "info",
  action: "extension.backgroundStarted",
  details: { sessionId: LOG_SESSION_ID }
});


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

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== "object") return false;

  if (message.type === "SFU_HELPER_OPEN_EXTENSION_PAGE") {
    if (!isAllowedSender(sender)) {
      sendResponse({ ok: false, error: "Sender not allowed" });
      return false;
    }

    const page = String(message.page || "")
      .split(/[?#]/, 1)[0]
      .replace(/^\/+/, "");
    if (!ALLOWED_EXTENSION_PAGES.has(page)) {
      sendResponse({ ok: false, error: "Page not allowed" });
      return false;
    }

    chrome.tabs.create({ url: chrome.runtime.getURL(page), active: true }, (tab) => {
      const runtimeError = chrome.runtime.lastError;
      if (runtimeError) {
        appendLogEntry({
          source: "background",
          component: "navigation",
          level: "error",
          action: "extensionPage.openFailed",
          details: { page, message: runtimeError.message || "Could not open page" }
        });
        sendResponse({ ok: false, error: runtimeError.message || "Could not open page" });
        return;
      }

      appendLogEntry({
        source: "background",
        component: "navigation",
        action: "extensionPage.open",
        details: { page, tabId: tab?.id || 0 }
      });
      sendResponse({ ok: true, tabId: tab?.id || 0 });
    });
    return true;
  }

  if (message.type === "SFU_RMP_XHR") {
    if (!isAllowedSender(sender)) {
      sendResponse({ error: "Sender not allowed", status: 0, responseText: "", finalUrl: message.url || "" });
      return false;
    }
    const startedAt = performance.now();
    extensionFetch(message).then((response) => {
      logFetchResult(message, response, performance.now() - startedAt);
      sendResponse(response);
    });
    return true;
  }

  if (message.type === "SFU_RMP_APPEND_LOG") {
    const entry = message.entry || {};
    if (String(entry.level || "info").toLowerCase() === "debug") {
      sendResponse({ ok: true, skipped: true });
      return false;
    }
    appendLogEntry(entry).then(() => sendResponse({ ok: true }));
    return true;
  }

  if (message.type === "SFU_RMP_GET_LOGS") {
    flushLogEntries().then(() => chrome.storage.local.get(LOG_KEY)).then((stored) => {
      sendResponse({
        ok: true,
        schemaVersion: LOG_SCHEMA_VERSION,
        sessionId: LOG_SESSION_ID,
        maxEntries: LOG_MAX_ENTRIES,
        maxAgeMs: LOG_MAX_AGE_MS,
        entries: Array.isArray(stored[LOG_KEY]) ? stored[LOG_KEY] : []
      });
    }).catch((error) => sendResponse({ ok: false, error: String(error && error.message ? error.message : error), entries: [] }));
    return true;
  }

  if (message.type === "SFU_RMP_RESET_LOG") {
    if (logFlushTimer) {
      clearTimeout(logFlushTimer);
      logFlushTimer = null;
    }
    pendingLogEntries = [];
    logWriteQueue = logWriteQueue.then(async () => {
      await chrome.storage.local.remove(LOG_KEY);
      await writeLogEntries([normalizeLogEntry({ source: "background", level: "info", action: "log.reset" })]);
    }).catch(() => {});
    logWriteQueue.then(() => sendResponse({ ok: true }));
    return true;
  }

  if (message.type === "SFU_RMP_CLEAR_BACKGROUND_MEMORY_CACHE") {
    memoryCache.clear();
    inFlightRequests.clear();
    shortResponseCache.clear();
    appendLogEntry({ source: "background", action: "cache.clearBackground", details: {} });
    sendResponse({ ok: true });
    return false;
  }

  return false;
});
