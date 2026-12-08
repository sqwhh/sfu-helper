'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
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
  await courSys.locator('#sfu-course-hover-card').waitFor();
  await courSys.close();

  const popup = await context.newPage();
  await popup.setViewportSize({ width: 400, height: 600 });
  await popup.goto(`${extensionOrigin}/${manifest.action.default_popup}`);
  const toggle = popup.locator('[data-control="helperEnabled"]');
  const on = toggle.getByRole('button', { name: 'On', exact: true });
  const off = toggle.getByRole('button', { name: 'Off', exact: true });
  await toggle.getByRole('button', { name: 'On', exact: true, pressed: true }).waitFor();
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
