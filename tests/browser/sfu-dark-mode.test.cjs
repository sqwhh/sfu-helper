'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const path = require('node:path');
const { chromium } = require('playwright');
const { K } = require('./helpers.cjs');

const extensionPath = path.resolve(process.env.SFU_E2E_EXTENSION_DIR || path.join(__dirname, '../../extension'));
const goSfu = 'https://sims.erp.sfu.ca';
const loginUrl = goSfu + '/psc/csprd/EMPLOYEE/SA/s/WEBLIB_SFU.ISCRIPT1.FieldFormula.IScript_CASSignin';
const homepageUrl = goSfu + '/psc/csprd/EMPLOYEE/SA/c/NUI_FRAMEWORK.PT_LANDINGPAGE.GBL';
const studentCenterUrl = goSfu + '/psc/csprd/EMPLOYEE/SA/c/NUI_FRAMEWORK.PT_AGSTARTPAGE_NUI.GBL';
const classicUrl = goSfu + '/psc/test/classic';
const casUrl = 'https://cas.sfu.ca/cas/login';
const courSysUrl = 'https://coursys.sfu.ca/';
const scheduleUrl = 'https://myschedule.erp.sfu.ca/criteria.jsp';
const canvasUrl = 'https://canvas.sfu.ca/';
const courseDiggersUrls = ['https://www.coursediggers.com/pages/show', 'https://coursediggers.com/pages/show'];
const crowdmarkUrl = 'https://app.crowdmark.com/student/assessments/sample';
const wordmark = 'linear-gradient(to right, #c00, #900)';
const loginShell = `<style>
  body {background: #a6192e repeating-linear-gradient(#a6192e, #8d1828 5px)}
  .header {background: -webkit-gradient(linear, left top, right top, from(white), to(#ddd))}
  .branding {display:block;width:100px;height:45px;background-image:${wordmark}}
</style>
<div id="container"><div class="header"><a class="branding" href="/">SFU</a></div>
<main id="page-content">Welcome to goSFU</main></div>`;
const classicPage = `<body class="PSPAGE"><table class="PSPAGECONTAINER"><tr><td>Sample record</td></tr></table></body>`;
const pages = new Map([
  [scheduleUrl, `<style>
    .demoHeader {background:-webkit-gradient(linear, left top, right top, from(white), to(#ddd))}
    .demoLogo {display:block;width:90px;height:40px;background-image:${wordmark}}
  </style><div class="custom_header"><div class="demoHeader">
  <span class="demoLogo"></span><span class="sfu_vsb_logo">mySchedule</span>
  <button class="main_menu_button">Menu</button></div></div>
  <div class="course_box"><h4 class="course_title">CMPT 379</h4></div>`],
  [canvasUrl, `<style>
    .ic-DashboardCard__header_content {background:#fff}
    .ic-DashboardCard__header_hero {background:#a6192e}
  </style><main id="dashboard"><div class="ic-Dashboard-header"><div class="ic-Dashboard-header__layout">Dashboard</div></div><div class="ic-DashboardCard">
  <div class="ic-DashboardCard__header_hero" style="background-image:${wordmark}">Course banner</div>
  <div class="ic-DashboardCard__header_content"><span class="ic-DashboardCard__header-subtitle">Course title</span></div></div></main>`],
  ...courseDiggersUrls.map(url => [url, `<main class="cp-top-section">
   <div id="js-chart"><svg><rect width="40" height="60" fill="#2f3943"/><text fill="#222222">B+</text></svg></div>
   <div class="bar-back"></div><div class="bar-front" style="background-color:rgb(0,0,0)"></div>
  </main>`]),
  [crowdmarkUrl, `<style>
    body {color:#2f3239;background:#fff}
    .cm-assignment__header, .score-view__page-container, .comment__preview {background:#fff}
    .comment__preview {color:#2f3239}
    .sign-in .panel, .cm-assignment, .select2-selection {background:white}
  </style><div class="main-wrapper">
  <div class="sign-in"><div class="panel"><span class="select2-selection">Institution</span></div></div>
  <div class="cm-assignment"><div class="assigned-submit__submission-review"><h3>Question</h3>
  <div class="submitted-page" style="background:white;color:black"><p>Original</p></div></div></div>
  <div class="student-panel"><span class="badge--success">Graded</span></div>
  <header class="cm-assignment__header"><h1>Sample work</h1></header>
  <div class="score-view__page-container"><a class="comment__preview" href="#comment">Feedback</a></div></div>`],
  [loginUrl, loginShell],
  [goSfu + '/', loginShell],
  [homepageUrl, '<main class="pt_homepage"><div class="nuitile">Homepage</div></main>'],
  [studentCenterUrl, `<main class="ps_ag-targetcontent">
    <iframe id="main_target_win0" sandbox srcdoc='${classicPage}'></iframe>
    <iframe id="empty-frame"></iframe>
    <iframe id="classic-frame" src="${classicUrl}"></iframe>
  </main>`],
  [classicUrl, classicPage],
  [casUrl, `<style>
    .sfu-header > .row {background: -webkit-gradient(linear, left top, right top, from(white), to(#ddd))}
    .sfu-logo {display:block;width:100px;height:45px;background-image:${wordmark}}
    .sfu-login-form {background:#e9eff1}
  </style><body class="login"><header class="sfu-header"><div class="row"><a href="/" class="sfu-logo">SFU</a></div></header>
  <main><form class="card sfu-login-form"><label for="username">Username</label>
  <input placeholder="Computing ID" class="form-control" id="username"></form></main></body>`],
  [courSysUrl, `<style>
    body {background: #a6192e repeating-linear-gradient(#a6192e, #8d1828 5px)}
    .branding {display:block;width:300px;height:46px;background-image:${wordmark}}
    @media(max-width:480px){.branding{width:100px;background-image:linear-gradient(#c00, #900)}}
  </style><div id="container"><div id="page"><header><a class="branding" href="/">SFU</a></header>
  <main id="page-content">CourSys news
  <select id="id_subject" name="subject"><option value="">All</option><option value="CMPT">Computing Science</option></select>
  <table id="courses"><thead><tr><th>Course</th><th>Instructor</th></tr></thead>
  <tbody><tr><td>CMPT 225</td><td>TBA</td></tr></tbody></table>
  </main></div></div>`],
]);

