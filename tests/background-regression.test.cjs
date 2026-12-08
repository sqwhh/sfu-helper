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
