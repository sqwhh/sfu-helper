'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { test } = require('node:test');
const { chromium } = require('playwright');
const extensionPath = path.resolve(process.env.SFU_E2E_EXTENSION_DIR || path.join(__dirname, '../../extension'));
const manifest = require(path.join(extensionPath, 'manifest.json'));
const scheduleUrl = 'https://myschedule.erp.sfu.ca/sfu-helper-test';
const courSysUrl = 'https://coursys.sfu.ca/browse/';
const fixture = name => fs.readFileSync(path.join(__dirname, '../../tests/fixtures', name), 'utf8');
const testPages = new Map([
  [scheduleUrl, fixture('myschedule.html')],
  [courSysUrl, fixture('coursys.html')],
]);
const launch = profile => chromium.launchPersistentContext(profile, {
  channel: 'chromium',
  headless: true,
  args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
});
async function originFor(context) {
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  return `chrome-extension://${new URL(worker.url()).host}`;
}

test('The manifest description fits the Chrome Web Store limit', () => {
  assert.equal(typeof manifest.description, 'string');
  assert.ok([...manifest.description].length <= 132, 'The manifest description must be at most 132 characters');
});

test('The installed extension adds working page controls and applies settings from its popup', { timeout: 30000 }, async t => {
  const context = await launch('');
  t.after(() => context.close());
  context.setDefaultTimeout(7000);

  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const extensionOrigin = `chrome-extension://${new URL(worker.url()).host}`;
  assert.equal(await worker.evaluate(() => chrome.runtime.getManifest().version), manifest.version);

  await context.route(/^https?:\/\//, route => {
    const body = testPages.get(route.request().url());
    return body ? route.fulfill({ contentType: 'text/html', body }) : route.abort();
  });
  const schedule = context.pages()[0];
  await schedule.goto(scheduleUrl);
  const link = schedule.locator('a.sfu-room-map-link');
  await link.waitFor();
  assert.equal(new URL(await link.getAttribute('href')).searchParams.get('q'), 'AQ 3005');

  const courSys = await context.newPage();
  await courSys.goto(courSysUrl);
  await courSys.locator('button.sfu-course-r-pill[data-sfu-course-rank-course="CMPT225"]').click();
  assert.equal(await worker.evaluate(async () => (await chrome.sidePanel.getPanelBehavior()).openPanelOnActionClick), false);
  const popup = await context.newPage();
  await popup.setViewportSize({ width: 400, height: 600 });
  await popup.goto(`${extensionOrigin}/${manifest.action.default_popup}`);
  const expectPanelCourse = course => popup.waitForFunction(({ path, course }) => {
    const panel = chrome.extension.getViews().find(view => view.location.pathname === '/' + path);
    const card = panel?.document.querySelector('#sfu-course-hover-card:not([hidden])');
    return card?.querySelector('.sfu-course-hover-title')?.innerText.includes(course)
      && card.querySelector('[data-course-card-section="planner"]') !== null;
  }, { path: manifest.side_panel.default_path, course });
  await expectPanelCourse('CMPT 225');
  const panels = await worker.evaluate(() => chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] }));
  assert.equal(panels[0].documentUrl, `${extensionOrigin}/${manifest.side_panel.default_path}`);
  await popup.waitForFunction(() => {
    const panel = chrome.extension.getViews().find(view => view.location.pathname === '/course-panel.html');
    return panel?.document.querySelector('.course-section-menu option[value="planner"]');
  });
  assert.equal(await popup.evaluate(() => {
    const panel = chrome.extension.getViews().find(view => view.location.pathname === '/course-panel.html');
    const menu = panel.document.querySelector('.course-section-menu');
    menu.value = 'planner';
    menu.dispatchEvent(new panel.Event('change'));
    return panel.document.activeElement.dataset.courseCardSection;
  }), 'planner');
  assert.deepEqual(await popup.evaluate(() => {
    const panel = chrome.extension.getViews().find(view => view.location.pathname === '/course-panel.html');
    const card = panel.document.querySelector('#sfu-course-hover-card');
    card.scrollTop = 180;
    const before = card.scrollTop;
    card.querySelector('.sfu-course-layout-edit').click();
    const editor = card.querySelector('.sfu-course-layout-editor');
    const atTop = card.scrollTop === 0;
    editor.querySelector('[data-layout-cancel]').click();
    return { atTop, restored: before > 0 && card.scrollTop === before && !editor.isConnected };
  }), { atTop: true, restored: true });
  await courSys.bringToFront();
  await courSys.locator('#courses tbody').evaluate(body => {
    const row = body.insertRow();
    for (const value of ['Spring 2027', 'MATH 154 D100', 'TBA']) row.insertCell().textContent = value;
  });
  await courSys.locator('button.sfu-course-r-pill[data-sfu-course-rank-course="MATH154"]').click();
  await expectPanelCourse('MATH 154');
  assert.equal(await courSys.locator('#sfu-course-hover-card:visible').count(), 0);
  await courSys.close();
  await popup.bringToFront();
  const toggle = popup.locator('[data-control="helperEnabled"]');
  const on = toggle.getByRole('button', { name: 'On', exact: true });
  const off = toggle.getByRole('button', { name: 'Off', exact: true });
  await toggle.getByRole('button', { name: 'On', exact: true, pressed: true }).waitFor();
  assert.equal(await popup.locator('[data-control="displayMode"], [data-control="takenCoursesHideEnabled"]').count(), 0);
  const theme = popup.getByRole('group', { name: 'Extension theme' });
  await popup.emulateMedia({ colorScheme: 'light' });
  await theme.getByRole('button', { name: 'Dark' }).click();
  await popup.waitForFunction(async () => (await SFUSettingsStorage.read()).theme === 'dark');
  await popup.reload();
  await theme.getByRole('button', { name: 'Dark', pressed: true }).waitFor();
  assert.equal(await popup.locator('html').getAttribute('data-theme'), 'dark');
  await theme.getByRole('button', { name: 'Light' }).click();
  await popup.locator('html[data-theme="light"]').waitFor();
  await theme.getByRole('button', { name: 'Auto' }).click();
  await popup.emulateMedia({ colorScheme: 'dark' });
  await popup.locator('html[data-theme="dark"]').waitFor();
  await popup.getByRole('group', { name: 'SFU dark mode' }).getByRole('button', { name: 'Off', pressed: true }).waitFor();
  assert.ok(await popup.locator('.student-tool-icon').evaluateAll(icons =>
    icons.length === 2 && icons.every(icon => icon.getBBox().width > 0)));
  const footer = popup.locator('.popup-footer');
  assert.ok(await popup.evaluate(() => document.scrollingElement.scrollHeight <= innerHeight),
    'The whole popup fits within the action popup height limit');

  await popup.setViewportSize({ width: 320, height: 360 });
  const layout = await footer.evaluate(element => {
    const root = document.scrollingElement;
    root.scrollTop = root.scrollHeight;
    return {
      fitsWidth: root.scrollWidth <= root.clientWidth,
      footerReachable: element.getBoundingClientRect().bottom <= innerHeight,
    };
  });
  assert.deepEqual(layout, { fitsWidth: true, footerReachable: true });
  await popup.setViewportSize({ width: 400, height: 600 });
  await off.click();
  await link.waitFor({ state: 'detached' });

  await popup.reload();
  await toggle.getByRole('button', { name: 'Off', exact: true, pressed: true }).waitFor();
  await on.click();
  await link.waitFor();
});