const css = (locator, property) => locator.evaluate((node, name) => getComputedStyle(node).getPropertyValue(name), property);
function waitForTheme(frame, mode, site) {
  return frame.locator(`html[data-sfu-helper-dark-reader="${mode}"][data-sfu-helper-site="${site}"]`).waitFor({state: 'attached'});
}

test('Installed SFU dark mode handles the login flow, PeopleSoft frames and responsive branding', { timeout: 45000 }, async t => {
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
  });
  t.after(() => context.close());
  context.setDefaultTimeout(6000);
  await context.route(/^https?:\/\//, route => {
    const html = pages.get(route.request().url());
    return html ? route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html style="background-color: #fafafa; color-scheme: light">' + html + '</html>',
    }) : route.abort();
  });

  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const setTheme = settings => worker.evaluate(
    ({ key, settings }) => chrome.storage.local.set({ [key]: settings }),
    { key: K + 'settings', settings },
  );
  const page = context.pages()[0];

  await t.test('the canonical and root goSFU login routes use the dark masthead and preserve the wordmark', async () => {
    await setTheme({ sfuDarkModeEnabled: 'on' });
    for (const url of [loginUrl, goSfu + '/']) {
      await page.goto(url);
      await page.locator('html[data-sfu-helper-gosfu-login="true"]').waitFor({ state: 'attached' });
      assert.equal(await css(page.locator('.header'), 'background-image'), 'none');
      assert.notEqual(await css(page.locator('.header .branding'), 'background-image'), 'none');
      assert.notEqual(await page.locator('body').evaluate(node => getComputedStyle(node, '::before').backgroundImage), 'none');
    }
  });

  await t.test('Homepage and Student Center use the PeopleSoft theme in the main document and child frames', async () => {
    await page.goto(homepageUrl);
    await waitForTheme(page, 'on', 'gosfu');
    assert.equal(await page.locator('html').getAttribute('data-sfu-helper-gosfu-login'), null);

    await page.goto(studentCenterUrl);
    await waitForTheme(page, 'on', 'gosfu');
    const studentCenter = page.frameLocator('#main_target_win0');
    const classic = page.frameLocator('#classic-frame');
    const empty = page.frameLocator('#empty-frame');
    for (const frame of [studentCenter, classic, empty]) {
      await waitForTheme(frame, 'on', 'gosfu');
      assert.equal(await css(frame.locator('html'), 'background-color'), 'rgb(35, 37, 37)');
    }
    assert.equal(await css(page.locator('#main_target_win0'), 'background-color'), 'rgb(35, 37, 37)');

    await setTheme({ sfuDarkModeEnabled: true, rmpGoSfuEnabled: false });
    await waitForTheme(page, 'off', 'gosfu');
    await waitForTheme(studentCenter, 'off', 'gosfu');
    await waitForTheme(classic, 'off', 'gosfu');
    assert.equal(await css(classic.locator('html'), 'background-color'), 'rgb(250, 250, 250)');
    assert.equal(await css(classic.locator('html'), 'color-scheme'), 'light');
  });

  await t.test('CAS styles the masthead, form and keyboard focus independently of goSFU', async () => {
    await page.goto(casUrl);
    await waitForTheme(page, 'on', 'cas');
    assert.equal(await css(page.locator('.sfu-header .row'), 'background-image'), 'none');
    assert.notEqual(await css(page.locator('.sfu-logo'), 'background-image'), 'none');
    assert.equal(await css(page.locator('.sfu-login-form'), 'background-color'), 'rgb(35, 37, 37)');
    assert.equal(await css(page.locator('#username'), 'color'), 'rgb(242, 239, 233)');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    assert.equal(await css(page.locator('#username'), 'outline-color'), 'rgb(169, 206, 255)');

    await setTheme({ sfuDarkModeEnabled: false });
    await waitForTheme(page, 'off', 'cas');
    assert.notEqual(await css(page.locator('.sfu-header .row'), 'background-image'), 'none');
    await page.reload();
    await waitForTheme(page, 'off', 'cas');
    assert.equal(await page.locator('html').getAttribute('data-sfu-helper-antiflash'), null);
  });

  await t.test('mySchedule darkens the legacy header and restores it with its site switch', async () => {
    await setTheme({ sfuDarkModeEnabled: true });
    await page.goto(scheduleUrl);
    await waitForTheme(page, 'on', 'myschedule');
    assert.equal(await css(page.locator('.demoHeader'), 'background-image'), 'none');
    assert.equal(await css(page.locator('.demoHeader'), 'background-color'), 'rgb(35, 37, 37)');
    assert.notEqual(await css(page.locator('.demoLogo'), 'background-image'), 'none');
    assert.equal(await css(page.locator('.main_menu_button'), 'color'), 'rgb(232, 226, 217)');

    await setTheme({ sfuDarkModeEnabled: true, rmpMyScheduleEnabled: false });
    await waitForTheme(page, 'off', 'myschedule');
    assert.notEqual(await css(page.locator('.demoHeader'), 'background-image'), 'none');
  });

  await t.test('Helper surfaces follow their own theme while the page switches', async () => {
    await page.emulateMedia({ colorScheme: 'light' });
    await setTheme({ theme: 'auto', sfuDarkModeEnabled: false });
    await page.goto(scheduleUrl);
    await page.locator('.sfu-course-r-pill').first().click();
    // Playwright emulates media per page. Load the side panel document in
    // this window so it reads the same course selection as the native panel.
    const panel = await context.newPage();
    await panel.emulateMedia({ colorScheme: 'light' });
    await panel.goto(await worker.evaluate(() => chrome.runtime.getURL(chrome.runtime.getManifest().side_panel.default_path)));
    const card = panel.locator('#sfu-course-hover-card');
    const colors = () => card.evaluate(node => {
      const style = getComputedStyle(node);
      return [node.dataset.theme, style.color, style.backgroundColor, style.backgroundImage];
    });
    const light = await colors();
    assert.equal(light[0], 'light');
    await setTheme({ theme: 'auto', sfuDarkModeEnabled: true });
    await waitForTheme(page, 'on', 'myschedule');
    await panel.waitForFunction(() => document.querySelector('#sfu-course-hover-card').dataset.themeSetting === 'auto');
    assert.deepEqual(await colors(), light);
    await panel.emulateMedia({ colorScheme: 'dark' });
    await panel.locator('#sfu-course-hover-card[data-theme="dark"]').waitFor({state: 'attached'});
    assert.equal((await colors())[1], 'rgb(241, 245, 251)');
    await setTheme({ theme: 'light', sfuDarkModeEnabled: true });
    await panel.locator('#sfu-course-hover-card[data-theme-setting="light"]').waitFor({state: 'attached'});
    assert.deepEqual(await colors(), light);
    await panel.close();
  });

  await t.test('Canvas and both CourseDiggers hosts follow the SFU theme switch', async () => {
    await setTheme({ sfuDarkModeEnabled: true });
    await page.goto(canvasUrl);
    await waitForTheme(page, 'on', 'canvas');
    assert.equal(await css(page.locator('.ic-Dashboard-header__layout'), 'background-color'), 'rgb(35, 37, 37)');
    assert.equal(await css(page.locator('.ic-DashboardCard__header-subtitle'), 'color'), 'rgb(212, 220, 229)');
    assert.equal(await css(page.locator('.ic-DashboardCard__header_content'), 'background-color'), 'rgb(35, 37, 37)');
    assert.notEqual(await css(page.locator('.ic-DashboardCard__header_hero'), 'background-image'), 'none');
    for (const url of courseDiggersUrls) {
      await page.goto(url);
      await waitForTheme(page, 'on', 'coursediggers');
      assert.equal(await page.evaluate(key => localStorage.getItem(key), K + 'settings'), null);
      assert.equal(await css(page.locator('.cp-top-section'), 'background-color'), 'rgb(35, 37, 37)');
      assert.equal(await css(page.locator('#js-chart rect'), 'fill'), 'rgb(151, 202, 255)');
      assert.equal(await css(page.locator('#js-chart text'), 'fill'), 'rgb(230, 237, 245)');
      assert.match(await css(page.locator('.bar-front'), 'filter'), /invert/);
    }
    await setTheme({ sfuDarkModeEnabled: false });
    await waitForTheme(page, 'off', 'coursediggers');
    assert.equal(await css(page.locator('.cp-top-section'), 'background-color'), 'rgba(0, 0, 0, 0)');
    assert.equal(await css(page.locator('#js-chart rect'), 'fill'), 'rgb(47, 57, 67)');
    assert.equal(await css(page.locator('.bar-front'), 'filter'), 'none');
  });

  await t.test('Crowdmark themes its interface while leaving native paper and feedback colors intact', async () => {
    await setTheme({ sfuDarkModeEnabled: true });
    await page.goto(crowdmarkUrl);
    await waitForTheme(page, 'on', 'crowdmark');
    assert.equal(await css(page.locator('.sign-in .panel'), 'background-color'), 'rgb(36, 40, 47)');
    assert.equal(await css(page.locator('.select2-selection'), 'background-color'), 'rgb(48, 54, 64)');
    assert.equal(await css(page.locator('.cm-assignment'), 'background-color'), 'rgb(25, 27, 31)');
    assert.equal(await css(page.locator('.badge--success'), 'color'), 'rgb(131, 226, 186)');
    assert.equal(await css(page.locator('.submitted-page p'), 'color'), 'rgb(0, 0, 0)');
    assert.equal(await page.evaluate(key => localStorage.getItem(key), K + 'settings'), null);
    assert.equal(await css(page.locator('.cm-assignment__header'), 'background-color'), 'rgb(36, 40, 47)');
    assert.equal(await css(page.locator('.score-view__page-container'), 'background-color'), 'rgb(255, 255, 255)');
    assert.equal(await css(page.locator('.comment__preview'), 'color'), 'rgb(47, 50, 57)');
    await setTheme({ sfuDarkModeEnabled: false });
    await waitForTheme(page, 'off', 'crowdmark');
    assert.equal(await css(page.locator('.cm-assignment__header'), 'background-color'), 'rgb(255, 255, 255)');
  });

  await t.test('CourSys keeps its native responsive wordmark when changing viewport size', async () => {
    await setTheme({ sfuDarkModeEnabled: true });
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto(courSysUrl);
    await waitForTheme(page, 'on', 'coursys');
    const branding = page.locator('.branding');
    assert.equal(await css(branding, 'width'), '300px');
    assert.notEqual(await css(branding, 'background-image'), 'none');
    await page.setViewportSize({ width: 375, height: 812 });
    assert.equal(await css(branding, 'width'), '100px');
    assert.notEqual(await css(branding, 'background-image'), 'none');
  });
  await t.test('CourSys themes subject shortcuts and score-sort controls without white backgrounds', async () => {
    await worker.evaluate(key => chrome.storage.local.set({ [key]: { pinnedSubjects: ['CMPT'] } }), K + 'subject-preferences');
    await setTheme({ sfuDarkModeEnabled: true, scorePillsEnabled: true, courSysScoreSortEnabled: true });
    await page.goto(courSysUrl);
    await waitForTheme(page, 'on', 'coursys');
    const shortcuts = page.locator('.sfu-coursys-subject-shortcut');
    const sortScope = page.locator('.sfu-rmp-score-sort-scope');
    for (const control of [shortcuts, sortScope]) {
      assert.equal(await css(control, 'background-color'), 'rgb(48, 50, 52)');
    }
    assert.equal(await css(shortcuts.locator('.sfu-coursys-subject-pin'), 'background-color'), 'rgba(0, 0, 0, 0)');
    assert.equal(await css(sortScope.getByRole('button', {name: 'Overall'}), 'background-color'), 'rgb(74, 53, 64)');
    assert.equal(await css(sortScope.getByRole('button', {name: 'Course'}), 'background-color'), 'rgba(0, 0, 0, 0)');

    await setTheme({ sfuDarkModeEnabled: false, scorePillsEnabled: true, courSysScoreSortEnabled: true });
    await waitForTheme(page, 'off', 'coursys');
    assert.equal(await css(shortcuts, 'background-color'), 'rgb(250, 250, 250)');
    assert.equal(await css(sortScope, 'background-color'), 'rgba(255, 255, 255, 0.88)');
  });
});
