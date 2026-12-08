"use strict";

const sfuDarkAppearance = (() => {
  const root = document.documentElement;
  if (!["text/html", "application/xhtml+xml"].includes(document.contentType) ||
      (root && root.localName !== "html")) return null;

  // PeopleSoft can create its target document in an inline frame. The
  // browser supplies the embedding origin even for a sandboxed srcdoc.
  const isInlineFrame = location.protocol === "about:" &&
    ["blank", "srcdoc"].includes(location.pathname) && window.parent !== window;
  let pageUrl = location.href;
  if (isInlineFrame) {
    try {
      pageUrl = window.parent.location.href;
    } catch {
      pageUrl = location.ancestorOrigins[0];
    }
  }
  if (!pageUrl || pageUrl === "null") return null;

  const { hostname: host, pathname } = new URL(pageUrl);
  const isSfuHost = host === "sfu.ca" || host.endsWith(".sfu.ca");
  const isCrowdmark = host === "app.crowdmark.com";
  const isCourseDiggers = host === "coursediggers.com" || host === "www.coursediggers.com";
  if (!isSfuHost && !isCrowdmark && !isCourseDiggers) return null;

  const path = pathname.toLowerCase();
  let site = "sfu";
  if (isCrowdmark) site = "crowdmark";
  else if (isCourseDiggers) site = "coursediggers";
  else if (host === "canvas.sfu.ca") site = "canvas";
  else if (host === "coursys.sfu.ca") site = "coursys";
  else if (host === "myschedule.erp.sfu.ca") site = "myschedule";
  else if (host === "sims.erp.sfu.ca" || host === "go.sfu.ca") site = "gosfu";
  else if (host === "cas.sfu.ca") site = "cas";
  else if (host === "www.sfu.ca" || host === "sfu.ca") {
    if (path.startsWith("/students/calendar/")) site = "calendar";
    else if (path === "/outlines.html") site = "outlines";
  }

  const isGoSfuLogin = !isInlineFrame && site === "gosfu" &&
    (path === "/" || /^\/ps[cp]\/[^/]+\/(?:[^/]+\/)*s\/weblib_sfu\.iscript1\.fieldformula\.iscript_cassignin\/?$/.test(path));
  const siteControl = {
    coursys: "rmpCourSysEnabled",
    myschedule: "rmpMyScheduleEnabled",
    gosfu: "rmpGoSfuEnabled",
    calendar: "rmpCalendarEnabled",
    outlines: "rmpOutlinesEnabled"
  }[site];

  const settingsKey = "course-rmp-helper-v2:settings";

  function normalizeBoolean(value, fallback) {
    if (typeof value === "boolean") return value;
    if (typeof value === "string") {
      const normalized = value.trim().toLowerCase();
      if (["true", "on", "1", "yes"].includes(normalized)) return true;
      if (["false", "off", "0", "no"].includes(normalized)) return false;
    }
    return fallback;
  }

  function shouldEnable(settings) {
    return normalizeBoolean(settings?.sfuDarkModeEnabled, false) &&
      normalizeBoolean(settings?.helperEnabled, true) &&
      (!siteControl || normalizeBoolean(settings?.[siteControl], true));
  }

  function cacheSettings(settings) {
    if (!isSfuHost) return;
    try { localStorage.setItem(SFUSettingsStorage.appearanceKey, JSON.stringify(SFUSettingsStorage.appearance(settings))); } catch {}
  }

  function readCachedSettings() {
    if (!isSfuHost) return null;
    try { return JSON.parse(localStorage.getItem(SFUSettingsStorage.appearanceKey) || "null"); } catch { return null; }
  }

  async function readSettings() {
    try {
      await SFUSettingsStorage.migrateOrigin().catch(() => {});
      const settings = (await chrome.storage.local.get(settingsKey))[settingsKey];
      return SFUSettingsStorage.appearance(settings);
    } catch {
      return readCachedSettings();
    }
  }

  let antiFlashPending = true;

  function removeAntiFlash() {
    const element = document.documentElement;
    if (!element) return;
    delete element.dataset.sfuHelperAntiflash;
    delete element.dataset.sfuHelperAntiflashSite;
  }

  function updateAntiFlash(settings) {
    if (!antiFlashPending) return;
    const element = document.documentElement;
    if (!element) return;
    if (shouldEnable(settings)) {
      element.dataset.sfuHelperAntiflash = "dark";
      element.dataset.sfuHelperAntiflashSite = site;
    } else {
      removeAntiFlash();
    }
  }

  function finishAntiFlash() {
    antiFlashPending = false;
    removeAntiFlash();
  }

  updateAntiFlash(readCachedSettings());
  const initialSettings = readSettings().then((settings) => {
    updateAntiFlash(settings);
    return settings;
  });

  return { site, isGoSfuLogin, settingsKey, shouldEnable, cacheSettings, readSettings, initialSettings, finishAntiFlash };
})();
