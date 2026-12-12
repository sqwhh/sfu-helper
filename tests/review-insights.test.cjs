'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { gzipSync, gunzipSync } = require('node:zlib');
const { worker } = require('./helpers/worker.cjs');
const { context } = require('./helpers/runtime.cjs');

const overall = { status: 'available', analyzedReviewCount: 15, summary: 'Instructor feedback' };
const record = { professorId: '42', overall, courses: { CMPT225W: { ...overall, summary: 'Writing feedback' } } };
const message = { type: 'SFU_REVIEW_INSIGHTS', professorId: '42' };

test('Local review lookup shares concurrent reads and rejects mismatched profile IDs', async () => {
  const r = worker();
  r.c.DecompressionStream = DecompressionStream;
  const calls = [];
  r.c.fetch = async url => {
    calls.push(url);
    return new Response(gzipSync(JSON.stringify({ 42: record, 106: record })));
  };
  const results = await Promise.all([r.send(message), r.send(message)]);
  assert.deepEqual(results.map(r => r.professorId), ['42', '42']);
  for (const professorId of ['106', '170', '../42', null]) {
    assert.equal(await r.send({ ...message, professorId }), null);
  }
  assert.deepEqual(calls, ['chrome-extension://test/data/rmp/42.bin']);
});

test('Only an unambiguous RMP ID and exact course can supply insights', async () => {
  const r = context();
  r.load('modules/review-insights.js');
  const body = r.window.document.body;
  let calls = 0;
  r.c.chrome.runtime.sendMessage = async () => { calls++; return record; };
  const mount = (item, profile, course = 'CMPT 225') =>
    r.window.SFUReviewInsights.mount(body, course, item, profile, () => {});
  const link = { profileUrl: 'https://www.ratemyprofessors.com/professor/42' };
  await mount({ name: 'Same Name' });
  await mount(link, { legacyId: 43 });
  await mount({ profileUrl: 'https://example.com/professor/42' });
  assert.equal(calls, 0);
  await mount(link);
  const buttons = body.querySelectorAll('button');
  assert.deepEqual(Array.from(buttons, b => b.textContent), ['All Courses', 'Current Course']);
  assert.equal(buttons[0].getAttribute('aria-pressed'), 'true');
  assert.match(body.textContent, /Instructor feedback/);
  buttons[1].click();
  assert.match(body.textContent, /No analyzed reviews/);
  assert.doesNotMatch(body.textContent, /Instructor feedback|Writing feedback/);
  buttons[0].click();
  assert.match(body.textContent, /Instructor feedback/);
  assert.equal(calls, 1);
  body.replaceChildren();
  await mount(null, { legacyId: 42 }, 'cmpt 225w');
  assert.match(body.textContent, /Writing feedback/);
});

test('Null, duplicate and zero-review course entries never inherit overall data', async () => {
  const r = context();
  r.load('modules/review-insights.js');
  const body = r.window.document.body;
  for (const courses of [null, { CMPT225: null }, { CMPT225: { analyzedReviewCount: 0 } },
    { CMPT225: overall, 'CMPT 225': overall }]) {
    body.replaceChildren();
    r.c.chrome.runtime.sendMessage = async () => ({ ...record, courses });
    await r.window.SFUReviewInsights.mount(body, 'CMPT225', { legacyId: 42 }, null, () => {});
    assert.equal(body.querySelector('.active').textContent, 'All Courses');
    assert.match(body.textContent, /Instructor feedback/);
    body.querySelectorAll('button')[1].click();
    assert.match(body.textContent, /No analyzed reviews/);
    assert.doesNotMatch(body.textContent, /Instructor feedback/);
  }
});

test('Development builds use preview until candidate replaces it, releases exclude previews', async t => {
  const { buildReviewInsights } = await import('../scripts/review-insights.mjs');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sfu-reviews-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const dir = path.join(root, 'data/rmp');
  const out = path.join(root, 'out');
  await fs.mkdir(dir, { recursive: true });
  const data = { schemaVersion: 1, profiles: { 42: record }, preview: true };
  await fs.writeFile(path.join(dir, 'preview.json'), JSON.stringify(data));
  assert.equal(await buildReviewInsights(root, out, false), false);
  assert.equal(await buildReviewInsights(root, out, true), true);
  const read = async () => JSON.parse(gunzipSync(await fs.readFile(path.join(out, 'data/rmp/42.bin'))))['42'];
  assert.deepEqual(await read(), record);
  const candidate = { ...data, preview: false, runComplete: true, publicationAuthorized: false,
    profiles: { 42: { ...record, courses: {} } } };
  await fs.writeFile(path.join(dir, 'candidate.json'), JSON.stringify(candidate));
  for (const dev of [true, false]) {
    assert.equal(await buildReviewInsights(root, out, dev), true);
    assert.deepEqual((await read()).courses, {});
  }
});

test('Packed profiles preserve displayed data and recover after failed reads', async () => {
  const r = worker();
  r.c.DecompressionStream = DecompressionStream;
  let calls = 0;
  r.c.fetch = async () => {
    if (++calls === 1) return new Response('bad gzip');
    return new Response(gzipSync(JSON.stringify({42: record})));
  };
  assert.equal(await r.send(message), null);
  assert.deepEqual(JSON.parse(JSON.stringify(await r.send(message))), record);
  assert.equal(calls, 2);
});

test('Release includes completed embedded reviews regardless of publication flag and skips previews', async t => {
  const { buildReviewInsights, packReviews } = await import('../scripts/review-insights.mjs');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sfu-packed-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const dir = path.join(root, 'data/rmp');
  const data = { schemaVersion: 1, profiles: { 42: record }, runComplete: true, publicationAuthorized: false };
  await packReviews(data, dir);
  const out = path.join(root, 'release');
  assert.equal(await buildReviewInsights(root, out, false), true);
  assert.deepEqual(JSON.parse(gunzipSync(await fs.readFile(path.join(out, 'data/rmp/42.bin'))))['42'], record);
  for (const flags of [{ preview: true }, { runComplete: false }]) {
    await packReviews({ ...data, ...flags }, dir);
    assert.equal(await buildReviewInsights(root, path.join(root, 'excluded'), false), false);
  }
});
