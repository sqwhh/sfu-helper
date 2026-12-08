'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

function load(context, relativePath) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../extension', relativePath), 'utf8'), context, {
    filename: relativePath
  });
}

function modules(overrides = {}) {
  const context = vm.createContext({
    Date, URL, URLSearchParams, AbortSignal, TextDecoder, TextEncoder, Blob,
    performance, atob, btoa, setTimeout, clearTimeout, ...overrides
  });
  return context;
}

const plain = value => JSON.parse(JSON.stringify(value));

test('Ratings retain real numbers, preserve missing values and enforce provider bounds', () => {
  const context = modules();
  load(context, 'core/ratings.js');
  const { number, stars, average } = context.SFURatings;
  for (const missing of [null, undefined, '', ' ', false, [], {}, NaN, Infinity, 'n/a']) {
    assert.equal(number(missing), null);
  }
  assert.equal(number(0), 0);
  assert.equal(stars('4.25'), 4.25);
  for (const invalid of [0, -1, 0.99, 5.1]) assert.equal(stars(invalid), null);
  assert.equal(average([null, ' ', 5, 4, 15]), 4.5);
  assert.equal(average([null, 0]), null);
});

test('Public operations match feature endpoints and reject unsupported input types', () => {
  const context = modules();
  load(context, 'core/api-operations.js');
  const { getOperation, graphqlOperation, validResponse } = context.SFUApiOperations;
  const destinations = {
    'https://www.ratemyprofessors.com/professor/42': 'rmpHtml',
    'https://www.ratemyprofessors.com/search/professors/1482?q=Test': 'rmpHtml',
    'https://www.coursediggers.com/pages/show?digger%5Bcourse_id%5D=42': 'courseDiggersHtml',
    'https://www.coursediggers.com/data/42.json': 'courseDiggersJson',
    'https://www.sfu.ca/students/calendar/2027/spring/courses/cmpt/225.html': 'calendarHtml',
    'https://www.sfu.ca/bin/wcm/course-outlines?2027/spring/cmpt/225/d100': 'outlines',
    'https://coursys.sfu.ca/browse/?tabledata=yes&length=-1&start=0': 'coursys'
  };
  for (const [url, kind] of Object.entries(destinations)) assert.equal(getOperation(url)?.kind, kind, url);
  for (const bad of [null, {}, 'http://www.sfu.ca', 'https://example.org/', 'https://coursys.sfu.ca/']) {
    assert.equal(getOperation(bad), null);
  }
  assert.equal(graphqlOperation('Unknown', {}), null);
  assert.equal(graphqlOperation('AutocompleteSearchQuery', { query: [] }), null);
  const search = graphqlOperation('AutocompleteSearchQuery', { query: 'Test' });
  assert.equal(validResponse(search, '{"data":{"autocomplete":{"teachers":{"edges":[]}}}}'), true);
  for (const body of ['broken', '{}', '{"data":{"autocomplete":null}}', '{"data":{},"errors":[{}]}']) {
    assert.equal(validResponse(search, body), false);
  }
});

test('Request manager deduplicates, expires, bypasses, clears and shares a public cache across workers', async () => {
  let now = Date.now();
  let calls = 0;
  let hold;
  const persistence = new Map();
  class TestDate extends Date { static now() { return now; } }
  const deps = {
    Date: TestDate,
    SFUPublicCache: {
      async get(key) {
        const entry = persistence.get(key);
        return entry?.expiresAt > now ? entry : null;
      },
      async put(key, value) { persistence.set(key, value); },
      async clear() { persistence.clear(); }
    },
    async fetch() {
      calls++;
      if (hold) await hold;
      return new Response('<!doctype html><html><title>Public fixture</title></html>');
    }
  };
  function worker() {
    const context = modules(deps);
    load(context, 'core/api-operations.js');
    load(context, 'core/request-manager.js');
    const operation = context.SFUApiOperations.getOperation('https://www.ratemyprofessors.com/professor/42');
    return { requests: context.SFURequests, operation };
  }
  const { requests, operation } = worker();
  let release;
  hold = new Promise(resolve => { release = resolve; });
  const first = requests.request(operation);
  assert.equal(first, requests.request(operation));
  release();
  hold = null;
  assert.equal((await first).ok, true);
  assert.equal(calls, 1);
  assert.equal((await requests.request(operation)).cacheHit, true);
  assert.equal((await worker().requests.request(operation)).cacheHit, true);
  await requests.request(operation, { bypassCache: true });
  assert.equal(calls, 2);
  now += operation.ttl + 1;
  await requests.request(operation);
  assert.equal(calls, 3);
  await requests.clear();
  await requests.request(operation);
  assert.equal(calls, 4);
});

