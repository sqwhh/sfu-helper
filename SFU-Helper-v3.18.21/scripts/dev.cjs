'use strict';

const { watch } = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const manifest = require('../manifest.json');

const root = path.resolve(__dirname, '..');
const profile = path.join(root, '..', '.dev-profile');
const extensionsUrl = 'chrome://extensions/';
const assetDirectories = new Set(['icons', 'modules', 'vendor']);

function isExtensionFile(filename) {
  if (!filename) return true;
  const parts = filename.split(path.sep);
  if (parts.length > 1) return assetDirectories.has(parts[0]);
  return filename === 'manifest.json' || /\.(js|html|css)$/.test(filename) || assetDirectories.has(filename);
}

async function start() {
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    chromiumSandbox: true,
    headless: process.argv.includes('--headless'),
    viewport: null,
    args: [`--disable-extensions-except=${root}`, `--load-extension=${root}`],
  });

  let extensionsPage;
  let extensionId;
  async function reloadButton() {
    if (!extensionsPage || extensionsPage.isClosed()) extensionsPage = await context.newPage();
    if (extensionsPage.url() !== extensionsUrl) await extensionsPage.goto(extensionsUrl);
    const developerMode = extensionsPage.locator('extensions-toolbar #devMode');
    await developerMode.waitFor({ timeout: 5000 });
    if (await developerMode.getAttribute('aria-checked') !== 'true') await developerMode.click();
    if (!extensionId) {
      const item = extensionsPage.locator('extensions-item').filter({
        has: extensionsPage.getByText(manifest.name, { exact: true }),
      });
      extensionId = await item.getAttribute('id', { timeout: 5000 });
    }
    return extensionsPage.locator(`extensions-item#${extensionId} #dev-reload-button`);
  }

  let timer;
  let queue = Promise.resolve();
  let watcher;
  const stop = () => context.close().catch(console.error);
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  const closed = new Promise(resolve => context.once('close', resolve));

  try {
    await (await reloadButton()).waitFor({ timeout: 5000 });
    await context.pages()[0].bringToFront();
    watcher = watch(root, { recursive: true }, (_event, filename) => {
      if (!isExtensionFile(filename)) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        queue = queue.then(async () => {
          await (await reloadButton()).click({ timeout: 5000 });
          console.log('Расширение перезагружено. Обновите вкладку SFU, если проверяете изменения на странице.');
        }).catch(error => console.error(`Не удалось перезагрузить расширение: ${error.message}`));
      }, 350);
    });
    console.log('SFU Helper запущен. Автоперезагрузка включена. Ctrl+C завершает работу.');
    await Promise.race([closed, new Promise((_, reject) => watcher.once('error', reject))]);
  } finally {
    watcher?.close();
    clearTimeout(timer);
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
    await context.close();
  }
}

start().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
