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

module.exports = { prepareDevExtension };