test('GraphQL errors stay out of cache, while successful POSTs honor bypassCache', async () => {
  const valid = { data: { autocomplete: { teachers: { edges: [] } } } };
  const bodies = [{ errors: [{}], data: {} }, valid, valid];
  let calls = 0;
  const context = modules({
    fetch: async () => Response.json(bodies[calls++]),
    SFUPublicCache: { async clear() {} }
  });
  load(context, 'core/api-operations.js');
  load(context, 'core/request-manager.js');
  const operation = context.SFUApiOperations.graphqlOperation('AutocompleteSearchQuery', { query: 'Test' });
  assert.equal((await context.SFURequests.request(operation)).graphqlError, true);
  assert.equal((await context.SFURequests.request(operation)).ok, true);
  assert.equal((await context.SFURequests.request(operation)).cacheHit, true);
  assert.equal((await context.SFURequests.request(operation, { bypassCache: true })).cacheHit, undefined);
  assert.equal(calls, 3);
});

test('Diagnostic payloads retain only explicitly permitted event names and fields', () => {
  const context = modules();
  load(context, 'core/diagnostics.js');
  const { event } = context.SFUDiagnostics;
  const sample = event({
    action: 'network.fetch', level: 'warn', page: 'synthetic-record', url: 'synthetic-URL',
    details: { status: 429, durationMs: 4.4, provider: 'rmp', responseText: 'synthetic-grade', token: 'synthetic' }
  });
  assert.deepEqual(plain(sample), {
    action: 'network.fetch', level: 'warn', details: { status: 429, durationMs: 4, provider: 'rmp' }
  });
  assert.equal(event({ action: 'unknown dynamic value' }).action, 'event');
});

test('Blob ZIP entries preserve file bytes, CRC and ordering', async () => {
  const context = modules();
  load(context, 'crowdmark/crowdmark-export-core.js');
  load(context, 'crowdmark/crowdmark-pdf.js');
  const { ZipWriter, PdfWriter, crc32, bytesToBase64, base64ToBytes } = context.SFUCrowdmarkExport;
  const pdf = new PdfWriter();
  const scan = vm.runInContext('Uint8Array.of(255, 216, 255, 217)', context);
  pdf.add(base64ToBytes(bytesToBase64(scan)), 100, 100);
  const blob = pdf.blob();
  const zip = new ZipWriter();
  await zip.addBlob('01 - classwork.pdf', blob);
  zip.add('export-report.json', '{}');
  const bytes = new Uint8Array(await zip.blob().arrayBuffer());
  const archive = new DataView(bytes.buffer);
  const offset = 30 + archive.getUint16(26, true);
  assert.equal(archive.getUint32(0, true), 0x04034b50);
  assert.equal(archive.getUint32(14, true), crc32(bytes.subarray(offset, offset + blob.size)));
  assert.match(new TextDecoder().decode(bytes), /%PDF-1\.4/);
  assert.equal(archive.getUint32(offset + blob.size, true), 0x04034b50);
});

