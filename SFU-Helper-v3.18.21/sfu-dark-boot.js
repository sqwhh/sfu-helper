"use strict";

(() => {
  try {
    const contentType = String(document.contentType || "").toLowerCase();
    const rootName = String(document.documentElement?.nodeName || "").toLowerCase();
    if ((contentType && !["text/html", "application/xhtml+xml"].includes(contentType)) || (rootName && rootName !== "html")) return;
  } catch {
    return;
  }

  const STORAGE_PREFIX = "course-rmp-helper-v2:";
  const SETTINGS_KEY = STORAGE_PREFIX + "settings";

  function normalizeBoolean(value, fallback) {
    if (typeof value === "boolean") return value;
    if (typeof value === "string") {
      const normalized = value.trim().toLowerCase();
      if (["true", "on", "1", "yes"].includes(normalized)) return true;
      if (["false", "off", "0", "no"].includes(normalized)) return false;
    }
    return fallback;
  }

  function isSfuDomain() {
    const host = String(location.hostname || "").toLowerCase();
    return host === "sfu.ca" || host.endsWith(".sfu.ca");
  }

  function getSiteKey() {
    const host = String(location.hostname || "").toLowerCase();
    const path = String(location.pathname || "").toLowerCase();
    if (host === "coursys.sfu.ca") return "coursys";
    if (host === "myschedule.erp.sfu.ca") return "myschedule";
    if (host === "sims.erp.sfu.ca" || host === "go.sfu.ca") return "gosfu";
    if (host === "www.sfu.ca" && path.startsWith("/students/calendar/")) return "calendar";
    if (host === "www.sfu.ca" && path.startsWith("/outlines.html")) return "outlines";
    return isSfuDomain() ? "sfu" : "";
  }

  function siteControlFor(siteKey) {
    if (siteKey === "coursys") return "rmpCourSysEnabled";
    if (siteKey === "myschedule") return "rmpMyScheduleEnabled";
    if (siteKey === "gosfu") return "rmpGoSfuEnabled";
    if (siteKey === "calendar") return "rmpCalendarEnabled";
    if (siteKey === "outlines") return "rmpOutlinesEnabled";
    return "";
  }

  function shouldPreDarken(settings, siteKey) {
    // SFU dark mode is opt-in. Never pre-darken when no saved settings exist.
    if (!settings || typeof settings !== "object") return false;

    const helperEnabled = normalizeBoolean(settings.helperEnabled, true);
    const darkEnabled = normalizeBoolean(settings.sfuDarkModeEnabled, null);
    const siteControl = siteControlFor(siteKey);
    const siteEnabled = siteControl ? normalizeBoolean(settings[siteControl], true) : true;

    if (helperEnabled === false || siteEnabled === false) return false;
    return darkEnabled === true;
  }

  function readCachedSettings() {
    try {
      const parsed = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null");
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch {
      return null;
    }
  }

  function applyAntiFlash(siteKey) {
    const root = document.documentElement;
    if (!root) return;
    root.dataset.sfuHelperAntiflash = "dark";
    root.dataset.sfuHelperAntiflashSite = siteKey;
    root.style.setProperty("color-scheme", "dark", "important");
    root.style.setProperty("background-color", "#171818", "important");

    // Insert a tiny inline backup style immediately. The full stylesheet from
    // the manifest is already injected at document_start, but this covers the
    // earliest possible paint even if stylesheet parsing lags by a few ms.
    if (!document.getElementById("sfu-helper-antiflash-inline")) {
      const style = document.createElement("style");
      style.id = "sfu-helper-antiflash-inline";
      style.textContent = `
html[data-sfu-helper-antiflash="dark"],
html[data-sfu-helper-antiflash="dark"] body {
  color-scheme: dark !important;
  background-color: #171818 !important;
}
html[data-sfu-helper-antiflash="dark"] #container,
html[data-sfu-helper-antiflash="dark"] #page,
html[data-sfu-helper-antiflash="dark"] #page-content,
html[data-sfu-helper-antiflash="dark"] .main {
  background-color: #232525 !important;
  color: #e8e2d9 !important;
}`;
      (document.head || root).appendChild(style);
    }
  }

  const siteKey = getSiteKey();
  if (!isSfuDomain() || !siteKey) return;

  const cachedSettings = readCachedSettings();
  if (shouldPreDarken(cachedSettings, siteKey)) {
    applyAntiFlash(siteKey);
    return;
  }

  // New SFU subdomains such as cas.sfu.ca do not have this origin's
  // localStorage cache yet. Try extension storage once; it may still run
  // before first paint and it also seeds localStorage for future loads.
  try {
    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get(SETTINGS_KEY).then((stored) => {
        const settings = stored && stored[SETTINGS_KEY];
        if (!shouldPreDarken(settings, siteKey)) return;
        try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch {}
        applyAntiFlash(siteKey);
      }).catch(() => {});
    }
  } catch {
    // Anti-flash is best-effort only.
  }
})();