test('Migrated academic records survive a worker restart, stay outside website storage, and can be deleted', { timeout: 30000 }, async t => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'sfu-extension-'));
  let context = await launch(profile);
  t.after(async () => {
    await context?.close();
    fs.rmSync(profile, { recursive: true, force: true });
  });
  const settingsKey = 'course-rmp-helper-v2:settings';
  const sample = {
    helperEnabled: true,
    takenCourses: ['CMPT225'],
    takenCourseSemesters: [{
      termId: '2027-spring', label: 'Spring 2027', courses: ['CMPT225'],
      courseRecords: [{ course: 'CMPT225', grade: 'A', credits: 3, status: 'Taken', notes: 'Synthetic fixture' }]
    }]
  };
  await context.route(/^https?:\/\//, route => {
    const body = testPages.get(route.request().url());
    return body ? route.fulfill({ contentType: 'text/html', body }) : route.abort();
  });
  await context.addInitScript(({ settingsKey, sample, scheduleUrl }) => {
    if (location.href !== scheduleUrl || sessionStorage.getItem('fixture-seeded')) return;
    sessionStorage.setItem('fixture-seeded', 'yes');
    localStorage.setItem(settingsKey, JSON.stringify(sample));
  }, { settingsKey, sample, scheduleUrl });
  const extensionOrigin = await originFor(context);
  const popup = await context.newPage();
  await popup.goto(`${extensionOrigin}/popup.html`);
  await popup.evaluate(async () => {
    await SFUSettingsStorage.read();
    await SFUSettingsStorage.set({ [SFUSettingsStorage.key]: { theme: 'dark' } });
  });
  const page = context.pages()[0];
  await page.goto(scheduleUrl);
  await page.waitForFunction(key => localStorage.getItem(key) === null, settingsKey);

  const read = target => target.evaluate(async () => {
    const key = 'course-rmp-helper-v2:settings';
    return {
      private: (await chrome.runtime.sendMessage({ type: 'SFU_STORAGE_GET', keys: [key] })).data[key],
      public: (await chrome.storage.local.get(key))[key]
    };
  });
  const state = await read(popup);
  assert.equal(state.private.takenCourseSemesters[0].courseRecords[0].grade, 'A');
  assert.equal(state.public.takenCourseSemesters, undefined);
  assert.equal(state.public.takenCourses, undefined);
  assert.equal(state.public.theme, 'dark');

  const planner = await context.newPage();
  await planner.goto(`${extensionOrigin}/taken-courses.html`);
  await planner.waitForFunction(() => /^4(?:\.0+)?$/.test(document.getElementById('gpa-value').textContent.trim()));
  assert.equal((await planner.locator('#gpa-credits-count').textContent()).trim(), '3');

  const denied = await popup.evaluate(() => chrome.runtime.sendMessage({
    type: 'SFU_RMP_GRAPHQL', operation: 'AutocompleteSearchQuery', variables: { query: 'Synthetic' },
    timeout: 1000, bypassCache: false, priority: 1
  }));
  assert.equal(denied.ok, false);

  await popup.evaluate(async () => {
    const key = 'course-rmp-helper-v2:settings';
    await SFUSettingsStorage.read();
    await SFUSettingsStorage.set({ [key]: { sfuDarkModeEnabled: true } });
  });
  await page.locator('html[data-sfu-helper-dark-reader="on"]').waitFor();

  await context.close();
  context = await launch(profile);
  const restored = context.pages()[0];
  await restored.goto(`${await originFor(context)}/popup.html`);
  assert.equal((await read(restored)).private.takenCourses[0], 'CMPT225');
  const deleted = await restored.evaluate(() => chrome.runtime.sendMessage({ type: 'SFU_ACADEMIC_DELETE' }));
  assert.equal(deleted.ok, true);
  assert.deepEqual((await read(restored)).private.takenCourseSemesters, []);
});

