'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const fs = require('node:fs');
const { mockPage, modules, K } = require('./helpers.cjs');
let browser;
before(async () => {
  browser = await chromium.launch({ headless: true, executablePath: process.env.SFU_TEST_CHROMIUM_PATH });
});
after(async () => { await browser?.close(); });
const fixture = `<html><body><label id="native"><input type="checkbox"><span class="location_block">Mon 1:30 PM: <span>Academic Quadrangle - AQ3005</span><br>Exam: West Mall Centre - WMC3520</span></label>
<div>SRYE4013; SRYC2600; HC 1500; AQ 2028.1; TASC1 9004; RCBIMAGTH; GYM_B</div>
<p id="unchanged">CMPT 201, MATH 322, STAT 271, Class 4486, TBA, Online</p>
<a href="/native">AQ3005</a><button>AQ3005</button><textarea>AQ3005</textarea><div contenteditable>AQ3005</div></body></html>`;

test('Room links preserve schedule text, point at individual rooms, and avoid native controls', async () => {
  const { page, errors } = await mockPage(browser, 'fixture.html', {}, fixture, 'https://myschedule.erp.sfu.ca');
  const original = await page.locator('body').textContent();
  await modules(page, ['sites/room-links.js']);
  assert.equal(await page.locator('.sfu-room-map-link').count(), 9);
  assert.equal(await page.locator('body').textContent(), original);
  const link = page.locator('.sfu-room-map-link').first();
  assert.equal(new URL(await link.getAttribute('href')).searchParams.get('q'), 'AQ 3005');
  assert.equal(await link.getAttribute('target'), '_blank');
  assert.equal(await page.locator('#unchanged a').count(), 0);
  assert.equal(await page.locator('button a,textarea a,[contenteditable] a,a a').count(), 0);
  await page.evaluate(() => { window.open = (...args) => { window.opened = args; }; window.parentClicks = 0; document.querySelector('#native').addEventListener('click', () => window.parentClicks++); });
  await link.click();
  assert.equal(await page.locator('input').isChecked(), false);
  assert.equal(await page.evaluate(() => window.parentClicks), 0);
  assert.equal(new URL(await page.evaluate(() => window.opened[0])).searchParams.get('q'), 'AQ 3005');
  await link.focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('input').isChecked(), false);
  await page.evaluate(() => { SFURoomLinks.mount(); SFURoomLinks.mount(); });
  assert.equal(await page.locator('.sfu-room-map-link').count(), 9);
  await page.evaluate(() => { const p = document.createElement('p'); p.id = 'dynamic'; p.textContent = 'BLU9402'; document.body.append(p); });
  await page.waitForSelector('#dynamic .sfu-room-map-link');
  await page.evaluate(K => chrome.storage.local.set({ [K + 'settings']: { helperEnabled: false } }), K);
  assert.equal(await page.locator('.sfu-room-map-link').count(), 0);
  assert.equal(await page.locator('#dynamic').textContent(), 'BLU9402');
  await page.evaluate(K => chrome.storage.local.set({ [K + 'settings']: { helperEnabled: true, rmpMyScheduleEnabled: true } }), K);
  assert.equal(await page.locator('.sfu-room-map-link').count(), 10);
  await page.evaluate(K => chrome.storage.local.set({ [K + 'settings']: { rmpMyScheduleEnabled: false } }), K);
  assert.equal(await page.locator('.sfu-room-map-link').count(), 0);
  assert.deepEqual(errors, []);
  await page.close();
});

test('Attached mySchedule snapshot links every lecture, lab, tutorial and exam room', async () => {
  const upload = process.env.SFU_TEST_SCHEDULE_SNAPSHOT;
  if (!upload) return;
  const { page, errors } = await mockPage(browser, 'fixture.html', {}, '<html><body></body></html>', 'https://myschedule.erp.sfu.ca');
  // Snapshot scripts are not executed and all network requests stay offline.
  const html = fs.readFileSync(upload, 'utf8');
  const data = await page.evaluate(html => {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    document.body.replaceChildren(...Array.from(doc.querySelectorAll('.location_block')).map(n => n.cloneNode(true)));
    return { rooms: document.querySelectorAll('.location_block').length, text: document.body.textContent };
  }, html);
  assert(data.rooms > 0);
  await modules(page, ['sites/room-links.js']);
  const queries = await page.locator('.sfu-room-map-link').evaluateAll(links => links.map(a => new URL(a.href).searchParams.get('q')));
  for (const query of ['AQ 3005', 'WMC 3520', 'WMC 2523', 'SRYE 1002', 'SRYE 4013', 'SRYC 2600', 'AQ 3182', 'RCB 7200', 'C 9001', 'LDC', 'BLU 9402']) assert(queries.includes(query), query);
  assert.equal(await page.locator('body').textContent(), data.text);
  assert.deepEqual(errors, []);
  await page.close();
});
