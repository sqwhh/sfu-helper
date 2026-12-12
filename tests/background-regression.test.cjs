'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { worker, featureSender, extensionSender } = require('./helpers/worker.cjs');
const { plain } = require('./helpers/runtime.cjs');

const profile = {
  type: 'SFU_PUBLIC_GET', operation: 'rmpHtml', url: 'https://www.ratemyprofessors.com/professor/42',
  timeout: 1000, bypassCache: false, priority: 1
};
const html = () => new Response('<html><title>Synthetic profile</title></html>');
const graphql = {
  type: 'SFU_RMP_GRAPHQL', operation: 'AutocompleteSearchQuery', variables: { query: 'Fixture' },
  timeout: 1000, bypassCache: false, priority: 1
};

for (const url of ['http://www.sfu.ca/', 'https://sfu.example.test/', 'https://www.sfu.ca/', 'https://coursys.sfu.ca/']) {
  test('Public request router rejects an unsupported destination ' + url, async () => {
    const r = worker();
    assert.equal((await r.send({ ...profile, url })).ok, false);
  });
}

test('The public router rejects unsupported operations and oversized GraphQL input', async () => {
  const r = worker();
  assert.equal((await r.send({ ...profile, operation: 'unknown' })).ok, false);
  assert.equal((await r.send({ ...graphql, variables: { query: 'x'.repeat(500) } })).ok, false);
});

test('Public fetches construct their own headers and use a fixed HTTP method', async () => {
  const r = worker();
  let captured;
  r.c.fetch = async (_url, options) => { captured = options; return html(); };
  assert.equal((await r.send({ ...profile, method: 'DELETE', headers: { Cookie: 'fixture', Authorization: 'fixture' } })).ok, true);
  assert.equal(captured.method, 'GET');
  assert.deepEqual(plain(captured.headers), { Accept: 'text/html,application/xhtml+xml' });
});

test('Concurrent GETs share one request; explicit bypass refetches', async () => {
  const r = worker();
  let calls = 0;
  r.c.fetch = async () => { calls++; return html(); };
  await Promise.all([r.send(profile), r.send(profile)]);
  assert.equal(calls, 1);
  await r.send({ ...profile, bypassCache: true });
  assert.equal(calls, 2);
});

test('A failed request is evicted and a later retry succeeds', async () => {
  const r = worker();
  let calls = 0;
  r.c.fetch = async () => ++calls <= 2 ? new Response('unavailable', { status: 503 }) : html();
  assert.equal((await r.send(profile)).status, 503);
  assert.equal((await r.send(profile)).status, 200);
});

test('Identical successful GraphQL requests deduplicate and keep a short result cache', async () => {
  const r = worker();
  let calls = 0;
  r.c.fetch = async () => {
    calls++;
    return Response.json({ data: { autocomplete: { teachers: { edges: [] } } } });
  };
  await Promise.all([r.send(graphql), r.send(graphql)]);
  assert.equal((await r.send(graphql)).cacheHit, true);
  assert.equal(calls, 1);
});

test('Timeout returns a recoverable result', async () => {
  const r = worker();
  r.c.fetch = async (_url, { signal }) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(html()), 150);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(signal.reason);
    }, { once: true });
  });
  assert.equal((await r.send({ ...profile, timeout: 10 })).timedOut, true);
});

test('Worker fetches omit credentials and disallow redirects for all public providers', async () => {
  const r = worker();
  const seen = [];
  r.c.fetch = async (_url, { credentials, redirect }) => {
    seen.push({ credentials, redirect });
    return html();
  };
  await r.send(profile);
  await r.send({ ...profile, operation: 'coursys', url: 'https://coursys.sfu.ca/browse/?tabledata=yes&start=0&length=-1' });
  assert.deepEqual(seen, Array(2).fill({ credentials: 'omit', redirect: 'error' }));
});

test('Logs retain safe diagnostics and discard account details and URLs', async () => {
  const r = worker();
  await r.send({
    type: 'SFU_RMP_APPEND_LOG',
    entry: { action: 'network.fetch', level: 'warn', details: { status: 403, token: 'fixture', url: 'https://sfu.ca/' } }
  });
  const { entries } = await r.send({ type: 'SFU_RMP_GET_LOGS' }, extensionSender);
  assert.deepEqual(plain(entries[0].details), { status: 403 });
});