test('Public derived caches upgrade, survive browser restart, and reject stale or authenticated results', { timeout: 30000 }, async t => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'sfu-cache-'));
  let context = await launch(profile);
  t.after(async () => {
    await context.close();
    fs.rmSync(profile, { recursive: true, force: true });
  });

  let worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const key = 'professor-v9:fixture instructor';
  const history = 'coursys-course-instructors-v21-unassigned-history:CMPT225';
  const raw = 'GET:https://www.ratemyprofessors.com/professor/42:';
  const prefix = 'course-rmp-helper-v2:';
  await worker.evaluate(async ({ key, history, raw, prefix }) => {
    // The previous version stored only raw HTTP responses in IndexedDB.
    await new Promise((resolve, reject) => {
      const request = indexedDB.open('sfu-helper-public-http-v1', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('responses').createIndex('expiry', 'expiresAt');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('responses', 'readwrite');
        tx.objectStore('responses').put({
          expiresAt: Date.now() + 60_000,
          response: { ok: true, status: 200, responseText: '<html>Fixture</html>' }
        }, raw);
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onabort = () => { db.close(); reject(tx.error); };
      };
    });
    await chrome.storage.local.set({
      [prefix + key]: { data: { legacyId: '42' }, savedAt: Date.now() - 1000 },
      [prefix + history]: {
        data: { source: 'coursys-page-bridge-full', full: true, instructors: [] },
        savedAt: Date.now() - 1000
      }
    });
  }, { key, history, raw, prefix });

  const initial = await worker.evaluate(async ({ key, history, raw, prefix }) => ({
    derived: (await SFUDerivedCache.get(key))?.data,
    history: await SFUDerivedCache.get(history),
    raw: (await SFUPublicCache.get(raw))?.response.responseText,
    legacyKeys: Object.keys(await chrome.storage.local.get([prefix + key, prefix + history]))
  }), { key, history, raw, prefix });
  assert.deepEqual(initial, {
    derived: { legacyId: '42' }, history: null, raw: '<html>Fixture</html>', legacyKeys: []
  });

  await context.close();
  context = await launch(profile);
  worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  assert.deepEqual(await worker.evaluate(async key => (await SFUDerivedCache.get(key)).data, key), { legacyId: '42' });

  const result = await worker.evaluate(async ({ key, history }) => {
    const before = Date.now() - 1;
    await SFUDerivedCache.clear();
    const after = Date.now() + 1;
    while (Date.now() < after) await new Promise(resolve => setTimeout(resolve, 1));
    return {
      old: await SFUDerivedCache.put(key, { legacyId: '99' }, Date.now(), before),
      bridge: await SFUDerivedCache.put(history, {
        source: 'coursys-page-bridge-full', full: true, instructors: [{ name: 'Fixture' }]
      }, Date.now(), after),
      fresh: await SFUDerivedCache.put(key, { legacyId: '43' }, Date.now(), after)
    };
  }, { key, history });
  assert.deepEqual(result, { old: false, bridge: false, fresh: true });
});

