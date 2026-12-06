'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');
const extensionPath = path.resolve(process.env.SFU_E2E_EXTENSION_DIR || path.join(__dirname, '../../extension'));
const manifest = require(path.join(extensionPath, 'manifest.json'));
const scheduleUrl = 'https://myschedule.erp.sfu.ca/sfu-helper-test';
const courSysUrl = 'https://coursys.sfu.ca/browse/';
const testPages = new Map([
  [scheduleUrl, '<!doctype html><p>Lecture room AQ 3005</p>'],
  [courSysUrl, `<!doctype html><table id="courses">
    <thead><tr><th>Semester</th><th>Course</th><th>Instructor(s)</th></tr></thead>
    <tbody><tr><td>Spring 2027</td><td><a href="/browse/info/2027sp-cmpt-225-d100">CMPT 225 D100</a></td><td>TBA</td></tr></tbody>
  </table>`],
]);

test('The manifest description fits the Chrome Web Store limit', () => {
  assert.equal(typeof manifest.description, 'string');
  assert.ok([...manifest.description].length <= 132, 'The manifest description must be at most 132 characters');
});

test('The installed extension adds working page controls and applies settings from its popup', { timeout: 30000 }, async t => {
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
  });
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
