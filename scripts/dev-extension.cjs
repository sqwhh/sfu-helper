'use strict';

const { cpSync, lstatSync, unlinkSync } = require('node:fs');
const path = require('node:path');

function prepareDevExtension(source, legacy) {
  const statOptions = { throwIfNoEntry: false };
  if (!lstatSync(legacy, statOptions)?.isDirectory()) return source;

  // Keep the old unpacked extension ID. Chromium loads content scripts only
  // when their files resolve inside the installed directory.
  cpSync(source, legacy, {
    recursive: true,
    filter(sourcePath, destinationPath) {
      if (path.basename(sourcePath).startsWith('.')) return false;
      if (lstatSync(destinationPath, statOptions)?.isSymbolicLink()) unlinkSync(destinationPath);
      return true;
    },
  });
  return legacy;
}

// A refresh between unload and registration creates a document without any
// content scripts. Retry only an interrupted CourSys Browse refresh, once.
async function reloadDevExtension(context, button) {
  const id = await button.evaluate(node => node.getRootNode().host.id);
  const interrupted = new Map();
  function track(request) {
    if (!request.isNavigationRequest() || request.method() !== 'GET' ||
        !request.url().startsWith('https://coursys.sfu.ca/browse/')) return;
    const frame = request.frame();
    if (!frame.parentFrame()) interrupted.set(frame, request);
  }
  context.on('request', track);
  try {
    await Promise.all([
      context.waitForEvent('serviceworker', {
        predicate: worker => worker.url() === 'chrome-extension://' + id + '/background.js',
        timeout: 10000
      }),
      button.click({ timeout: 5000 })
    ]);
  } finally {
    context.off('request', track);
  }
  for (const [frame, request] of interrupted) {
    if (!await request.response() || frame.isDetached()) continue;
    await frame.waitForLoadState('domcontentloaded', { timeout: 5000 });
    await frame.evaluate(url => {
      if (location.href.split('#')[0] === url &&
          performance.getEntriesByType('navigation')[0]?.type === 'reload' &&
          !document.documentElement.hasAttribute('data-sfu-helper-site') &&
          !document.querySelector('.sfu-course-r-pill') && document.querySelector('#courses')) {
        location.reload();
      }
    }, request.url());
  }
}

// Playwright runs this in each new document. Keep the helper and its
// academic data restricted to HTTPS even when a calendar link uses HTTP.
function upgradeCalendarNavigation() {
  if (window !== window.top || location.origin !== 'http://www.sfu.ca' ||
      !location.pathname.startsWith('/students/calendar/')) return;
  const target = new URL(location.href);
  target.protocol = 'https:';
  location.replace(target.href);
}

module.exports = { prepareDevExtension, reloadDevExtension, upgradeCalendarNavigation };
