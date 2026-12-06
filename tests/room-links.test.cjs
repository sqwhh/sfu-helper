'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { context, ROOT } = require('./helpers/runtime.cjs');
function runtime(html) {
  const r = context(html);
  r.c.document.readyState = 'loading';
  r.load('sites/room-links.js');
  r.c.SFURoomLinks.mount();
  return r;
}
test('room links retain source text, separate rooms and official search queries', () => {
  const html = '<html><body><span class="location_block">Mon: Academic Quadrangle - AQ3005<br>Exam: WMC3520</span><p>SRYE4013 SRYC2600 HC 1500 AQ 2028.1 TASC1 9004 RCBIMAGTH GYM_B</p><p>CMPT 201 MATH 322 STAT 271 TBA Online</p></body></html>';
  const original = context(html).c.document.body.textContent;
  const r = runtime(html), doc = r.c.document;
  const links = [...doc.querySelectorAll('.sfu-room-map-link')];
  assert.equal(links.length, 9);
  assert.equal(doc.body.textContent, original);
  assert.equal(doc.querySelectorAll('br').length, 1);
  assert.deepEqual(links.map(a => new URL(a.href).searchParams.get('q')), ['AQ 3005', 'WMC 3520', 'SRYE 4013', 'SRYC 2600', 'HCC 1500', 'AQ 2028.1', 'TASC1 9004', 'RCB 7200', 'LDC']);
  for (const a of links) {
    assert.equal(new URL(a.href).hostname, 'roomfinder.sfu.ca');
    assert.equal(a.target, '_blank');
    assert.equal(a.rel, 'noopener noreferrer');
    assert(a.getAttribute('aria-label').includes('campus map'));
  }
  r.c.SFURoomLinks.mount();
  assert.equal(doc.querySelectorAll('.sfu-room-map-link').length, 9);
});
test('room links skip existing controls, links, code, editable fields and helper UI', () => {
  const r = runtime('<html><body><a href="/original">AQ3005</a><button>AQ3005</button><code>AQ3005</code><textarea>AQ3005</textarea><div contenteditable>AQ3005</div><div data-sfu-helper-ui>AQ3005</div><script>AQ3005</script><p>BLU9402</p></body></html>');
  assert.equal(r.c.document.querySelectorAll('.sfu-room-map-link').length, 1);
  assert.equal(r.c.document.querySelector('a').getAttribute('href'), '/original');
});
test('click opens the requested room and cancels selection label activation/bubbling', () => {
  const r = runtime('<html><body><label>AQ3005</label></body></html>');
  let parentClicks = 0, opened;
  r.window.open = (...args) => { opened = args; };
  r.c.document.querySelector('label').addEventListener('click', () => parentClicks++);
  const event = new r.window.Event('click', { bubbles: true, cancelable: true });
  r.c.document.querySelector('a').dispatchEvent(event);
  assert.equal(event.defaultPrevented, true);
  assert.equal(parentClicks, 0);
  assert.equal(new URL(opened[0]).searchParams.get('q'), 'AQ 3005');
  assert.deepEqual(opened.slice(1), ['_blank', 'noopener,noreferrer']);
});
test('newly rendered room text is linked without duplicating existing links', () => {
  const r = runtime('<html><body>AQ3005</body></html>');
  const div = r.c.document.createElement('div'); div.textContent = 'SRYE4013'; r.c.document.body.append(div);
  r.c.SFURoomLinks.mount();
  assert.equal(r.c.document.querySelectorAll('.sfu-room-map-link').length, 2);
});
test('global and per-page settings remove and restore links preserving room text', async () => {
  const r = context('<html><body>AQ3005</body></html>');
  r.c.location.hostname = 'myschedule.erp.sfu.ca';
  r.c.MutationObserver = r.window.MutationObserver;
  r.c.document.readyState = 'complete';
  r.load('sites/room-links.js');
  await new Promise(resolve => setTimeout(resolve, 0));
  const key = 'course-rmp-helper-v2:settings';
  assert.equal(r.c.document.querySelectorAll('.sfu-room-map-link').length, 1);
  await r.store.local.set({ [key]: { helperEnabled: false } });
  assert.equal(r.c.document.querySelectorAll('.sfu-room-map-link').length, 0);
  assert.equal(r.c.document.body.textContent, 'AQ3005');
  await r.store.local.set({ [key]: { helperEnabled: true } });
  assert.equal(r.c.document.querySelectorAll('.sfu-room-map-link').length, 1);
  await r.store.local.set({ [key]: { rmpMyScheduleEnabled: false } });
  assert.equal(r.c.document.querySelectorAll('.sfu-room-map-link').length, 0);
});
test('manifest loads room links and styling on every supported course surface', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json')));
  for (const script of manifest.content_scripts.filter(s => s.js.includes('content.js'))) {
    assert(script.js.includes('sites/room-links.js'));
    assert(script.css.includes('sites/room-links.css'));
  }
});
test('provided schedule snapshot retains and links all lecture, exam, lab and tutorial rooms', { skip: !process.env.SFU_TEST_SCHEDULE_SNAPSHOT }, () => {
  const html = fs.readFileSync(process.env.SFU_TEST_SCHEDULE_SNAPSHOT, 'utf8');
  const snapshot = context(html).c.document;
  const roomMarkup = [...snapshot.querySelectorAll('.location_block')].map(n => n.outerHTML).join('');
  assert(roomMarkup.includes('AQ3005'));
  const original = context(`<html><body>${roomMarkup}</body></html>`).c.document.body.textContent;
  const r = runtime(`<html><body>${roomMarkup}</body></html>`);
  assert.equal(r.c.document.body.textContent, original);
  const links = [...r.c.document.querySelectorAll('.sfu-room-map-link')];
  assert.equal(links.length, 14);
  const queries = links.map(a => new URL(a.href).searchParams.get('q'));
  for (const query of ['AQ 3005', 'WMC 3520', 'WMC 2523', 'SRYE 1002', 'SRYE 4013', 'SRYC 2600', 'AQ 3182', 'RCB 7200', 'C 9001', 'LDC', 'BLU 9402']) assert(queries.includes(query), query);
});