test('goSFU history imports synthetic grades and credits into Course Planner', { timeout: 30000 }, async t => {
  const context = await launch('');
  t.after(() => context.close());
  const url = 'https://sims.erp.sfu.ca/fixture-course-history';
  await context.route(/^https?:\/\//, route => route.request().url() === url
    ? route.fulfill({ contentType: 'text/html', body: fixture('gosfu-history.html') }) : route.abort());
  const history = context.pages()[0];
  await history.goto(url);
  await history.locator('#sfu-course-history-import-button').click();
  await history.waitForFunction(() => /Synced/.test(document.getElementById('sfu-course-history-import-status')?.textContent));
  assert.equal(await history.evaluate(() => localStorage.getItem('course-rmp-helper-v2:settings')), null);

  const planner = await context.newPage();
  await planner.goto((await originFor(context)) + '/taken-courses.html');
  await planner.waitForFunction(() => /^4(?:\.0+)?$/.test(document.getElementById('gpa-value').textContent.trim()));
  assert.equal((await planner.locator('#gpa-credits-count').textContent()).trim(), '3');
});

test('Crowdmark downloads a PDF from an offline assessment fixture', { timeout: 30000 }, async t => {
  const context = await launch('');
  t.after(() => context.close());
  const url = 'https://app.crowdmark.com/student/assessments/fixture';
  await context.route(/^https?:\/\//, route => route.request().url() === url
    ? route.fulfill({ contentType: 'text/html', body: fixture('crowdmark-assessment.html') }) : route.abort());
  const assessment = context.pages()[0];
  await assessment.goto(url);
  const pending = assessment.waitForEvent('download', { timeout: 15000 });
  await assessment.getByRole('button', { name: 'Download PDF' }).click();
  const download = await pending;
  assert.equal(download.suggestedFilename(), 'Fixture assessment-without-marks.pdf');
  const pdf = fs.readFileSync(await download.path());
  assert.match(pdf.toString('latin1'), /^%PDF-1\.4[\s\S]*\/Type \/Pages \/Count 1\b/);
});

test('Crowdmark course export navigates offline fixtures and places PDFs in order in the ZIP', { timeout: 30000 }, async t => {
  const context = await launch('');
  t.after(() => context.close());
  const courseUrl = 'https://app.crowdmark.com/student/courses/fixture';
  const entries = new Map([
    [courseUrl, fixture('crowdmark-course.html')],
    ['https://app.crowdmark.com/student/assessments/fixture-1', fixture('crowdmark-assessment.html').replace(/Fixture assessment/g, 'First assessment')],
    ['https://app.crowdmark.com/student/assessments/fixture-2', fixture('crowdmark-assessment.html').replace(/Fixture assessment/g, 'Second assessment')]
  ]);
  await context.route(/^https?:\/\//, route => {
    const body = entries.get(route.request().url());
    return body ? route.fulfill({ contentType: 'text/html', body }) : route.abort();
  });
  const page = context.pages()[0];
  await page.goto(courseUrl);
  await page.getByRole('button', { name: 'Download course ZIP' }).click();
  await page.getByRole('checkbox', { name: 'Include teacher marks & comments' }).uncheck();
  const pending = page.waitForEvent('download', { timeout: 20000 });
  await page.getByRole('button', { name: 'Download ZIP', exact: true }).click();
  const download = await pending;
  const archive = await download.path();
  const names = execFileSync('unzip', ['-Z1', archive], { encoding: 'utf8' }).trim().split('\n');
  assert.deepEqual(names, ['001 - First assessment.pdf', '002 - Second assessment.pdf', 'export-report.json', 'README.txt']);
  const report = JSON.parse(execFileSync('unzip', ['-p', archive, 'export-report.json'], { encoding: 'utf8' }));
  assert.equal(report.complete, true);
  assert.equal(report.teacherMarks, false);
  assert.deepEqual(report.works.map(work => work.pages), [1, 1]);
});

