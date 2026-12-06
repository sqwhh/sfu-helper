'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');
const manifest = require('../../manifest.json');

const extensionPath = path.resolve(__dirname, '../..');
const scheduleUrl = 'https://myschedule.erp.sfu.ca/sfu-helper-test';

test('The installed extension adds room links and applies settings from its popup', { timeout: 30000 }, async t => {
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

  await context.route(/^https?:\/\//, route => route.request().url() === scheduleUrl
    ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><p>Lecture room AQ 3005</p>' })
    : route.abort());
  const schedule = context.pages()[0];
  await schedule.goto(scheduleUrl);
  const link = schedule.locator('a.sfu-room-map-link');
  await link.waitFor();
  assert.equal(new URL(await link.getAttribute('href')).searchParams.get('q'), 'AQ 3005');

  const popup = await context.newPage();
  await popup.goto(`${extensionOrigin}/${manifest.action.default_popup}`);
  const toggle = popup.locator('[data-control="helperEnabled"]');
  const on = toggle.getByRole('button', { name: 'On', exact: true });
  const off = toggle.getByRole('button', { name: 'Off', exact: true });
  await toggle.getByRole('button', { name: 'On', exact: true, pressed: true }).waitFor();
  await off.click();
  await link.waitFor({ state: 'detached' });

  await popup.reload();
  await toggle.getByRole('button', { name: 'Off', exact: true, pressed: true }).waitFor();
  await on.click();
  await link.waitFor();
});
