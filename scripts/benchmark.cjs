'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { chromium } = require('playwright');

const [before, after, runs = '7'] = process.argv.slice(2);
const count = Number(runs);
assert.ok(before && after && Number.isInteger(count) && count >= 3, 'Run with BASELINE_DIR CANDIDATE_DIR [repetitions]');
const url = 'https://coursys.sfu.ca/browse/';
const fixture = fs.readFileSync(path.join(__dirname, '../tests/fixtures/coursys.html'), 'utf8');
const median = sorted => sorted[Math.floor(sorted.length / 2)];
const round = n => Math.round(n * 10) / 10;

async function measure(root) {
  root = path.resolve(root);
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json')));
  const appearance = manifest.content_scripts.find(entry => entry.js?.includes('appearance/sfu-dark-boot.js'));
  const files = fs.readdirSync(root, { recursive: true, withFileTypes: true }).filter(file => file.isFile());
  const bundleBytes = files.reduce((sum, file) => sum + fs.statSync(path.join(file.parentPath, file.name)).size, 0);
  const eagerDarkReaderBytes = appearance.js.includes('vendor/darkreader.js')
    ? fs.statSync(path.join(root, 'vendor/darkreader.js')).size : 0;
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true,
    args: [`--disable-extensions-except=${root}`, `--load-extension=${root}`]
  });
  try {
    const result = { bundleBytes, eagerDarkReaderBytes, samples: [] };
    await context.route(/^https?:\/\//, route => route.request().url() === url
      ? route.fulfill({ contentType: 'text/html', body: fixture }) : route.abort());
    for (let run = 0; run <= count; run++) {
      const page = await context.newPage();
      const client = await context.newCDPSession(page);
      await client.send('Performance.enable');
      const started = performance.now();
      await page.goto(url);
      await page.locator('.sfu-course-r-pill[data-sfu-course-rank-course="CMPT225"]').waitFor();
      const ready = performance.now() - started;
      const { metrics } = await client.send('Performance.getMetrics');
      const values = Object.fromEntries(metrics.map(({ name, value }) => [name, value]));
      if (run > 0) result.samples.push({
        firstControlMs: ready, rendererScriptMs: values.ScriptDuration * 1000,
        rendererTaskMs: values.TaskDuration * 1000, rendererHeapKiB: values.JSHeapUsedSize / 1024
      });
      await page.close();
    }
    result.medians = Object.fromEntries(Object.keys(result.samples[0]).map(key =>
      [key, round(median(result.samples.map(sample => sample[key]).sort((a, b) => a - b)))]));
    result.samples = result.samples.map(sample => Object.fromEntries(Object.entries(sample).map(([key, value]) => [key, round(value)])));
    return result;
  } finally {
    await context.close();
  }
}

(async () => {
  console.log(JSON.stringify({ before: await measure(before), after: await measure(after) }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