test('A CourSys refresh during development reload recovers the table and saved dark mode', {timeout:30000}, async t => {
  const { reloadDevExtension } = require('../../scripts/dev-extension.cjs');
  const context = await launch('');
  t.after(() => context.close());
  context.setDefaultTimeout(6000);
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  await worker.evaluate(() => chrome.storage.local.set({'course-rmp-helper-v2:settings': {sfuDarkModeEnabled:true}}));
  await context.route(/^https?:/, route => route.request().url() === courSysUrl
    ? route.fulfill({contentType:'text/html', body:testPages.get(courSysUrl)}) : route.abort());
  const page = context.pages()[0];
  const ready = async () => {
    await page.locator('html[data-sfu-helper-dark-reader="on"] #courses tbody .sfu-course-r-pill').first().waitFor();
    assert.equal(await page.locator('html').getAttribute('data-sfu-coursys-taken-pending'),null);
  };
  await page.goto(courSysUrl + '#!subject=CMPT');
  await ready();
  const dev = await context.newPage();
  await dev.goto('chrome://extensions/');
  const toggle = dev.locator('extensions-toolbar #devMode');
  if (await toggle.getAttribute('aria-checked') !== 'true') await toggle.click();
  const button = dev.locator('extensions-item').filter({hasText:'SFU Helper'}).locator('#dev-reload-button');
  await reloadDevExtension(context, {
    evaluate: fn => button.evaluate(fn),
    async click(options) {
      await button.click(options);
      await page.reload();
    }
  });
  await ready();
  assert.equal(page.url(),courSysUrl + '#!subject=CMPT');
});

test('Dev opens HTTP SFU calendar links on HTTPS with program progress', {timeout: 15000}, async t => {
  const { upgradeCalendarNavigation } = require('../../scripts/dev-extension.cjs');
  const context = await launch('');
  t.after(() => context.close());
  context.setDefaultTimeout(5000);
  await context.addInitScript(upgradeCalendarNavigation);
  const url = 'http://www.sfu.ca/students/calendar/2027/spring/programs/computing-science/major/bachelor-of-science-or-bachelor-of-arts.html?view=program#requirements';
  const secure = url.replace('http:', 'https:');
  await context.route(/^https?:/, route => route.request().resourceType() === 'document'
    ? route.fulfill({contentType:'text/html',body:fixture('computing-science-spring.html')})
    : route.abort());
  const page = context.pages()[0];
  await page.goto(url, {waitUntil:'commit'});
  await page.waitForURL(secure);
  await page.locator('#sfu-program-progress').waitFor();
  assert.ok(await page.locator('.sfu-program-course-status').count() > 0);

  const worker = context.serviceWorkers()[0];
  const background = selector => page.locator(selector).first().evaluate(node => getComputedStyle(node).backgroundColor);
  const badge = '.sfu-program-course-status[data-state="remaining"]';
  const pill = '.course .sfu-course-r-pill';
  const setDark = enabled => worker.evaluate(value =>
    chrome.storage.local.set({'course-rmp-helper-v2:settings': {sfuDarkModeEnabled:value}}),enabled);
  await setDark(true);
  await page.locator('html[data-sfu-helper-dark-reader="on"]').waitFor();
  assert.equal(await background(badge), 'rgb(48, 53, 57)');
  assert.equal(await background(pill), 'rgb(118, 49, 55)');
  await setDark(false);
  await page.locator('html[data-sfu-helper-dark-reader="off"]').waitFor();
  assert.equal(await background(badge), 'rgb(240, 243, 245)');
  assert.equal(await background(pill), 'rgb(181, 18, 27)');
});
