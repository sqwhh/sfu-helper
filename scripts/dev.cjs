'use strict';

const { spawn } = require('node:child_process');
const { mkdtemp, readdir, rm, stat } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const { prepareDevExtension, reloadDevExtension, upgradeCalendarNavigation } = require('./dev-extension.cjs');

const root = path.resolve(__dirname, '..');
const source = path.join(root, 'extension');
const build = path.join(root, 'dist', 'development');
const legacy = path.join(root, 'SFU-Helper-v3.18.21');
const singleFile = path.join(root, '.dev-extensions', 'singlefile');
const extensionsUrl = 'chrome://extensions/';
const options = new Set(process.argv.slice(2));
const sites = [
  ['CourSys', 'https://coursys.sfu.ca/browse/', /^https:\/\/coursys\.sfu\.ca\/browse(?:[/?#]|$)/],
  ['goSFU', 'https://go.sfu.ca/', /^https:\/\/(?:go\.sfu\.ca|sims\.erp\.sfu\.ca)\//],
  ['mySchedule', 'https://myschedule.erp.sfu.ca/', /^https:\/\/myschedule\.erp\.sfu\.ca\//],
  ['Crowdmark', 'https://app.crowdmark.com/', /^https:\/\/app\.crowdmark\.com\//],
  ['Academic Calendar', 'https://www.sfu.ca/students/calendar/2027/spring/programs/computing-science/major/bachelor-of-science-or-bachelor-of-arts.html',
    /^https:\/\/(?:www\.)?sfu\.ca\/students\/calendar\//],
  ['Course Outlines', 'https://www.sfu.ca/outlines.html', /^https:\/\/www\.sfu\.ca\/outlines\.html(?:[?#]|$)/]
];

async function exists(file) {
  try {
    await stat(file);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

function runBuild() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, 'build.mjs'), '--dev'], {
      cwd: root, stdio: 'inherit'
    });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error('Development build exited with ' + (signal || code)));
    });
  });
}

async function prepare(loadPath) {
  await runBuild();
  if (loadPath !== build) {
    // Chrome derives the unpacked ID from its path. Keep the previous testing
    // installation and update only files produced by the development build.
    prepareDevExtension(build, loadPath);
  }
}

async function sourceSnapshot() {
  const files = await readdir(source, { recursive: true, withFileTypes: true });
  const entries = await Promise.all(files.filter(file => file.isFile() && !file.name.startsWith('.')).map(async file => {
    const filename = path.join(file.parentPath, file.name);
    try {
      const { mtimeMs, size, ino } = await stat(filename);
      return [filename, mtimeMs, size, ino];
    } catch (error) {
      // Some editors briefly remove the old file during an atomic save.
      if (error.code !== 'ENOENT') throw error;
      return null;
    }
  }));
  return JSON.stringify(entries.filter(Boolean).sort());
}

async function openTestSites(context) {
  const pages = context.pages();
  let blank = pages.find(page => page.url() === 'about:blank');
  const tabs = await Promise.all(sites.map(async ([name, url, match]) => {
    const existing = pages.find(page => match.test(page.url()));
    if (existing) return { page: existing };
    const page = blank;
    blank = undefined;
    return { page: page || await context.newPage(), name, url };
  }));
  await Promise.all(tabs.filter(tab => tab.url).map(async ({ page, name, url }) => {
    try {
      await page.goto(url, { waitUntil: 'commit', timeout: 10_000 });
    } catch {
      if (!page.isClosed()) console.warn('Could not open ' + name + '. Reload its tab to retry.');
    }
  }));
  if (!tabs[0].page.isClosed()) await tabs[0].page.bringToFront();
}

async function start() {
  const temporary = options.has('--fresh-profile');
  const profile = temporary ? await mkdtemp(path.join(os.tmpdir(), 'sfu-dev-')) : path.join(root, '.dev-profile');
  let context;
  let timer;
  let queue = Promise.resolve();
  let closing = false;
  const stop = () => {
    closing = true;
    void context?.close().catch(() => {});
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);

  try {
    const loadPath = !temporary && await exists(path.join(legacy, 'manifest.json')) ? legacy : build;
    let snapshot = await sourceSnapshot();
    await prepare(loadPath);
    if (closing) return;
    const extensions = [loadPath];
    if (!temporary && await exists(path.join(singleFile, 'manifest.json'))) extensions.push(singleFile);
    const extensionPaths = extensions.join(',');
    context = await chromium.launchPersistentContext(profile, {
      channel: 'chromium',
      chromiumSandbox: true,
      handleSIGINT: false,
      handleSIGTERM: false,
      headless: options.has('--headless'),
      viewport: null,
      args: ['--disable-extensions-except=' + extensionPaths, '--load-extension=' + extensionPaths]
    });
    if (closing) return;
    await context.addInitScript(upgradeCalendarNavigation);
    const closed = new Promise(resolve => context.once('close', resolve));

    let extensionPage;
    const { name } = require(path.join(loadPath, 'manifest.json'));
    async function reloadButton() {
      if (!extensionPage || extensionPage.isClosed()) extensionPage = await context.newPage();
      if (extensionPage.url() !== extensionsUrl) await extensionPage.goto(extensionsUrl);
      const developerMode = extensionPage.locator('extensions-toolbar #devMode');
      await developerMode.waitFor({ timeout: 5000 });
      if (await developerMode.getAttribute('aria-checked') !== 'true') await developerMode.click();
      const item = extensionPage.locator('extensions-item').filter({ has: extensionPage.getByText(name, { exact: true }) });
      return item.locator('#dev-reload-button');
    }

    // Chromium can reuse the previous worker when an unpacked build keeps
    // the same version. Register the new worker before loading SFU pages.
    const initialReload = await reloadButton();
    await initialReload.waitFor({ timeout: 8000 });
    await reloadDevExtension(context, initialReload);
    if (closing) return;
    // Poll development sources because macOS file events can be unavailable
    // in a sandbox or when an editor replaces a file atomically.
    const poll = async () => {
      const next = await sourceSnapshot();
      if (closing || snapshot === next) return;
      snapshot = next;
      await prepare(loadPath);
      if (closing) return;
      await reloadDevExtension(context, await reloadButton());
      console.log('SFU Helper reloaded. Refresh the test page to apply the latest content scripts.');
    };
    const schedule = () => {
      if (closing) return;
      timer = setTimeout(() => {
        queue = poll().catch(error => {
          if (!closing) console.error('Could not reload SFU Helper: ' + error.message);
        }).finally(schedule);
      }, 750);
    };
    schedule();
    console.log('SFU Helper is loaded in Chromium. Source edits rebuild the extension. Close Chromium or press Ctrl+C to stop.');
    const opening = options.has('--no-sites') ? context.pages()[0].bringToFront() : openTestSites(context);
    await Promise.race([closed, opening.then(() => closed)]);
  } finally {
    closing = true;
    clearTimeout(timer);
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
    try {
      await context?.close();
      await queue;
    } finally {
      if (temporary) await rm(profile, { recursive: true, force: true, maxRetries: 5 });
    }
  }
}

start().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
