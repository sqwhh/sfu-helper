"use strict";

(() => {
  if (!sfuDarkAppearance) return;
  const { site, isGoSfuLogin, settingsKey, shouldEnable, cacheSettings, readSettings, initialSettings, finishAntiFlash } = sfuDarkAppearance;

  // Crowdmark exports the computed styles of the original paper and feedback.
  // Its dark stylesheet only colors the surrounding interface.
  const usesDarkReader = site !== "crowdmark";
  const isClfSite = ["calendar", "outlines", "coursys"].includes(site);
  const DARK_READER_OPTIONS = {
    brightness: 100,
    contrast: 90,
    sepia: 10
  };

  const SFU_RED_TEXTURE_URL = "https://www.sfu.ca/etc/designs/clf/clientlibs/clf/source/assets/textured-red-01-small.png";
  const GOSFU_LOGIN_TEXTURE_URL = "https://sims.erp.sfu.ca/sfu_images/textured-red-01.png";
  const SFU_BRANDING_WORDMARK_FALLBACK_URL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAASwAAAAuCAMAAAClHNT4AAAABGdBTUEAALGPC/xhBQAAAJNQTFRFPDg1PDg1PDg1PDg1PDg1PDg1PDg1phkuPDg1phkuPDg1phkuPDg1phkuphkuPDg1phkuphkuPDg1phkuphkuphkuphkuphkuPDg1PDg1phkuPDg1phkuphkuAAAAPDg1zX6JwmFv2Jqkt0RV3qmx7tTYsTZI47e++fHyx2989OLlrCc704yXvFNi6cbL////phkuluSOKgAAAB90Uk5T71Cvn3CPz98wcGBQ36/PEDCfIBBgjyDvv4C/QIBAAGODmckAAAWXSURBVGje7ZkJd6M4DIBzkoRwhhtst5NeufH//3UryYZAknaS2d3X2Vn7vVIsS7L1IQuXDuS/2MQf1gYGloFlYBlYBpaBZWAZWAaWgWVgGVgGloFlYBlYBpaBZWAZWAaWgWVgGVj/LVj7I7Qr6Xt7+QIW5wFcI855JETKOcoCkoloyagbkTQgDdXgnvOUrLkWpeomUhLeKHQ0muFUyZoJU9IJ1BJoktY4VYsjs0BPS1KuPZCv4CFY7x81tRPx2tRNO2EXfh9azQ/V6aw+CeMM1pG60sVVl3IJS8tmMQzFs5gzDwdDGWI3TBurOCuZy8BauixjypGkUY8t0D2TJUtKErtJFrfTpYksuSAbJj3gUkIX+jAhLCFM4xKWATosZLSahTtDSt6CvMYZGYboPUOzjAv0/gCsF8Cz2yEdyqJTH9ZbF9ahro99WHIhlrgcLikBYBlCLDIMM6UYQw/FGaiJpJMiJVOpJBmYKEmWkL9ALIQaEEzfJL0Jl6isLFyYl5TKECeUMKGXamOcfAmGiCcFr6RH/GNSUONLweKHtuGp3gCB/Xb3prv16XA4fJxOH7r74wtYpVSJoWGFmCAerYmeJawnoGAgENaHxWONIiO9JJxRZmULoRmpLdRqNLB4CyuGhNWw6Op6InC1jX6CkOU4NMuWZMxK0Xin5mZB+VDNeqnrZ124GliHHsr6+AWsyMXd0MIqRZYsQ8xxnTFcBxdK3oOltqGQZaLicL0ZYY1K3LIwMCtnpC/LUEd6BUvEknVhwYNJ4q4xl6x0cXWp9noJK8rI3f2wnrs0HoaFS1x0YSVZmcaSMguXGVMpKkXkZe7NbchIIYIoZhQP2OmUS1MVl65m19sQK1rYgQUPymtYkDGXUabxLMjuEpYW3A/r0IfzICwIkNarYXlQH0pMf3xqC0ohHVfkyT4sveqIGGHloN3GsBrrcEKtkYWdCbG0RY1TSNhzzUIPYcvCVdswxnxNwaNHFfTvwvoBpXz7y7A8N56ptyG+lvDV4i65K7FYBzO2dHEXpCFV2ewMK5YeV69ALw4g/CWkI1i5GMYii2iAhVJrLHUd06Zh4lGWyCTV1OG1RtsvkI1XhhUQ3oZJGuJMkMCzCN+GtLAUnSpnHmG7H9Z+054a+rDe9/dsw+B8erpqAU/vORMGP/WX9o9an87Ib8gidZ6L/plD6bZzyOodHV7uqln/sxP8Cx2y6o/9BSxpYN1MrjeEs2n23Ssds3Ymsz5pR8T1ekXHwLrdXvXGM7DuabtfgVVV1UoIH37m2F1VJMU+tLmS+SCYawW/8rXlHEx9kpKC6pFL1F6tzvZqpPFZzX8HWKfPYD13s++9D8spCuBTOb7IoWc7YwulE7pO89EIfpHCYEUKlTN1VNDCLpwCbnOtkBeFHnD8oSWmNsi1/ZhsqoJG80JN8T2wjnt9s6nfrv5ylnJd17v9+c/IzcX3rFwlw2BKd/lKFPjgrRwDH/hi3MLKSaEYismwZ9vAKlqX0+H0aYUOLF9Yyr6jAfqj6ttgnXbHJmu2N07w71DKdjSwf4bj6/oC1iCnhCmsimCJPMcNN7IxsidBgypxRhN1P83tPqw8dyg381yLh1OnsB2yV4Ct3Fp1YRXfBmuPMNaH9U6/DPsfsM5n1hOdv972tzOrmDsEyxfTCvffFIMd6GAJlu84OkuKn2SW7+RzB1PSauwnY/F7ZNax/TK6VoL6ApY87tpj6np/+VnZogIPgRQY13RkQ/USg6rKIaDRdOK0sMTwCQuVNbTmN2GN2wIvrIkYYPqNx4091SylkVeUdd9V4H/Qh77n5mP74bg9Xmm8QmYdtvvrb/AFFXh8CdqqakNYKxvfkpAikwnGX2nRROXgOS1sfSGFoi3wYrgSNt77dmOP3rSGXUxW5r875l9hBtYfB+svXZtUfudSUXoAAAAASUVORK5CYII=";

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

  const outsideHelper = ":not(:where(#sfu-course-hover-card *, #sfu-rmp-menu *, #sfu-course-history-import-widget *))";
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
      "#container > .header .branding",
      "body.login .sfu-logo",
      ".demoHeader .demoLogo",
      ".ic-app-header__logomark",
      ".ic-app-footer__logo-link",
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

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] h1${outsideHelper},
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] h2${outsideHelper},
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] h3${outsideHelper},
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] h4${outsideHelper},
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] h5${outsideHelper},
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] h6${outsideHelper},
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] p${outsideHelper},
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] li${outsideHelper},
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] dd,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] dt,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] label${outsideHelper},
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] legend,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td${outsideHelper},
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] th${outsideHelper} {
  color: #e8e2d9 !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a${outsideHelper},
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] #page-content a,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] #sysmenu a,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .subnav-wrapper a,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .collapsible-heading a {
  color: #ff7a8a !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a${outsideHelper}:hover,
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
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] th${outsideHelper},
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td${outsideHelper} {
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

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] input${outsideHelper},
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] select${outsideHelper},
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] textarea${outsideHelper},
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] button${outsideHelper} {
  background-color: #303234 !important;
  color: #f2efe9 !important;
  border-color: #66615a !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] input${outsideHelper}::placeholder,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] textarea${outsideHelper}::placeholder {
  color: #b8b1a5 !important;
  opacity: 1 !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] input${outsideHelper}[type="submit"],
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] input${outsideHelper}[type="button"],
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] button${outsideHelper}[type="submit"],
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
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td${outsideHelper} a.sfu-rmp-button-small,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] th${outsideHelper} a.sfu-rmp-button-small,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a.sfu-rmp-rating-badge:not(.missing),
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td${outsideHelper} a.sfu-rmp-rating-badge:not(.missing),
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] th${outsideHelper} a.sfu-rmp-rating-badge:not(.missing) {
  background: #111111 !important;
  color: #ffffff !important;
  border-color: transparent !important;
  filter: none !important;
  mix-blend-mode: normal !important;
  color-scheme: light !important;
  forced-color-adjust: none !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a.sfu-rmp-rating-badge.loading,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td${outsideHelper} a.sfu-rmp-rating-badge.loading,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] th${outsideHelper} a.sfu-rmp-rating-badge.loading,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a.sfu-cd-pill.loading,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td${outsideHelper} a.sfu-cd-pill.loading,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] th${outsideHelper} a.sfu-cd-pill.loading {
  background: #777777 !important;
  color: #ffffff !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a.sfu-rmp-rating-badge.missing,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td${outsideHelper} a.sfu-rmp-rating-badge.missing,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] th${outsideHelper} a.sfu-rmp-rating-badge.missing,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a.sfu-cd-pill.missing,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td${outsideHelper} a.sfu-cd-pill.missing,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] th${outsideHelper} a.sfu-cd-pill.missing {
  background: #eeeeee !important;
  color: #333333 !important;
  border-color: #cccccc !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a.sfu-cd-pill:not(.missing):not(.loading),
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td${outsideHelper} a.sfu-cd-pill:not(.missing):not(.loading),
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] th${outsideHelper} a.sfu-cd-pill:not(.missing):not(.loading) {
  background: #3b6ea8 !important;
  color: #ffffff !important;
  border-color: transparent !important;
  filter: none !important;
  mix-blend-mode: normal !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a.sfu-rmp-score-pill.green,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td${outsideHelper} a.sfu-rmp-score-pill.green { background: #2f9e44 !important; color: #ffffff !important; }
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a.sfu-rmp-score-pill.yellow,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td${outsideHelper} a.sfu-rmp-score-pill.yellow { background: #c9a227 !important; color: #ffffff !important; }
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a.sfu-rmp-score-pill.orange,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td${outsideHelper} a.sfu-rmp-score-pill.orange { background: #dd7f24 !important; color: #ffffff !important; }
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a.sfu-rmp-score-pill.soft-red,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td${outsideHelper} a.sfu-rmp-score-pill.soft-red { background: #cf5f5f !important; color: #ffffff !important; }
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a.sfu-rmp-score-pill.red,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td${outsideHelper} a.sfu-rmp-score-pill.red { background: #b4232a !important; color: #ffffff !important; }
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a.sfu-rmp-score-pill.unknown,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td${outsideHelper} a.sfu-rmp-score-pill.unknown { background: #8a8a8a !important; color: #ffffff !important; }

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] button.sfu-course-r-pill,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td${outsideHelper} button.sfu-course-r-pill,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] th${outsideHelper} button.sfu-course-r-pill {
  background: #b5121b !important;
  color: #ffffff !important;
  border-color: transparent !important;
  filter: none !important;
  mix-blend-mode: normal !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a.sfu-rmp-course-warning-pill,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td${outsideHelper} a.sfu-rmp-course-warning-pill,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] th${outsideHelper} a.sfu-rmp-course-warning-pill {
  background: #f59e0b !important;
  color: #ffffff !important;
  border-color: #b45309 !important;
  filter: none !important;
  mix-blend-mode: normal !important;
}

html[data-sfu-helper-dark-reader="on"] .sfu-coursys-subject-search,
html[data-sfu-helper-dark-reader="on"] .sfu-coursys-subject-search * {
  color-scheme: dark !important;
}
html[data-sfu-helper-dark-reader="on"] .sfu-coursys-subject-field {
  background: #313332 !important;
  color: #f2efe9 !important;
  border-color: #716a5d !important;
  box-shadow: 0 0 5px -2px #626667 !important;
}

html[data-sfu-helper-dark-reader="on"] .sfu-coursys-subject-field :is(.sfu-coursys-subject-search-input, .sfu-coursys-subject-browse) {
  background: transparent !important;
  border: 0 !important;
  color: inherit !important;
  box-shadow: none !important;
}

html[data-sfu-helper-dark-reader="on"] .sfu-coursys-subject-field .sfu-coursys-subject-browse:is(:hover, [aria-expanded="true"]) {
  background: #55504a !important;
}

html[data-sfu-helper-dark-reader="on"] .sfu-coursys-subject-search-input::placeholder {
  color: #b8b1a5 !important;
  opacity: 1 !important;
}

/* These CourSys controls use their own palette because the Helper's
   stylesheet also serves independently themed cards. */
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"]
  :is(.sfu-coursys-subject-shortcut, .sfu-rmp-score-sort-scope) {
  background: #303234 !important;
  border-color: #66615a !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"]
  :is(.sfu-coursys-subject-shortcut-select, .sfu-coursys-subject-pin, .sfu-rmp-score-sort-scope button) {
  background: transparent !important;
  color: #e8e2d9 !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"]
  :is(.sfu-coursys-subject-shortcut-select, .sfu-coursys-subject-pin, .sfu-rmp-score-sort-scope button):is(:hover, :focus-visible) {
  background: #494a4b !important;
  color: #fff !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"]
  :is(.sfu-coursys-subject-shortcut-select[aria-pressed="true"], .sfu-rmp-score-sort-scope button[aria-pressed="true"]) {
  background: #4a3540 !important;
  color: #ffdce2 !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"]
  .sfu-coursys-subject-pin[aria-pressed="true"] {
  color: #ffb4c1 !important;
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

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] h1${outsideHelper},
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] h2${outsideHelper},
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] h3${outsideHelper},
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] h4${outsideHelper},
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] h5${outsideHelper},
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] h6${outsideHelper},
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] p${outsideHelper},
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] li${outsideHelper},
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] dd,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] dt,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] label${outsideHelper},
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] legend,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td${outsideHelper},
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] th${outsideHelper} {
  color: #e8e2d9 !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a${outsideHelper},
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] #page-content a,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] #sysmenu a,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .subnav-wrapper a,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] .collapsible-heading a {
  color: #ff7a8a !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] a${outsideHelper}:hover,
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
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] th${outsideHelper},
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] td${outsideHelper} {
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

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] input${outsideHelper},
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] select${outsideHelper},
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] textarea${outsideHelper},
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] button${outsideHelper} {
  background-color: #303234 !important;
  color: #f2efe9 !important;
  border-color: #66615a !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] input${outsideHelper}::placeholder,
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] textarea${outsideHelper}::placeholder {
  color: #b8b1a5 !important;
  opacity: 1 !important;
}