test('Allowed sender check rejects a document on another host', async () => {
  const r = worker();
  r.c.fetch = async () => html();
  assert.equal((await r.send(profile)).ok, true);
  assert.equal((await r.send(profile, {
    ...featureSender, url: 'https://sfu.example.test/browse/', origin: 'https://sfu.example.test'
  })).ok, false);
});

test('Course Planner offers the next three terms and appends once without replacing history', async () => {
  const r = worker();
  const { key, upcomingTerms, plannerTerm } = r.c.SFUSettingsStorage;
  assert.deepEqual(plain(upcomingTerms(new Date(2026, 11, 11))), ['2027-spring','2027-summer','2027-fall']);
  assert.deepEqual(plain(upcomingTerms(new Date(2027, 3, 30))), ['2027-summer','2027-fall','2028-spring']);
  const [termId, next] = upcomingTerms();
  const read = () => r.send({ type:'SFU_STORAGE_GET', keys:[key] }, extensionSender);
  const original = {course:'MATH152',grade:'A',status:'Taken',privateNote:'unchanged'};
  const settings = {takenCourseSemesters:[{termId,courseRecords:[original]}],takenCourseCreditCatalog:{CMPT379:3}};
  const saved = await r.send({type:'SFU_STORAGE_SET',data:{[key]:settings},revision:(await read()).revision},extensionSender);
  assert.ok(saved.ok);
  const plan = {type:'SFU_PLAN_COURSE',course:'CMPT379',termId};
  assert.equal((await r.send({...plan,termId:plannerTerm()})).ok,false);
  assert.equal((await r.send({...plan,course:'invalid'})).ok,false);
  for (const result of await Promise.all([r.send(plan),r.send(plan),r.send({...plan,course:'MATH152'}),r.send({...plan,termId:next})])) assert.ok(result.ok);
  const result = await read();
  assert.equal(result.revision, saved.revision+2);
  const [one,two] = result.data[key].takenCourseSemesters;
  assert.deepEqual(plain(one.courseRecords[0]),original);
  assert.equal(one.courseRecords.length,2);
  assert.equal(one.courseRecords[1].status,'Planned');
  assert.equal(one.courseRecords[1].credits,3);
  assert.equal(two.courseRecords[0].grade,'');
  await r.send({...plan,course:'MATH152',termId:next});
  const filter = await r.send({type:'SFU_STORAGE_GET',keys:[key],view:'taken-codes'});
  assert.deepEqual(plain(filter.data[key].takenCourses),['MATH152']);
  assert.equal((await r.send({...plan,course:'MATH152',remove:true})).ok,false);
  assert.ok((await r.send({...plan,remove:true})).ok);
  assert.ok((await r.send({...plan,remove:true})).ok);
  const remaining=(await read()).data[key];
  assert.deepEqual(plain(remaining.takenCourseSemesters[0].courseRecords),[original]);
  assert.ok(remaining.takenCourses.includes('CMPT379'));
  assert.ok((await r.send({...plan,termId:next,remove:true})).ok);
  assert.deepEqual(plain((await read()).data[key].takenCourses),['MATH152']);
});

test('Course Watchlist serializes bookmarks independently of semester history', async () => {
  const r = worker();
  const { key } = r.c.SFUSettingsStorage;
  const read = () => r.send({type:'SFU_STORAGE_GET',keys:[key]}, extensionSender);
  const initial = await read();
  const save = {type:'SFU_WATCH_COURSE',course:'MATH154'};
  assert.equal((await r.send({...save,course:'invalid'})).ok,false);
  assert.equal((await r.send({...save,remove:'false'})).ok,false);
  await Promise.all([r.send(save),r.send(save),r.send({...save,course:'CMPT120'},extensionSender)]);
  const saved = await read();
  assert.equal(saved.revision,initial.revision+2);
  assert.deepEqual(plain(saved.data[key].courseWatchlist).sort(),['CMPT120','MATH154']);
  assert.deepEqual(plain(saved.data[key].takenCourses),[]);
  assert.deepEqual(plain(saved.data[key].takenCourseSemesters),[]);
  await r.send({...save,remove:true});
  assert.deepEqual(plain((await read()).data[key].courseWatchlist),['CMPT120']);
});
