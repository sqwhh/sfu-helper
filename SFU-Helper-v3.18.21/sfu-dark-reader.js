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
  const DARK_READER_OPTIONS = {
    brightness: 100,
    contrast: 90,
    sepia: 10
  };

  const SFU_RED_TEXTURE_URL = "https://www.sfu.ca/etc/designs/clf/clientlibs/clf/source/assets/textured-red-01-small.png";
  const GOSFU_LOGIN_TEXTURE_URL = "https://sims.erp.sfu.ca/sfu_images/textured-red-01.png";
  const SFU_BRANDING_WORDMARK_FALLBACK_URL = "data:image/png;base64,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";

  const HELPER_UI_SELECTOR = [
    "#sfu-rmp-menu",
    "#sfu-course-history-import-widget",
    "#sfu-course-hover-card",
    ".sfu-rmp-rating-badge",
    ".sfu-rmp-score-pill",
    ".sfu-rmp-course-warning-pill",
    ".sfu-rmp-prof-wrapper",
    ".sfu-course-r-pill",
    ".sfu-cd-pill",
    ".sfu-coursys-subject-search",
    ".sfu-coursys-subject-suggestions",
    ".sfu-course-hover-target",
    ".sfu-course-r-target",
    ".sfu-cd-course-target"
  ].join(",");

  const DARK_READER_FIXES = {
    // Dark Reader normally injects a small inline proxy script. MV3/CSP can
    // reject it and spam chrome://extensions/errors, so the bundled build is
    // also patched to skip that proxy. These flags document the intent.
    disableStyleSheetsProxy: true,
    disableCustomElementRegistryProxy: true,
    ignoreInlineStyle: [
      "[data-sfu-helper-ui]",
      "[data-sfu-helper-ui] *"
    ],
    ignoreImageAnalysis: [
      "[data-sfu-helper-ui]",
      "[data-sfu-helper-ui] *",
      "html",
      "body",
      "#page > header .branding",
      "#page > header .branding *",
      "header:has(> .heading .brand-title) .branding",
      "header:has(> .heading .brand-title) .branding *"
    ],
    css: `
/* SFU Calendar/Outlines native site background protection. Keep the
   original SFU red texture visible behind the page. Keep the native
   SFU header/logo strip on its own captured header background so the
   transparent branding image stays readable instead of sitting on red. */
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"],
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] body,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"],
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] body,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"],
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] body {
  background-color: var(--sfu-helper-site-bg-color, #a6192e) !important;
  background-image: var(--sfu-helper-site-bg-image, url("https://www.sfu.ca/etc/designs/clf/clientlibs/clf/source/assets/textured-red-01-small.png")) !important;
  background-size: var(--sfu-helper-site-bg-size, auto) !important;
  background-position: var(--sfu-helper-site-bg-position, top left) !important;
  background-repeat: var(--sfu-helper-site-bg-repeat, repeat) !important;
  background-attachment: var(--sfu-helper-site-bg-attachment, scroll) !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-gosfu-login="true"] {
  background-color: #171818 !important;
  background-image: none !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-gosfu-login="true"] body {
  background-color: transparent !important;
  background-image: none !important;
  position: relative !important;
  min-height: 100vh !important;
}

/* goSFU sign-in page only: keep the original red texture, but render it
   as a dark-mode inverted texture instead of flattening it to a plain
   gray background. The filter is applied only to the background layer,
   not to the page content. */
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-gosfu-login="true"] body::before {
  content: "" !important;
  position: fixed !important;
  inset: 0 !important;
  background-color: var(--sfu-helper-site-bg-color, #a6192e) !important;
  background-image: var(--sfu-helper-site-bg-image, url("https://sims.erp.sfu.ca/sfu_images/textured-red-01.png")) !important;
  background-size: var(--sfu-helper-site-bg-size, auto) !important;
  background-position: var(--sfu-helper-site-bg-position, top left) !important;
  background-repeat: var(--sfu-helper-site-bg-repeat, repeat) !important;
  background-attachment: var(--sfu-helper-site-bg-attachment, scroll) !important;
  filter: invert(1) hue-rotate(180deg) brightness(0.52) contrast(1.08) saturate(0.9) !important;
  pointer-events: none !important;
  z-index: 0 !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-gosfu-login="true"] body > * {
  position: relative !important;
  z-index: 1 !important;
}

/* Keep SFU Helper widgets visually stable when Dark Reader is enabled.
   Dark mode should affect the native SFU/CourSys page, not recolor RMP,
   CourseDiggers, score pills, or the Course R button. */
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

/* goSFU sign-in page only: PeopleSoft puts a white-to-gray
   -webkit-gradient directly on .header. Replace it with the same
   dark gray header feel used on SFU Calendar, while keeping the red
   login page texture outside the header. Do not apply this to /psp,
   /cs, Course Cart, or other goSFU directories. */
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-gosfu-login="true"] .header {
  background-color: var(--darkreader-background-3d3935, #363737) !important;
  background-image: none !important;
  box-shadow: none !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-gosfu-login="true"] .header > .heading,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-gosfu-login="true"] .header .brand-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-gosfu-login="true"] .header .branding,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-gosfu-login="true"] .header .site_title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-gosfu-login="true"] .header #site_title {
  background-color: transparent !important;
  background-image: none !important;
  box-shadow: none !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] body > #container > #page > header,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] #container > #page > header,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] #page > header,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] header:has(> .heading .brand-title),
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] body > #container > #page > header,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] #container > #page > header,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] #page > header,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] header:has(> .heading .brand-title) {
  background-color: var(--sfu-helper-native-header-bg-color, #eeeeee) !important;
  background-image: none !important;
  background-size: var(--sfu-helper-native-header-bg-size, auto) !important;
  background-position: var(--sfu-helper-native-header-bg-position, top left) !important;
  background-repeat: var(--sfu-helper-native-header-bg-repeat, repeat) !important;
  background-attachment: var(--sfu-helper-native-header-bg-attachment, scroll) !important;
  border-top-color: var(--sfu-helper-native-header-border-top-color, #003087) !important;
  box-shadow: none !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] #page > header > .heading,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] #page > header > .actionable-header,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] #page > header .brand-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] #page > header .site-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] #page > header .global-links,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] header:has(> .heading .brand-title) > .heading,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] header:has(> .heading .brand-title) > .actionable-header,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] header:has(> .heading .brand-title) .brand-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] header:has(> .heading .brand-title) .site-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] header:has(> .heading .brand-title) .global-links,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] #page > header > .heading,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] #page > header > .actionable-header,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] #page > header .brand-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] #page > header .site-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] #page > header .global-links,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] header:has(> .heading .brand-title) > .heading,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] header:has(> .heading .brand-title) > .actionable-header,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] header:has(> .heading .brand-title) .brand-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] header:has(> .heading .brand-title) .site-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] header:has(> .heading .brand-title) .global-links {
  background-color: transparent !important;
  background-image: none !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] #page > header .site-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] #page > header .site-title a,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] header:has(> .heading .brand-title) .site-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] header:has(> .heading .brand-title) .site-title a,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] #page > header .site-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] #page > header .site-title a,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] header:has(> .heading .brand-title) .site-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] header:has(> .heading .brand-title) .site-title a {
  color: var(--sfu-helper-native-site-title-color, #3d3935) !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] #page > header .branding,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] header:has(> .heading .brand-title) .branding,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] #page > header .branding,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] header:has(> .heading .brand-title) .branding {
  background-image: var(--sfu-helper-branding-bg-image) !important;
  background-size: var(--sfu-helper-branding-bg-size, contain) !important;
  background-position: var(--sfu-helper-branding-bg-position, top left) !important;
  background-repeat: var(--sfu-helper-branding-bg-repeat, no-repeat) !important;
  background-color: transparent !important;
  filter: none !important;
  mix-blend-mode: normal !important;
  opacity: 1 !important;
  color-scheme: light !important;
  forced-color-adjust: none !important;
}


/* CourSys full-page dark theme. CourSys uses the same SFU CLF shell as
   Calendar, but the extension previously only ran on /browse. These rules
   make the root dashboard and normal CourSys pages dark too. */
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] {
  color-scheme: dark !important;
  background-color: var(--sfu-helper-site-bg-color, #a6192e) !important;
  background-image: var(--sfu-helper-site-bg-image, url("https://www.sfu.ca/etc/designs/clf/clientlibs/clf/source/assets/textured-red-01-small.png")) !important;
  background-size: var(--sfu-helper-site-bg-size, auto) !important;
  background-position: var(--sfu-helper-site-bg-position, top left) !important;
  background-repeat: var(--sfu-helper-site-bg-repeat, repeat) !important;
  background-attachment: var(--sfu-helper-site-bg-attachment, scroll) !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] body {
  color-scheme: dark !important;
  color: #e8e2d9 !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] #container,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] #page {
  background-color: #232525 !important;
  color: #e8e2d9 !important;
  box-shadow: 0 0 18px rgba(0, 0, 0, 0.75) !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] #page > header,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] header:has(> .heading .brand-title) {
  background-color: var(--darkreader-background-3d3935, #363737) !important;
  background-image: none !important;
  border-top-color: var(--sfu-helper-native-header-border-top-color, #2f6bc2) !important;
  box-shadow: none !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] #page > header > .heading,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] #page > header > .actionable-header,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] #page > header .brand-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] #page > header .site-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] #page > header .global-links,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] header:has(> .heading .brand-title) > .heading,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] header:has(> .heading .brand-title) > .actionable-header,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] header:has(> .heading .brand-title) .brand-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] header:has(> .heading .brand-title) .site-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] header:has(> .heading .brand-title) .global-links {
  background-color: transparent !important;
  background-image: none !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] #page > header .branding,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] header:has(> .heading .brand-title) .branding {
  width: 300px !important;
  height: 46px !important;
  display: block !important;
  flex: 0 0 300px !important;
  background-image: var(--sfu-helper-branding-bg-image, none), url("data:image/png;base64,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") !important;
  background-size: var(--sfu-helper-branding-bg-size, contain), contain !important;
  background-position: var(--sfu-helper-branding-bg-position, top left), top left !important;
  background-repeat: var(--sfu-helper-branding-bg-repeat, no-repeat), no-repeat !important;
  background-color: transparent !important;
  filter: none !important;
  mix-blend-mode: normal !important;
  opacity: 1 !important;
  visibility: visible !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .site-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .site-title a,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .actionable-header,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .actionable-header label,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] #sysmenu {
  color: #f2efe9 !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .header-divider {
  background-color: #2f3030 !important;
  color: #d7d0c7 !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] #page-content,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .main,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] section.main,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .parsys.main_content,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .inherited-parsys,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .subnav-wrapper,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .mobile-sub-nav {
  background-color: #232525 !important;
  color: #e8e2d9 !important;
  box-shadow: none !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] h1,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] h2,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] h3,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] h4,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] h5,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] h6,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] p,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] li,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] dd,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] dt,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] label,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] legend,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] th {
  color: #e8e2d9 !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] #page-content a,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] #sysmenu a,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .subnav-wrapper a,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .collapsible-heading a {
  color: #ff7a8a !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a:hover,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] #page-content a:hover,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .collapsible-heading a:hover {
  color: #ff9aaa !important;
  opacity: 1 !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .subnav-wrapper h2 {
  color: #ff8796 !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .subnav-wrapper li.newsec,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] hr,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] table,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] th,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td {
  border-color: #4a4f55 !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .collapsible-heading,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .semester.collapsible-heading {
  background-color: #1d1f22 !important;
  border: 1px solid #41464d !important;
  border-radius: 4px !important;
  padding: 0.2em 0.45em !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .collapsible-content {
  background-color: transparent !important;
  color: #e8e2d9 !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] input,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] select,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] textarea,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] button {
  background-color: #303234 !important;
  color: #f2efe9 !important;
  border-color: #66615a !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] input::placeholder,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] textarea::placeholder {
  color: #b8b1a5 !important;
  opacity: 1 !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] input[type="submit"],
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] input[type="button"],
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] button[type="submit"],
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .submit {
  background-color: #7f1324 !important;
  color: #ffffff !important;
  border-color: #c35b69 !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] table,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] thead,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] tbody,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] tr {
  background-color: #232525 !important;
  color: #e8e2d9 !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] tr:nth-child(even),
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .odd,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .even {
  background-color: #292c2f !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] pre,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] code,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .highlight {
  background-color: #181a1d !important;
  color: #f0e9df !important;
  border-color: #3f454d !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] footer {
  background-color: #2f3030 !important;
  color: #cfc7bd !important;
}

html[data-sfu-helper-dark-reader="on"] [data-sfu-helper-ui],
html[data-sfu-helper-dark-reader="on"] [data-sfu-helper-ui] * {
  forced-color-adjust: none !important;
  color-scheme: light !important;
}

html[data-sfu-helper-dark-reader="on"] #sfu-rmp-menu[data-theme="dark"],
html[data-sfu-helper-dark-reader="on"] #sfu-rmp-menu[data-theme="dark"] *,
html[data-sfu-helper-dark-reader="on"] #sfu-course-history-import-widget[data-theme="dark"],
html[data-sfu-helper-dark-reader="on"] #sfu-course-history-import-widget[data-theme="dark"] * {
  color-scheme: dark !important;
}

html[data-sfu-helper-dark-reader="on"] #sfu-rmp-menu {
  --rmp-panel-bg: #ffffff !important;
  --rmp-panel-text: #111111 !important;
  --rmp-muted-text: #555555 !important;
  --rmp-soft-text: #666666 !important;
  --rmp-border: #dddddd !important;
  --rmp-segment-bg: #eeeeee !important;
  --rmp-segment-button-text: #444444 !important;
  --rmp-clear-bg: #f5f5f5 !important;
  --rmp-clear-hover-bg: #eeeeee !important;
  --rmp-cache-text: #2f6f2f !important;
  --rmp-shadow: 0 8px 24px rgba(0, 0, 0, 0.22) !important;
}
html[data-sfu-helper-dark-reader="on"] #sfu-rmp-menu[data-theme="dark"] {
  --rmp-panel-bg: #17191d !important;
  --rmp-panel-text: #f2f4f8 !important;
  --rmp-muted-text: #b7bfca !important;
  --rmp-soft-text: #9aa4b2 !important;
  --rmp-border: #353a43 !important;
  --rmp-segment-bg: #262a31 !important;
  --rmp-segment-button-text: #d1d7e0 !important;
  --rmp-clear-bg: #242832 !important;
  --rmp-clear-hover-bg: #303642 !important;
  --rmp-cache-text: #7bd88f !important;
  --rmp-shadow: 0 8px 26px rgba(0, 0, 0, 0.45) !important;
}
html[data-sfu-helper-dark-reader="on"] #sfu-rmp-menu-panel {
  background: var(--rmp-panel-bg) !important;
  color: var(--rmp-panel-text) !important;
  border-color: var(--rmp-border) !important;
  box-shadow: var(--rmp-shadow) !important;
}
html[data-sfu-helper-dark-reader="on"] #sfu-rmp-menu-toggle,
html[data-sfu-helper-dark-reader="on"] .sfu-rmp-segment button.active {
  background: #111111 !important;
  color: #ffffff !important;
}
html[data-sfu-helper-dark-reader="on"] .sfu-rmp-menu-label,
html[data-sfu-helper-dark-reader="on"] .sfu-rmp-disclaimer,
html[data-sfu-helper-dark-reader="on"] .sfu-rmp-menu-note,
html[data-sfu-helper-dark-reader="on"] #sfu-rmp-scan-status {
  color: var(--rmp-muted-text) !important;
}
html[data-sfu-helper-dark-reader="on"] .sfu-rmp-menu-title,
html[data-sfu-helper-dark-reader="on"] .sfu-rmp-help-note strong {
  color: var(--rmp-panel-text) !important;
}

html[data-sfu-helper-dark-reader="on"] .sfu-rmp-rating-badge { background: #111111 !important; color: #ffffff !important; }
html[data-sfu-helper-dark-reader="on"] .sfu-rmp-rating-badge.loading { background: #777777 !important; color: #ffffff !important; }
html[data-sfu-helper-dark-reader="on"] .sfu-rmp-rating-badge.missing { background: #eeeeee !important; color: #333333 !important; border-color: #cccccc !important; }
html[data-sfu-helper-dark-reader="on"] .sfu-cd-pill { background: #3b6ea8 !important; color: #ffffff !important; }
html[data-sfu-helper-dark-reader="on"] .sfu-cd-pill.loading { background: #777777 !important; color: #ffffff !important; }
html[data-sfu-helper-dark-reader="on"] .sfu-cd-pill.missing { background: #eeeeee !important; color: #444444 !important; border-color: #cccccc !important; }
html[data-sfu-helper-dark-reader="on"] .sfu-course-r-pill { background: #b5121b !important; color: #ffffff !important; }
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
html[data-sfu-helper-dark-reader="on"] .sfu-rmp-course-warning-pill { background: #f59e0b !important; color: #ffffff !important; border-color: #b45309 !important; }

/* Hard lock SFU Helper pills against CourSys dark-theme broad link/text rules.
   These selectors intentionally outrank the native-page overrides below, so
   toggling SFU dark mode cannot recolor RMP, score, CourseDiggers, warning,
   or Course R pills. */
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a.sfu-rmp-button-small,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td a.sfu-rmp-button-small,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] th a.sfu-rmp-button-small,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a.sfu-rmp-rating-badge:not(.missing),
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td a.sfu-rmp-rating-badge:not(.missing),
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] th a.sfu-rmp-rating-badge:not(.missing) {
  background: #111111 !important;
  color: #ffffff !important;
  border-color: transparent !important;
  filter: none !important;
  mix-blend-mode: normal !important;
  color-scheme: light !important;
  forced-color-adjust: none !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a.sfu-rmp-rating-badge.loading,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td a.sfu-rmp-rating-badge.loading,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] th a.sfu-rmp-rating-badge.loading,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a.sfu-cd-pill.loading,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td a.sfu-cd-pill.loading,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] th a.sfu-cd-pill.loading {
  background: #777777 !important;
  color: #ffffff !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a.sfu-rmp-rating-badge.missing,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td a.sfu-rmp-rating-badge.missing,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] th a.sfu-rmp-rating-badge.missing,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a.sfu-cd-pill.missing,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td a.sfu-cd-pill.missing,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] th a.sfu-cd-pill.missing {
  background: #eeeeee !important;
  color: #333333 !important;
  border-color: #cccccc !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a.sfu-cd-pill:not(.missing):not(.loading),
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td a.sfu-cd-pill:not(.missing):not(.loading),
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] th a.sfu-cd-pill:not(.missing):not(.loading) {
  background: #3b6ea8 !important;
  color: #ffffff !important;
  border-color: transparent !important;
  filter: none !important;
  mix-blend-mode: normal !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a.sfu-rmp-score-pill.green,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td a.sfu-rmp-score-pill.green { background: #2f9e44 !important; color: #ffffff !important; }
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a.sfu-rmp-score-pill.yellow,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td a.sfu-rmp-score-pill.yellow { background: #c9a227 !important; color: #ffffff !important; }
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a.sfu-rmp-score-pill.orange,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td a.sfu-rmp-score-pill.orange { background: #dd7f24 !important; color: #ffffff !important; }
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a.sfu-rmp-score-pill.soft-red,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td a.sfu-rmp-score-pill.soft-red { background: #cf5f5f !important; color: #ffffff !important; }
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a.sfu-rmp-score-pill.red,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td a.sfu-rmp-score-pill.red { background: #b4232a !important; color: #ffffff !important; }
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a.sfu-rmp-score-pill.unknown,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td a.sfu-rmp-score-pill.unknown { background: #8a8a8a !important; color: #ffffff !important; }

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] button.sfu-course-r-pill,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td button.sfu-course-r-pill,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] th button.sfu-course-r-pill {
  background: #b5121b !important;
  color: #ffffff !important;
  border-color: transparent !important;
  filter: none !important;
  mix-blend-mode: normal !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a.sfu-rmp-course-warning-pill,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td a.sfu-rmp-course-warning-pill,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] th a.sfu-rmp-course-warning-pill {
  background: #f59e0b !important;
  color: #ffffff !important;
  border-color: #b45309 !important;
  filter: none !important;
  mix-blend-mode: normal !important;
}

html[data-sfu-helper-dark-reader="on"] #sfu-course-hover-card {
  background: #ffffff !important;
  color: #111827 !important;
  border-color: rgba(15, 23, 42, 0.14) !important;
  box-shadow: 0 18px 48px rgba(15, 23, 42, 0.24) !important;
}
html[data-sfu-helper-dark-reader="on"] #sfu-course-hover-card .sfu-course-hover-title,
html[data-sfu-helper-dark-reader="on"] #sfu-course-hover-card .sfu-course-hover-prof-name { color: #111827 !important; }
html[data-sfu-helper-dark-reader="on"] #sfu-course-hover-card .sfu-course-hover-subtitle,
html[data-sfu-helper-dark-reader="on"] #sfu-course-hover-card .sfu-course-hover-prof-meta,
html[data-sfu-helper-dark-reader="on"] #sfu-course-hover-card .sfu-course-hover-note,
html[data-sfu-helper-dark-reader="on"] #sfu-course-hover-card .sfu-course-hover-empty { color: #667085 !important; }
html[data-sfu-helper-dark-reader="on"] #sfu-course-hover-card .sfu-course-hover-prof-row,
html[data-sfu-helper-dark-reader="on"] #sfu-course-hover-card .sfu-course-hover-chance-item,
html[data-sfu-helper-dark-reader="on"] #sfu-course-hover-card .sfu-course-hover-empty { background: #f9fafb !important; border-color: #e5e7eb !important; }

html[data-sfu-helper-dark-reader="on"] .sfu-coursys-subject-search,
html[data-sfu-helper-dark-reader="on"] .sfu-coursys-subject-search * {
  color-scheme: dark !important;
}
html[data-sfu-helper-dark-reader="on"] .sfu-coursys-subject-search-input {
  background: #3d3935 !important;
  color: #f2efe9 !important;
  border: 1px solid #7b7265 !important;
  border-radius: 3px !important;
  box-shadow: none !important;
  outline: none !important;
}
html[data-sfu-helper-dark-reader="on"] .sfu-coursys-subject-search-input::placeholder {
  color: #b8b1a5 !important;
  opacity: 1 !important;
}
html[data-sfu-helper-dark-reader="on"] .sfu-coursys-subject-search-input:hover {
  background: #3d3935 !important;
  border-color: #8f8475 !important;
}
html[data-sfu-helper-dark-reader="on"] .sfu-coursys-subject-search-input:focus {
  background: #3d3935 !important;
  color: #ffffff !important;
  border-color: #b8b1a5 !important;
  outline: none !important;
  box-shadow: 0 0 0 1px rgba(184, 177, 165, 0.45) !important;
}
html[data-sfu-helper-dark-reader="on"] .sfu-coursys-subject-suggestions {
  background: #3d3935 !important;
  color: #f2efe9 !important;
  border: 1px solid #7b7265 !important;
  border-radius: 3px !important;
  box-shadow: 0 5px 14px rgba(0, 0, 0, 0.28) !important;
}
html[data-sfu-helper-dark-reader="on"] .sfu-coursys-subject-suggestion {
  background: transparent !important;
  color: #f2efe9 !important;
  border-radius: 2px !important;
}
html[data-sfu-helper-dark-reader="on"] .sfu-coursys-subject-suggestion:hover,
html[data-sfu-helper-dark-reader="on"] .sfu-coursys-subject-suggestion:focus,
html[data-sfu-helper-dark-reader="on"] .sfu-coursys-subject-suggestion.active {
  background: #55514c !important;
  color: #ffffff !important;
}
html[data-sfu-helper-dark-reader="on"] .sfu-coursys-subject-suggestion strong {
  color: #ffffff !important;
}
html[data-sfu-helper-dark-reader="on"] .sfu-coursys-subject-suggestion span,
html[data-sfu-helper-dark-reader="on"] .sfu-coursys-subject-suggestion.empty {
  color: #c7c0b5 !important;
}

html[data-sfu-helper-dark-reader="on"] #sfu-course-history-import-widget {
  background: var(--sfu-import-bg) !important;
  color: var(--sfu-import-text) !important;
  border-color: var(--sfu-import-border) !important;
  box-shadow: var(--sfu-import-shadow) !important;
}
html[data-sfu-helper-dark-reader="on"] #sfu-course-history-import-widget .sfu-import-copy,
html[data-sfu-helper-dark-reader="on"] #sfu-course-history-import-status,
html[data-sfu-helper-dark-reader="on"] #sfu-course-history-import-count { color: var(--sfu-import-muted) !important; }
html[data-sfu-helper-dark-reader="on"] #sfu-course-history-import-button { background: #22c55e !important; color: #052e16 !important; }
html[data-sfu-helper-dark-reader="on"] #sfu-course-history-import-button:disabled { background: var(--sfu-import-soft) !important; color: var(--sfu-import-muted) !important; }
`
  };

  const NATIVE_HEADER_STYLE_ID = "sfu-helper-native-header-dark-fix";
  const NATIVE_HEADER_DARK_CSS = `
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"],
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] body,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"],
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] body,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"],
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] body {
  background-color: var(--sfu-helper-site-bg-color, #a6192e) !important;
  background-image: var(--sfu-helper-site-bg-image, url("https://www.sfu.ca/etc/designs/clf/clientlibs/clf/source/assets/textured-red-01-small.png")) !important;
  background-size: var(--sfu-helper-site-bg-size, auto) !important;
  background-position: var(--sfu-helper-site-bg-position, top left) !important;
  background-repeat: var(--sfu-helper-site-bg-repeat, repeat) !important;
  background-attachment: var(--sfu-helper-site-bg-attachment, scroll) !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-gosfu-login="true"] {
  background-color: #171818 !important;
  background-image: none !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-gosfu-login="true"] body {
  background-color: transparent !important;
  background-image: none !important;
  position: relative !important;
  min-height: 100vh !important;
}

/* goSFU sign-in page only: keep the original red texture, but render it
   as a dark-mode inverted texture instead of flattening it to a plain
   gray background. The filter is applied only to the background layer,
   not to the page content. */
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-gosfu-login="true"] body::before {
  content: "" !important;
  position: fixed !important;
  inset: 0 !important;
  background-color: var(--sfu-helper-site-bg-color, #a6192e) !important;
  background-image: var(--sfu-helper-site-bg-image, url("https://sims.erp.sfu.ca/sfu_images/textured-red-01.png")) !important;
  background-size: var(--sfu-helper-site-bg-size, auto) !important;
  background-position: var(--sfu-helper-site-bg-position, top left) !important;
  background-repeat: var(--sfu-helper-site-bg-repeat, repeat) !important;
  background-attachment: var(--sfu-helper-site-bg-attachment, scroll) !important;
  filter: invert(1) hue-rotate(180deg) brightness(0.52) contrast(1.08) saturate(0.9) !important;
  pointer-events: none !important;
  z-index: 0 !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-gosfu-login="true"] body > * {
  position: relative !important;
  z-index: 1 !important;
}

/* goSFU sign-in page only: PeopleSoft puts a white-to-gray
   -webkit-gradient directly on .header. Replace it with the same
   dark gray header feel used on SFU Calendar, while keeping the red
   login page texture outside the header. Do not apply this to /psp,
   /cs, Course Cart, or other goSFU directories. */
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-gosfu-login="true"] .header {
  background-color: var(--darkreader-background-3d3935, #363737) !important;
  background-image: none !important;
  box-shadow: none !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-gosfu-login="true"] .header > .heading,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-gosfu-login="true"] .header .brand-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-gosfu-login="true"] .header .branding,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-gosfu-login="true"] .header .site_title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-gosfu-login="true"] .header #site_title {
  background-color: transparent !important;
  background-image: none !important;
  box-shadow: none !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] body > #container > #page > header,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] #container > #page > header,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] #page > header,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] header:has(> .heading .brand-title),
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] body > #container > #page > header,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] #container > #page > header,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] #page > header,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] header:has(> .heading .brand-title) {
  background-color: var(--sfu-helper-native-header-bg-color, #eeeeee) !important;
  background-image: none !important;
  background-size: var(--sfu-helper-native-header-bg-size, auto) !important;
  background-position: var(--sfu-helper-native-header-bg-position, top left) !important;
  background-repeat: var(--sfu-helper-native-header-bg-repeat, repeat) !important;
  background-attachment: var(--sfu-helper-native-header-bg-attachment, scroll) !important;
  border-top-color: var(--sfu-helper-native-header-border-top-color, #003087) !important;
  box-shadow: none !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] #page > header > .heading,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] #page > header > .actionable-header,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] #page > header .brand-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] #page > header .site-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] #page > header .global-links,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] header:has(> .heading .brand-title) > .heading,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] header:has(> .heading .brand-title) > .actionable-header,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] header:has(> .heading .brand-title) .brand-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] header:has(> .heading .brand-title) .site-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] header:has(> .heading .brand-title) .global-links,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] #page > header > .heading,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] #page > header > .actionable-header,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] #page > header .brand-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] #page > header .site-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] #page > header .global-links,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] header:has(> .heading .brand-title) > .heading,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] header:has(> .heading .brand-title) > .actionable-header,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] header:has(> .heading .brand-title) .brand-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] header:has(> .heading .brand-title) .site-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] header:has(> .heading .brand-title) .global-links {
  background-color: transparent !important;
  background-image: none !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] #page > header .site-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] #page > header .site-title a,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] header:has(> .heading .brand-title) .site-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="calendar"] header:has(> .heading .brand-title) .site-title a,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] #page > header .site-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] #page > header .site-title a,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] header:has(> .heading .brand-title) .site-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="outlines"] header:has(> .heading .brand-title) .site-title a {
  color: var(--sfu-helper-native-site-title-color, #3d3935) !important;
}

/* CourSys full-page dark theme native override. CourSys uses the same SFU CLF shell as
   Calendar, but the extension previously only ran on /browse. These rules
   make the root dashboard and normal CourSys pages dark too. */
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] {
  color-scheme: dark !important;
  background-color: var(--sfu-helper-site-bg-color, #a6192e) !important;
  background-image: var(--sfu-helper-site-bg-image, url("https://www.sfu.ca/etc/designs/clf/clientlibs/clf/source/assets/textured-red-01-small.png")) !important;
  background-size: var(--sfu-helper-site-bg-size, auto) !important;
  background-position: var(--sfu-helper-site-bg-position, top left) !important;
  background-repeat: var(--sfu-helper-site-bg-repeat, repeat) !important;
  background-attachment: var(--sfu-helper-site-bg-attachment, scroll) !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] body {
  color-scheme: dark !important;
  color: #e8e2d9 !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] #container,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] #page {
  background-color: #232525 !important;
  color: #e8e2d9 !important;
  box-shadow: 0 0 18px rgba(0, 0, 0, 0.75) !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] #page > header,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] header:has(> .heading .brand-title) {
  background-color: var(--darkreader-background-3d3935, #363737) !important;
  background-image: none !important;
  border-top-color: var(--sfu-helper-native-header-border-top-color, #2f6bc2) !important;
  box-shadow: none !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] #page > header > .heading,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] #page > header > .actionable-header,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] #page > header .brand-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] #page > header .site-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] #page > header .global-links,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] header:has(> .heading .brand-title) > .heading,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] header:has(> .heading .brand-title) > .actionable-header,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] header:has(> .heading .brand-title) .brand-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] header:has(> .heading .brand-title) .site-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] header:has(> .heading .brand-title) .global-links {
  background-color: transparent !important;
  background-image: none !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] #page > header .branding,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] header:has(> .heading .brand-title) .branding {
  width: 300px !important;
  height: 46px !important;
  display: block !important;
  flex: 0 0 300px !important;
  background-image: var(--sfu-helper-branding-bg-image, none), url("data:image/png;base64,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") !important;
  background-size: var(--sfu-helper-branding-bg-size, contain), contain !important;
  background-position: var(--sfu-helper-branding-bg-position, top left), top left !important;
  background-repeat: var(--sfu-helper-branding-bg-repeat, no-repeat), no-repeat !important;
  background-color: transparent !important;
  filter: none !important;
  mix-blend-mode: normal !important;
  opacity: 1 !important;
  visibility: visible !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .site-title,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .site-title a,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .actionable-header,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .actionable-header label,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] #sysmenu {
  color: #f2efe9 !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .header-divider {
  background-color: #2f3030 !important;
  color: #d7d0c7 !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] #page-content,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .main,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] section.main,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .parsys.main_content,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .inherited-parsys,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .subnav-wrapper,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .mobile-sub-nav {
  background-color: #232525 !important;
  color: #e8e2d9 !important;
  box-shadow: none !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] h1,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] h2,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] h3,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] h4,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] h5,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] h6,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] p,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] li,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] dd,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] dt,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] label,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] legend,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] th {
  color: #e8e2d9 !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] #page-content a,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] #sysmenu a,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .subnav-wrapper a,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .collapsible-heading a {
  color: #ff7a8a !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a:hover,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] #page-content a:hover,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .collapsible-heading a:hover {
  color: #ff9aaa !important;
  opacity: 1 !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .subnav-wrapper h2 {
  color: #ff8796 !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .subnav-wrapper li.newsec,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] hr,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] table,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] th,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td {
  border-color: #4a4f55 !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .collapsible-heading,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .semester.collapsible-heading {
  background-color: #1d1f22 !important;
  border: 1px solid #41464d !important;
  border-radius: 4px !important;
  padding: 0.2em 0.45em !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .collapsible-content {
  background-color: transparent !important;
  color: #e8e2d9 !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] input,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] select,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] textarea,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] button {
  background-color: #303234 !important;
  color: #f2efe9 !important;
  border-color: #66615a !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] input::placeholder,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] textarea::placeholder {
  color: #b8b1a5 !important;
  opacity: 1 !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] input[type="submit"],
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] input[type="button"],
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] button[type="submit"],
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .submit {
  background-color: #7f1324 !important;
  color: #ffffff !important;
  border-color: #c35b69 !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] table,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] thead,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] tbody,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] tr {
  background-color: #232525 !important;
  color: #e8e2d9 !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] tr:nth-child(even),
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .odd,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .even {
  background-color: #292c2f !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] pre,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] code,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .highlight {
  background-color: #181a1d !important;
  color: #f0e9df !important;
  border-color: #3f454d !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] footer {
  background-color: #2f3030 !important;
  color: #cfc7bd !important;
}

`;

  const DEFAULT_SETTINGS = {
    helperEnabled: true,
    rmpCourSysEnabled: true,
    rmpCalendarEnabled: true,
    rmpOutlinesEnabled: true,
    rmpGoSfuEnabled: true,
    rmpMyScheduleEnabled: true,
    sfuDarkModeEnabled: false
  };

  let currentSettings = { ...DEFAULT_SETTINGS };
  let lastShouldEnable = false;
  let lastAppliedSignature = "";
  let applying = false;

  function normalizeBoolean(value, fallback) {
    if (typeof value === "boolean") return value;
    if (typeof value === "string") {
      const normalized = value.trim().toLowerCase();
      if (["true", "on", "1", "yes"].includes(normalized)) return true;
      if (["false", "off", "0", "no"].includes(normalized)) return false;
    }
    return fallback;
  }

  function normalizeSettings(value = {}) {
    const merged = { ...DEFAULT_SETTINGS, ...(value || {}) };
    return {
      ...merged,
      helperEnabled: normalizeBoolean(merged.helperEnabled, DEFAULT_SETTINGS.helperEnabled),
      rmpCourSysEnabled: normalizeBoolean(merged.rmpCourSysEnabled, DEFAULT_SETTINGS.rmpCourSysEnabled),
      rmpCalendarEnabled: normalizeBoolean(merged.rmpCalendarEnabled, DEFAULT_SETTINGS.rmpCalendarEnabled),
      rmpOutlinesEnabled: normalizeBoolean(merged.rmpOutlinesEnabled, DEFAULT_SETTINGS.rmpOutlinesEnabled),
      rmpGoSfuEnabled: normalizeBoolean(merged.rmpGoSfuEnabled, DEFAULT_SETTINGS.rmpGoSfuEnabled),
      rmpMyScheduleEnabled: normalizeBoolean(merged.rmpMyScheduleEnabled, DEFAULT_SETTINGS.rmpMyScheduleEnabled),
      sfuDarkModeEnabled: normalizeBoolean(merged.sfuDarkModeEnabled, DEFAULT_SETTINGS.sfuDarkModeEnabled)
    };
  }

  function isSfuDomain() {
    const host = String(location.hostname || "").toLowerCase();
    return host === "sfu.ca" || host.endsWith(".sfu.ca");
  }

  function getSfuHelperSiteKey() {
    const host = String(location.hostname || "").toLowerCase();
    const path = String(location.pathname || "").toLowerCase();

    if (host === "coursys.sfu.ca") return "coursys";
    if (host === "myschedule.erp.sfu.ca") return "myschedule";
    if (host === "sims.erp.sfu.ca" || host === "go.sfu.ca") return "gosfu";
    if (host === "www.sfu.ca" && path.startsWith("/students/calendar/")) return "calendar";
    if (host === "www.sfu.ca" && path.startsWith("/outlines.html")) return "outlines";
    return isSfuDomain() ? "sfu" : "";
  }

  function isGoSfuLoginPage() {
    const host = String(location.hostname || "").toLowerCase();
    const path = String(location.pathname || "/").toLowerCase();
    return host === "sims.erp.sfu.ca" && (path === "/" || path === "");
  }

  function isGoSfuPeopleSoftPage() {
    return getSfuHelperSiteKey() === "gosfu";
  }

  function getCurrentSiteControl() {
    const host = String(location.hostname || "").toLowerCase();
    const path = String(location.pathname || "").toLowerCase();

    if (host === "coursys.sfu.ca") return "rmpCourSysEnabled";
    if (host === "myschedule.erp.sfu.ca") return "rmpMyScheduleEnabled";
    if (host === "sims.erp.sfu.ca" || host === "go.sfu.ca") return "rmpGoSfuEnabled";
    if (host === "www.sfu.ca" && path.startsWith("/students/calendar/")) return "rmpCalendarEnabled";
    if (host === "www.sfu.ca" && path.startsWith("/outlines.html")) return "rmpOutlinesEnabled";
    return null;
  }

  function isSfuDarkModeAllowed(settings) {
    if (!isSfuDomain()) return false;
    const siteControl = getCurrentSiteControl();

    // Known supported pages keep their existing per-page safety toggles.
    // Other SFU subdomains/pages (for example cas.sfu.ca) are controlled
    // only by the global Helper + SFU dark mode switches.
    if (!siteControl) return true;
    return settings[siteControl] !== false;
  }

  function shouldEnableDarkReader(settings) {
    return Boolean(settings.helperEnabled && settings.sfuDarkModeEnabled && isSfuDarkModeAllowed(settings));
  }

  function isHelperNode(node) {
    return Boolean(node && node.nodeType === Node.ELEMENT_NODE && node.matches?.(HELPER_UI_SELECTOR));
  }

  function markHelperUi(root = document) {
    try {
      if (isHelperNode(root)) root.dataset.sfuHelperUi = "true";
      const scope = root.querySelectorAll ? root : document;
      scope.querySelectorAll?.(HELPER_UI_SELECTOR).forEach((element) => {
        element.dataset.sfuHelperUi = "true";
      });
    } catch {
      // Never let a cosmetic marker break supported pages.
    }
  }

  function startHelperUiMarker() {
    markHelperUi(document);
    try {
      const pendingRoots = new Set();
      let scheduled = false;
      const flush = () => {
        scheduled = false;
        const roots = Array.from(pendingRoots);
        pendingRoots.clear();
        roots.forEach((root) => markHelperUi(root));
      };
      const observer = new MutationObserver((mutations) => {
        for (const mutation of mutations) {
          for (const node of mutation.addedNodes || []) {
            if (node && node.nodeType === Node.ELEMENT_NODE) pendingRoots.add(node);
          }
        }
        if (pendingRoots.size && !scheduled) {
          scheduled = true;
          requestAnimationFrame(flush);
        }
      });
      observer.observe(document.documentElement || document, { childList: true, subtree: true });
    } catch {
      // MutationObserver can fail in transient about:blank frames.
    }
  }

  function isSfuWwwClfPage() {
    return location.hostname === "www.sfu.ca" && (
      location.pathname.toLowerCase().startsWith("/students/calendar/") ||
      location.pathname.toLowerCase().startsWith("/outlines.html")
    );
  }

  function makeSfuTextureUrlValue() {
    return `url("${SFU_RED_TEXTURE_URL}")`;
  }

  function isLikelySfuRedTexture(backgroundImage, backgroundColor) {
    const image = String(backgroundImage || "").trim();
    const color = String(backgroundColor || "").trim().toLowerCase();
    return (
      (image && image !== "none" && (
        image.includes("textured-red-01-small.png") ||
        image.includes("data:image") ||
        image.includes("--sf-img")
      )) ||
      color === "rgb(166, 25, 46)" ||
      color === "#a6192e"
    );
  }

  function captureNativeSiteBackground() {
    try {
      const root = document.documentElement;
      const body = document.body;
      if (!root || !body) return;

      // Capture the real SFU red texture before Dark Reader rewrites colors.
      // Keep the first captured value so toggling dark mode off/on cannot
      // accidentally replace it with Dark Reader's generated gray/dark value.
      if (root.style.getPropertyValue("--sfu-helper-site-bg-image")) return;

      if (isGoSfuPeopleSoftPage()) {
        // Only the root goSFU sign-in page uses the SFU/PeopleSoft red texture.
        // Do not apply this background override to /psp, /cs, Course Cart, or
        // other PeopleSoft directories, and do not special-case the header.
        if (!isGoSfuLoginPage()) return;

        const candidates = [
          body,
          document.documentElement,
          document.querySelector("#container")
        ].filter(Boolean);

        let source = body;
        for (const candidate of candidates) {
          const style = getComputedStyle(candidate);
          if (style.backgroundImage && style.backgroundImage !== "none") {
            source = candidate;
            break;
          }
        }

        const computed = getComputedStyle(source);
        const backgroundImage = computed.backgroundImage;
        const backgroundColor = computed.backgroundColor;
        root.style.setProperty("--sfu-helper-site-bg-color", backgroundColor && backgroundColor !== "rgba(0, 0, 0, 0)" ? backgroundColor : "#a6192e");
        root.style.setProperty("--sfu-helper-site-bg-image", backgroundImage && backgroundImage !== "none" ? backgroundImage : `url("${GOSFU_LOGIN_TEXTURE_URL}")`);
        root.style.setProperty("--sfu-helper-site-bg-size", computed.backgroundSize || "auto");
        root.style.setProperty("--sfu-helper-site-bg-position", computed.backgroundPosition || "top left");
        root.style.setProperty("--sfu-helper-site-bg-repeat", computed.backgroundRepeat || "repeat");
        root.style.setProperty("--sfu-helper-site-bg-attachment", computed.backgroundAttachment || "scroll");
        return;
      }

      const computed = getComputedStyle(body);
      const backgroundImage = computed.backgroundImage;
      const backgroundColor = computed.backgroundColor;

      if (!isLikelySfuRedTexture(backgroundImage, backgroundColor) && !isSfuWwwClfPage()) return;

      const capturedImage = backgroundImage && backgroundImage !== "none"
        ? backgroundImage
        : makeSfuTextureUrlValue();
      const capturedColor = backgroundColor && backgroundColor !== "rgba(0, 0, 0, 0)"
        ? backgroundColor
        : "#a6192e";

      root.style.setProperty("--sfu-helper-site-bg-color", capturedColor);
      root.style.setProperty("--sfu-helper-site-bg-image", capturedImage);
      root.style.setProperty("--sfu-helper-site-bg-size", computed.backgroundSize || "auto");
      root.style.setProperty("--sfu-helper-site-bg-position", computed.backgroundPosition || "top left");
      root.style.setProperty("--sfu-helper-site-bg-repeat", computed.backgroundRepeat || "repeat");
      root.style.setProperty("--sfu-helper-site-bg-attachment", computed.backgroundAttachment || "scroll");
    } catch {
      // Cosmetic texture protection should never break supported SFU pages.
    }
  }


  function captureNativeHeaderBackground() {
    try {
      const root = document.documentElement;
      if (!root || root.style.getPropertyValue("--sfu-helper-native-header-bg-color")) return;

      const header = document.querySelector("body > #container > #page > header, #container > #page > header, #page > header, header:has(> .heading .brand-title), body > #container > .header, #container > .header");
      if (!header) return;

      const computed = getComputedStyle(header);
      const backgroundColor = computed.backgroundColor;
      const backgroundImage = computed.backgroundImage;
      root.style.setProperty("--sfu-helper-native-header-bg-color", backgroundColor && backgroundColor !== "rgba(0, 0, 0, 0)" ? backgroundColor : "#eeeeee");
      root.style.setProperty("--sfu-helper-native-header-bg-image", "none");
      root.style.setProperty("--sfu-helper-native-header-bg-size", computed.backgroundSize || "auto");
      root.style.setProperty("--sfu-helper-native-header-bg-position", computed.backgroundPosition || "top left");
      root.style.setProperty("--sfu-helper-native-header-bg-repeat", computed.backgroundRepeat || "repeat");
      root.style.setProperty("--sfu-helper-native-header-bg-attachment", computed.backgroundAttachment || "scroll");
      root.style.setProperty("--sfu-helper-native-header-border-top-color", computed.borderTopColor || "#003087");

      const siteTitle = header.querySelector(".site-title, .site-title a");
      if (siteTitle) {
        const titleColor = getComputedStyle(siteTitle).color;
        root.style.setProperty("--sfu-helper-native-site-title-color", titleColor || "#3d3935");
      }
    } catch {
      // Cosmetic header/logo protection should never break supported SFU pages.
    }
  }

  function captureNativeBrandingBackground() {
    try {
      const branding = document.querySelector("#page > header .branding, header > .heading .brand-title .branding, #container > .header .branding");
      if (!branding) return;
      const computed = getComputedStyle(branding);
      const backgroundImage = computed.backgroundImage;
      const isCourSys = location.hostname === "coursys.sfu.ca";
      if (backgroundImage && backgroundImage !== "none") {
        document.documentElement.style.setProperty("--sfu-helper-branding-bg-image", backgroundImage);
        document.documentElement.style.setProperty("--sfu-helper-branding-bg-size", computed.backgroundSize || "contain");
        document.documentElement.style.setProperty("--sfu-helper-branding-bg-position", computed.backgroundPosition || "top left");
        document.documentElement.style.setProperty("--sfu-helper-branding-bg-repeat", computed.backgroundRepeat || "no-repeat");
      } else if (isCourSys) {
        // CourSys renders the SFU wordmark as a CSS background image. If Dark Reader
        // or a previous injected style has already nulled that background before we
        // capture it, keep a bundled copy so the logo cannot disappear.
        document.documentElement.style.setProperty("--sfu-helper-branding-bg-image", `url("${SFU_BRANDING_WORDMARK_FALLBACK_URL}")`);
        document.documentElement.style.setProperty("--sfu-helper-branding-bg-size", "contain");
        document.documentElement.style.setProperty("--sfu-helper-branding-bg-position", "top left");
        document.documentElement.style.setProperty("--sfu-helper-branding-bg-repeat", "no-repeat");
      }
    } catch {
      // Cosmetic logo protection should never break supported SFU pages.
    }
  }

  function configureDarkReaderFetch() {
    if (!window.DarkReader || typeof window.DarkReader.setFetchMethod !== "function") return;
    try {
      window.DarkReader.setFetchMethod(async (url) => {
        try {
          const parsed = new URL(String(url), location.href);
          const sameOrigin = parsed.origin === location.origin;
          return await window.fetch(parsed.href, {
            cache: "force-cache",
            credentials: sameOrigin ? "include" : "omit",
            referrer: sameOrigin ? location.href : undefined
          });
        } catch {
          // A blocked stylesheet/image should not create extension errors. Dark
          // Reader can continue with an empty response for that optional asset.
          return new Response("", {
            status: 200,
            statusText: "OK",
            headers: { "Content-Type": "text/plain" }
          });
        }
      });
    } catch {
      // Dark Reader without a fetch hook still works for most same-origin CSS.
    }
  }

  function setNativeHeaderDarkFix(enabled) {
    try {
      let style = document.getElementById(NATIVE_HEADER_STYLE_ID);
      if (!enabled) {
        style?.remove();
        return;
      }
      if (!style) {
        style = document.createElement("style");
        style.id = NATIVE_HEADER_STYLE_ID;
        style.textContent = NATIVE_HEADER_DARK_CSS;
        (document.head || document.documentElement).appendChild(style);
      }
    } catch {
      // Cosmetic header fix should never break supported SFU pages.
    }
  }

  function clearAntiFlash() {
    try {
      const root = document.documentElement;
      if (!root) return;
      delete root.dataset.sfuHelperAntiflash;
      delete root.dataset.sfuHelperAntiflashSite;
      const inline = document.getElementById("sfu-helper-antiflash-inline");
      if (inline) inline.remove();
      root.style.removeProperty("color-scheme");
      root.style.removeProperty("background-color");
    } catch {
      // Anti-flash cleanup should never break supported pages.
    }
  }

  function setPageFlag(enabled) {
    try {
      document.documentElement.dataset.sfuHelperDarkReader = enabled ? "on" : "off";
      const siteKey = getSfuHelperSiteKey();
      if (siteKey) document.documentElement.dataset.sfuHelperSite = siteKey;
      else delete document.documentElement.dataset.sfuHelperSite;
      if (enabled && isGoSfuLoginPage()) document.documentElement.dataset.sfuHelperGosfuLogin = "true";
      else delete document.documentElement.dataset.sfuHelperGosfuLogin;
      clearAntiFlash();
    } catch {
      // Some transient frames can reject DOM writes while navigating.
    }
    setNativeHeaderDarkFix(enabled && (!isGoSfuPeopleSoftPage() || isGoSfuLoginPage()));
  }

  function disableDarkReader() {
    if (!window.DarkReader) return;
    try {
      if (typeof window.DarkReader.auto === "function") window.DarkReader.auto(false);
      if (typeof window.DarkReader.disable === "function" && (!window.DarkReader.isEnabled || window.DarkReader.isEnabled())) {
        window.DarkReader.disable();
      }
    } catch {
      // Dark mode should never break the SFU page.
    }
  }

  function enableDarkReader() {
    if (!window.DarkReader || typeof window.DarkReader.enable !== "function") return;
    try {
      markHelperUi(document);
      captureNativeSiteBackground();
      if (!isGoSfuPeopleSoftPage()) {
        captureNativeHeaderBackground();
        captureNativeBrandingBackground();
      }
      configureDarkReaderFetch();
      window.DarkReader.enable(DARK_READER_OPTIONS, DARK_READER_FIXES);
    } catch {
      // Dark mode should never break the SFU page.
    }
  }

  function getDarkReaderApplySignature(settings, enabled) {
    return [
      enabled ? "on" : "off",
      settings.helperEnabled ? "1" : "0",
      settings.sfuDarkModeEnabled ? "1" : "0",
      getCurrentSiteControl() || "",
      getSfuHelperSiteKey() || "",
      isGoSfuLoginPage() ? "login" : "page"
    ].join("|");
  }

  function applyDarkReader(settings = currentSettings) {
    if (applying) return;
    applying = true;
    try {
      const nextShouldEnable = shouldEnableDarkReader(settings);
      const signature = getDarkReaderApplySignature(settings, nextShouldEnable);
      if (signature === lastAppliedSignature) {
        setPageFlag(nextShouldEnable);
        return;
      }
      lastAppliedSignature = signature;
      lastShouldEnable = nextShouldEnable;
      if (nextShouldEnable) enableDarkReader();
      else disableDarkReader();
      setPageFlag(nextShouldEnable);
    } finally {
      applying = false;
    }
  }

  async function readSettings() {
    try {
      if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
        const stored = await chrome.storage.local.get(SETTINGS_KEY);
        if (stored && stored[SETTINGS_KEY]) {
          const normalized = normalizeSettings(stored[SETTINGS_KEY]);
          try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(normalized)); } catch {}
          return normalized;
        }
      }
    } catch {
      // Fall back to localStorage below.
    }

    try {
      return normalizeSettings(JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}"));
    } catch {
      return normalizeSettings({});
    }
  }

  async function initDarkReaderController() {
    currentSettings = await readSettings();
    captureNativeSiteBackground();
    if (!isGoSfuPeopleSoftPage()) captureNativeHeaderBackground();
    applyDarkReader(currentSettings);
  }

  if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "local") return;
      const change = changes[SETTINGS_KEY];
      if (!change || !change.newValue) return;
      currentSettings = normalizeSettings(change.newValue);
      try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(currentSettings)); } catch {}
      applyDarkReader(currentSettings);
    });
  }

  if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((message) => {
      if (!message || typeof message !== "object") return false;
      if (message.type === "SFU_RMP_SETTINGS_UPDATED" && message.settings) {
        currentSettings = normalizeSettings(message.settings);
        try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(currentSettings)); } catch {}
        applyDarkReader(currentSettings);
      }
      return false;
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      startHelperUiMarker();
      initDarkReaderController();
    }, { once: true });
  } else {
    startHelperUiMarker();
    initDarkReaderController();
  }

  window.addEventListener("pageshow", () => {
    if (lastShouldEnable !== shouldEnableDarkReader(currentSettings)) applyDarkReader(currentSettings);
  });
})();