html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] input${outsideHelper}[type="submit"],
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] input${outsideHelper}[type="button"],
html[data-sfu-helper-dark-reader="on"][data-sfu-helper-site="coursys"] button${outsideHelper}[type="submit"],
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
      return () => {
        observer.disconnect();
        pendingRoots.clear();
      };
    } catch {
      // MutationObserver can fail in transient about:blank frames.
    }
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

      if (site === "gosfu") {
        // Apply the texture only to the PeopleSoft sign-in shell.
        if (!isGoSfuLogin) return;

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

      if (!isLikelySfuRedTexture(backgroundImage, backgroundColor) && !["calendar", "outlines"].includes(site)) return;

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
      if (site === "coursys" && computed.backgroundImage === "none") {
        branding.dataset.sfuHelperBrandingFallback = "true";
        document.documentElement.style.setProperty("--sfu-helper-branding-fallback", `url("${SFU_BRANDING_WORDMARK_FALLBACK_URL}")`);
      } else if (["calendar", "outlines"].includes(site) && computed.backgroundImage !== "none") {
        const root = document.documentElement;
        root.style.setProperty("--sfu-helper-branding-bg-image", computed.backgroundImage);
        root.style.setProperty("--sfu-helper-branding-bg-size", computed.backgroundSize || "contain");
        root.style.setProperty("--sfu-helper-branding-bg-position", computed.backgroundPosition || "top left");
        root.style.setProperty("--sfu-helper-branding-bg-repeat", computed.backgroundRepeat || "no-repeat");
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

  let enabled = false;
  let documentReady = false;
  let settingsRevision = 0;
  let currentSettings;
  let darkReaderModule;
  let stopMarking;

  async function applyDarkReader() {
    if (!documentReady) return;
    const root = document.documentElement;
    if (!root) return;

    const nextEnabled = shouldEnable(currentSettings);
    if (nextEnabled && usesDarkReader && !window.DarkReader) {
      const revision = settingsRevision;
      try {
        darkReaderModule ||= import(chrome.runtime.getURL("vendor/darkreader.js"));
        await darkReaderModule;
      } catch {
        darkReaderModule = undefined;
      }
      if (revision !== settingsRevision) return;
    }
    finishAntiFlash();
    if (!usesDarkReader) {
      enabled = nextEnabled;
    } else if (nextEnabled !== enabled) {
      try {
        if (nextEnabled) {
          // Capture the original styles after removing the temporary first-paint
          // rules and before Dark Reader modifies the page.
          stopMarking ??= startHelperUiMarker();
          if (isClfSite || isGoSfuLogin) captureNativeSiteBackground();
          if (isClfSite) {
            captureNativeHeaderBackground();
            captureNativeBrandingBackground();
          }
          configureDarkReaderFetch();
          window.DarkReader?.enable(DARK_READER_OPTIONS, DARK_READER_FIXES);
        } else {
          window.DarkReader?.disable();
          stopMarking?.();
          stopMarking = undefined;
        }
        enabled = window.DarkReader?.isEnabled() === true;
      } catch {
        // Dark mode must not interrupt page navigation or settings updates.
      }
    }

    root.dataset.sfuHelperDarkReader = enabled ? "on" : "off";
    root.dataset.sfuHelperSite = site;
    if (enabled && isGoSfuLogin) root.dataset.sfuHelperGosfuLogin = "true";
    else delete root.dataset.sfuHelperGosfuLogin;
    setNativeHeaderDarkFix(enabled && (isClfSite || isGoSfuLogin));
  }

  function updateSettings(settings) {
    settingsRevision++;
    currentSettings = settings;
    cacheSettings(settings);
    applyDarkReader();
  }

  if (typeof chrome !== "undefined") {
    chrome.storage?.onChanged?.addListener((changes, areaName) => {
      if (areaName === "local" && changes[settingsKey]) {
        updateSettings(changes[settingsKey].newValue);
      }
    });

    chrome.runtime?.onMessage?.addListener((message, sender) => {
      const own = chrome.runtime.getURL("");
      if (sender.id !== chrome.runtime.id || !["popup.html", "settings.html"].some(page => sender.url?.split(/[?#]/, 1)[0] === own + page)) return false;
      if (message?.type === "SFU_RMP_SETTINGS_UPDATED" && message.settings) {
        updateSettings(message.settings);
      }
      return false;
    });
  }

  async function start() {
    const settings = await initialSettings;
    documentReady = true;
    if (settingsRevision === 0) updateSettings(settings);
    else applyDarkReader();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }

  window.addEventListener("pageshow", async (event) => {
    if (!event.persisted) return;
    const revision = settingsRevision;
    const settings = await readSettings();
    if (revision === settingsRevision) updateSettings(settings);
  });
})();