test('Prerequisites distinguish missing prerequisites and completed alternatives', () => {
  const context = modules();
  context.window = context;
  load(context, 'modules/course-data.js');
  load(context, 'modules/prerequisites.js');
  const expression = 'CMPT 120 or CMPT 130';
  const settings = { takenCourseSemesters: [{ termId: '2027-spring', courseRecords: [
    { course: 'CMPT120', grade: 'B', credits: 3, status: 'Taken' }
  ] }] };
  assert.equal(context.SFUPrerequisites.evaluate(expression, settings).state, 'met');
  assert.notEqual(context.SFUPrerequisites.evaluate(expression, { takenCourses: ['CMPT225'] }).state, 'met');
});

test('Program requirements enforce grades and distinguish work still in progress', () => {
  const context = modules();
  context.window = context;
  load(context, 'modules/course-data.js');
  load(context, 'modules/program-progress.js');
  const group = { mode: 'all', minimumGrade: 'C', slots: [
    [{ course: 'CMPT225', credits: 3 }]
  ] };
  const progress = context.SFUProgramProgress;
  assert.equal(progress.evaluateGroup(group, [{ course: 'CMPT225', grade: 'B', completion: 'completed' }]).state, 'completed');
  assert.equal(progress.evaluateGroup(group, [{ course: 'CMPT225', grade: 'D', completion: 'completed' }]).state, 'remaining');
  assert.equal(progress.evaluateGroup(group, [{ course: 'CMPT225', completion: 'in-progress' }]).state, 'in-progress');
});

test('A slower request cannot replace a newer explicit refresh', async () => {
  let releaseFirst, markStarted;
  const started = new Promise(resolve => { markStarted = resolve; });
  const paused = new Promise(resolve => { releaseFirst = resolve; });
  let calls = 0;
  const context = modules({
    fetch: async () => {
      const call = ++calls;
      if (call === 1) {
        markStarted();
        await paused;
      }
      return new Response(`<!doctype html><title>Fixture ${call}</title>`);
    },
    SFUPublicCache: { async get() {}, async put() {}, async clear() {} }
  });
  load(context, 'core/api-operations.js');
  load(context, 'core/request-manager.js');
  const operation = context.SFUApiOperations.getOperation('https://www.ratemyprofessors.com/professor/42');
  const older = context.SFURequests.request(operation);
  await started;
  const newer = await context.SFURequests.request(operation, { bypassCache: true });
  assert.match(newer.responseText, /Fixture 2/);
  releaseFirst();
  await older;
  assert.match((await context.SFURequests.request(operation)).responseText, /Fixture 2/);
});

test('Provider cooldown respects a public response Retry-After', async () => {
  let calls = 0;
  const context = modules({
    fetch: async () => {
      calls++;
      return new Response(null, { status: 429, headers: { 'Retry-After': '10' } });
    },
    SFUPublicCache: { async get() {}, async put() {}, async clear() {} }
  });
  load(context, 'core/api-operations.js');
  load(context, 'core/request-manager.js');
  const operation = context.SFUApiOperations.getOperation('https://www.ratemyprofessors.com/professor/42');
  assert.equal((await context.SFURequests.request(operation)).status, 429);
  assert.equal((await context.SFURequests.request(operation, { bypassCache: true })).status, 429);
  assert.equal(calls, 1);
});

test('Site detection preserves an inherited goSFU iframe and prioritizes the CourSys table', () => {
  const context = modules();
  load(context, 'core/site-context.js');
  const { detect } = context.SFUSiteContext;
  const plainDocument = { title: '', querySelector: () => null };
  assert.equal(detect(plainDocument, new URL('https://myschedule.erp.sfu.ca/mySchedule')), 'myschedule');
  assert.equal(detect(plainDocument, new URL('https://www.sfu.ca/students/calendar/2027/spring/courses.html')), 'calendar');
  assert.equal(detect(plainDocument, new URL('https://www.sfu.ca/outlines.html')), 'outlines');
  assert.equal(detect(plainDocument, { protocol: 'about:', pathname: 'srcdoc', ancestorOrigins: ['https://go.sfu.ca'] }), 'gosfu');
  assert.equal(detect({ querySelector: selector => selector === '#courses' }, new URL('https://www.sfu.ca')), 'coursys');
});
